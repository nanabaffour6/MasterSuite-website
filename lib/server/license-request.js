import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { isIP } from 'node:net';
import { createClient } from 'redis';
import {
  FIELD_LABELS,
  requestLines,
  validateLicenseDetails,
} from '../license-request-validation.js';

const RETENTION_SECONDS = 30 * 24 * 60 * 60;
const RETRY_DELAY_MS = 60_000;
const IDEMPOTENCY_WINDOW_MS = 23 * 60 * 60 * 1000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const id = () => randomBytes(10).toString('hex').toUpperCase();
const support = 'support@mastersuiteapp.net';
// support@ is forwarded to the owner's inbox. Requests come from another
// address so that the inbox does not treat them as mail sent to itself.
const requestsFrom = 'licences@mastersuiteapp.net';
// The school is only told that it was not sent, never the reason.
const NOT_SENT =
  'Your request was not sent. Please send it on WhatsApp instead.';
// Each request sends two emails. Stay well inside the provider's daily limit.
const DAILY_REQUESTS = 40;

// The saved copy is encrypted and lookup keys are keyed hashes, so the storage
// provider never sees a school's details. The key comes from the server secret.
function secrets(env) {
  const derive = (use) =>
    Buffer.from(
      hkdfSync('sha256', env.RESEND_API_KEY, 'mastersuite-licence', use, 32),
    );
  const data = derive('saved-copy');
  const lookup = derive('lookup');
  return {
    tag: (value) => createHmac('sha256', lookup).update(value).digest('hex'),
    seal(value) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', data, iv);
      const body = Buffer.concat([
        cipher.update(JSON.stringify(value), 'utf8'),
        cipher.final(),
      ]);
      return (
        'v1.' +
        Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
      );
    },
    open(value) {
      if (typeof value !== 'string') return value; // saved before encryption
      const raw = Buffer.from(value.slice(3), 'base64');
      const cipher = createDecipheriv(
        'aes-256-gcm',
        data,
        raw.subarray(0, 12),
      );
      cipher.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]),
      );
    },
  };
}

export function readSavedDetails(record, env) {
  return secrets(env).open(record.details);
}

export const RATE_SCRIPT = `-- license-rate-v2
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

// Atomic duplicate detection, daily limits and durable record creation.
export const RECORD_SCRIPT = `-- license-record-v3
local existingKey = redis.call('GET', KEYS[1])
if existingKey then
  local existing = redis.call('GET', existingKey)
  if existing then return {'existing', existing} end
end
local legacy = redis.call('GET', KEYS[2])
if legacy then
  redis.call('SET', KEYS[1], KEYS[2], 'EX', ARGV[2])
  return {'existing', legacy}
end
for i = 4, 6 do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= 3 then return {'limited', ''} end
end
if tonumber(redis.call('GET', KEYS[7]) or '0') >= tonumber(ARGV[3]) then return {'busy', ''} end
if not redis.call('SET', KEYS[3], ARGV[1], 'NX', 'EX', ARGV[2]) then return {'collision', ''} end
redis.call('SET', KEYS[1], KEYS[3], 'EX', ARGV[2])
for i = 4, 7 do
  local n = redis.call('INCR', KEYS[i])
  if n == 1 then redis.call('EXPIRE', KEYS[i], 86400) end
end
return {'created', ARGV[1]}`;

// Persist a lease before contacting Resend. Stop ambiguous retries before the
// provider's 24-hour idempotency window expires; never blindly send again later.
export const CLAIM_SCRIPT = `-- license-mail-claim-v2
local raw = redis.call('GET', KEYS[1])
if not raw then return {'missing', ''} end
local r = cjson.decode(raw)
r.notifications = r.notifications or {}
local kind = ARGV[1]
local now = tonumber(ARGV[2])
local n = r.notifications[kind]
if not n then
  local flag = r.applicantNotified
  if kind == 'admin' then flag = r.adminNotified end
  n = {state = flag == true and 'sent' or 'uncertain', attempts = 0, firstAttemptAt = tonumber(ARGV[6]), payload = cjson.decode(ARGV[5])}
  r.notifications[kind] = n
end
if n.state == 'sent' then return {'sent', raw} end
if n.state == 'sending' and tonumber(n.leaseUntil or 0) > now then return {'busy', raw} end
if n.state == 'needs_review' or (n.firstAttemptAt and now - tonumber(n.firstAttemptAt) >= tonumber(ARGV[7]) and (n.state == 'uncertain' or n.state == 'sending')) then
  n.state = 'needs_review'
  redis.call('SET', KEYS[1], cjson.encode(r), 'XX', 'KEEPTTL')
  return {'needs_review', ''}
end
if tonumber(n.attempts or 0) >= 5 then return {'limit', raw} end
if n.lastAttemptAt and now - tonumber(n.lastAttemptAt) < tonumber(ARGV[4]) then return {'cooldown', raw} end
if n.state == 'failed' and n.firstAttemptAt and now - tonumber(n.firstAttemptAt) >= tonumber(ARGV[7]) then n.firstAttemptAt = now end
n.state = 'sending'
n.attempts = tonumber(n.attempts or 0) + 1
n.firstAttemptAt = n.firstAttemptAt or now
n.lastAttemptAt = now
n.leaseUntil = now + 30000
n.leaseToken = ARGV[3]
redis.call('SET', KEYS[1], cjson.encode(r), 'XX', 'KEEPTTL')
return {'claimed', cjson.encode(r)}`;

export const FINISH_SCRIPT = `-- license-mail-finish-v2
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local r = cjson.decode(raw)
local n = r.notifications and r.notifications[ARGV[1]]
if not n or n.leaseToken ~= ARGV[2] then return 0 end
n.state = ARGV[3]
n.providerId = ARGV[4]
n.lastResultAt = tonumber(ARGV[5])
n.leaseUntil = nil
n.leaseToken = nil
if ARGV[1] == 'admin' then r.adminNotified = n.state == 'sent' else r.applicantNotified = n.state == 'sent' end
redis.call('SET', KEYS[1], cjson.encode(r), 'XX', 'KEEPTTL')
return 1`;

export function connectRedis(url) {
  const client = createClient({
    url,
    socket: { connectTimeout: 5000, reconnectStrategy: false },
  });
  client.on('error', () => {});
  return client;
}

export function redisCommands(client) {
  return async (...args) => {
    let timer;
    try {
      return await Promise.race([
        client.sendCommand(args.map(String)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Storage timeout')), 5000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}

function payloads(record, d) {
  return {
    admin: {
      from: `MasterSuite Website <${requestsFrom}>`,
      to: [support],
      // Pressing Reply answers the school.
      reply_to: d.email,
      subject: `Licence request (${d.requestType}): ${d.schoolName}`,
      text:
        'Reference: ' +
        record.reference +
        '\nSubmitted: ' +
        record.submittedAt +
        '\nStatus: Awaiting processing\n' +
        requestLines(d).join('\n') +
        '\nAccuracy confirmed: Yes\n\nCheck the school before you make the licence. Anyone can fill in the website form.',
    },
    applicant: {
      from: `MasterSuite Support <${support}>`,
      to: [d.email],
      reply_to: support,
      subject: 'MasterSuite licence request received — ' + record.reference,
      // Repeat nothing that was typed: the address is not yet proved, so this
      // email must not carry a stranger's words.
      text:
        'Thank you for choosing MasterSuite.\n\nWe have received your licence request. MasterSuite Support will check it and email the licence file to this address.\n\nRequest Reference: ' +
        record.reference +
        '\nExpected time: 0–1 hour. This is an estimate, not a guaranteed deadline.\n\nWhen the file arrives, open MasterSuite, click Choose .mslic File and select it.\n\nMasterSuite is free. We never ask for payment or passwords. If you did not make this request, ignore this email.\n\nMasterSuite Support, BAF Creative\nPhone/WhatsApp: 020 949 2966\nwww.mastersuiteapp.net',
    },
  };
}

async function sendResend(payload, key, env, fetcher) {
  try {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      body: JSON.stringify({
        from: payload.from,
        to: payload.to,
        reply_to: payload.reply_to,
        subject: payload.subject,
        text: payload.text,
      }),
    });
    if (!response.ok)
      return {
        state:
          response.status >= 500 ||
          response.status === 408 ||
          response.status === 409
            ? 'uncertain'
            : 'failed',
        providerId: '',
      };
    const result = await response.json();
    return typeof result.id === 'string' && result.id
      ? { state: 'sent', providerId: result.id }
      : { state: 'uncertain', providerId: '' };
  } catch {
    return { state: 'uncertain', providerId: '' };
  }
}

export async function deliverNotifications(
  redis,
  record,
  { env, fetcher = fetch, now = Date.now, makeId = id },
) {
  const key = 'license:' + record.reference;
  const { seal, open } = secrets(env);
  const legacyPayloads = payloads(record, open(record.details));
  for (const kind of ['admin', 'applicant']) {
    const token = makeId();
    const [state, raw] = await redis(
      'EVAL',
      CLAIM_SCRIPT,
      1,
      key,
      kind,
      now(),
      token,
      RETRY_DELAY_MS,
      JSON.stringify(seal(legacyPayloads[kind])),
      Date.parse(record.submittedAt) || now(),
      IDEMPOTENCY_WINDOW_MS,
    );
    if (state !== 'claimed') continue;
    const claimed = JSON.parse(raw);
    const result = await sendResend(
      open(claimed.notifications[kind].payload),
      record.reference + '/' + kind,
      env,
      fetcher,
    );
    // If Redis acknowledgement fails after acceptance, retain the sending lease.
    await redis(
      'EVAL',
      FINISH_SCRIPT,
      1,
      key,
      kind,
      token,
      result.state,
      result.providerId,
      now(),
    );
  }
  const final = await redis('GET', key);
  if (!final) throw new Error('Stored request unavailable');
  return JSON.parse(final);
}

function canRetry(n, clock) {
  return (
    !!n &&
    !['sent', 'needs_review'].includes(n.state) &&
    (n.attempts ?? 0) < 5 &&
    !(
      ['sending', 'uncertain'].includes(n.state) &&
      clock - (n.firstAttemptAt ?? clock) >= IDEMPOTENCY_WINDOW_MS
    )
  );
}

function publicResult(record, clock, duplicate) {
  const n = record.notifications?.applicant;
  const state = n?.state ?? (record.applicantNotified ? 'sent' : 'uncertain');
  const exhausted = (n?.attempts ?? 0) >= 5;
  const review =
    state === 'needs_review' ||
    exhausted ||
    (['sending', 'uncertain'].includes(state) &&
      clock - (n?.firstAttemptAt ?? Date.parse(record.submittedAt)) >=
        IDEMPOTENCY_WINDOW_MS);
  const retryAfterSeconds = Math.max(
    0,
    Math.ceil(
      (Math.max(
        n?.lastAttemptAt ?? 0,
        record.notifications?.admin?.lastAttemptAt ?? 0,
      ) +
        RETRY_DELAY_MS -
        clock) /
        1000,
    ),
  );
  return {
    recorded: true,
    reference: record.reference,
    duplicate,
    // False means the owner has not been emailed yet, so the school must be told.
    supportNotified:
      (record.notifications?.admin?.state ??
        (record.adminNotified ? 'sent' : '')) === 'sent',
    confirmationEmail:
      state === 'sent' ? 'accepted' : review ? 'needs_review' : 'pending',
    canRetryNotifications:
      canRetry(record.notifications?.applicant, clock) ||
      canRetry(record.notifications?.admin, clock),
    retryAfterSeconds,
  };
}

function legacyReference(body) {
  const clean = Object.fromEntries(
    Object.keys(FIELD_LABELS).map((key) => [
      key,
      String(body[key] ?? '').trim(),
    ]),
  );
  clean.email = clean.email.toLowerCase();
  clean.phone = clean.phone.replace(/[\s().-]/g, '');
  return 'MS-' + hash(JSON.stringify(clean)).slice(0, 20).toUpperCase();
}

export function createLicenseRequestHandler({
  env = process.env,
  clientFactory = connectRedis,
  fetcher = fetch,
  now = Date.now,
  makeId = id,
} = {}) {
  // Used only without storage. Each server instance counts on its own.
  const counts = new Map();
  function count(key, windowMs) {
    if (counts.size > 5000)
      for (const [name, value] of counts)
        if (value.until <= now()) counts.delete(name);
    const entry = counts.get(key);
    if (!entry || entry.until <= now()) {
      counts.set(key, { n: 1, until: now() + windowMs });
      return 1;
    }
    return ++entry.n;
  }
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ message: 'Method not allowed.' });
    }
    if (
      String(req.headers['content-type'] ?? '')
        .split(';')[0]
        .toLowerCase() !== 'application/json'
    )
      return res.status(415).json({ message: 'Send request details as JSON.' });
    // Browsers always name the page that sends a form, so a missing one is refused.
    try {
      const origin = new URL(String(req.headers.origin ?? ''));
      if (
        origin.host !== req.headers.host ||
        !['https:', 'http:'].includes(origin.protocol)
      )
        throw new Error('Origin');
    } catch {
      return res
        .status(403)
        .json({ message: 'Submit this form from the MasterSuite website.' });
    }
    if (Number(req.headers['content-length'] || 0) > 16000)
      return res.status(413).json({ message: 'Request is too large.' });
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return res.status(400).json({ message: 'Invalid request details.' });
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 16000)
      return res.status(413).json({ message: 'Request is too large.' });
    if (
      env.LICENSE_REQUEST_ENABLED !== 'true' ||
      !env.RESEND_API_KEY
    ) {
      console.error('[licence] The form is not switched on for this site.');
      return res.status(503).json({
        message: NOT_SENT,
      });
    }
    const { seal, tag } = secrets(env);
    let client;
    let redis;
    let record;
    let duplicate = false;
    try {
      const forwarded = String(req.headers['x-vercel-forwarded-for'] || '')
        .split(',')[0]
        .trim();
      const ip = isIP(forwarded)
        ? forwarded
        : req.socket?.remoteAddress || 'unknown';
      let saving = !!env.REDIS_URL;
      let attempts;
      let ttl;
      if (saving) {
        try {
          client = clientFactory(env.REDIS_URL);
          redis = redisCommands(client);
          await client.connect();
          [attempts, ttl] = await redis(
            'EVAL',
            RATE_SCRIPT,
            1,
            'license:rate:' + tag(ip),
            3600,
          );
        } catch (error) {
          // The owner must still get the request when storage is down.
          saving = false;
          console.error('[licence] No saved copy:', error?.name ?? 'Error');
        }
      }
      if (!saving) {
        attempts = count('ip:' + tag(ip), 3_600_000);
        ttl = 3600;
      }
      if (Number(attempts) > 5) {
        res.setHeader('Retry-After', String(Math.max(1, Number(ttl))));
        return res.status(429).json({
          message:
            NOT_SENT,
        });
      }
      const allowed = [
        ...Object.keys(FIELD_LABELS),
        'confirmed',
        'website',
        'retryNotifications',
      ];
      if (
        Object.keys(body).some((key) => !allowed.includes(key)) ||
        typeof body.website !== 'string' ||
        body.website !== '' ||
        (body.retryNotifications !== undefined &&
          typeof body.retryNotifications !== 'boolean')
      )
        return res.status(400).json({ message: 'Invalid request details.' });
      const validation = validateLicenseDetails(body);
      if (!validation.valid)
        return res.status(422).json({
          message: 'Please check the highlighted fields.',
          errors: validation.errors,
        });
      const details = Object.fromEntries(
        Object.keys(FIELD_LABELS).map((key) => [key, validation.details[key]]),
      );
      const reference = 'MS-' + makeId();
      record = {
        reference,
        submittedAt: new Date(now()).toISOString(),
        status: 'Awaiting processing',
        details: seal(details),
      };
      const mail = payloads(record, details);
      record.notifications = {
        admin: { state: 'pending', attempts: 0, payload: seal(mail.admin) },
        applicant: { state: 'pending', attempts: 0, payload: seal(mail.applicant) },
      };
      if (!saving) {
        const kinds = ['email', 'phone', 'machineId'];
        if (
          kinds.some((k) => count(k + ':' + tag(details[k]), 86_400_000) > 3) ||
          count('day', 86_400_000) > DAILY_REQUESTS
        )
          return res.status(429).json({ message: NOT_SENT });
        const send = (kind) =>
          sendResend(mail[kind], reference + '/' + kind, env, fetcher);
        // Tell the school only after the owner has been told.
        if ((await send('admin')).state !== 'sent') {
          console.error('[licence] The email to support was not sent.');
          return res.status(503).json({ message: NOT_SENT });
        }
        const confirmed = (await send('applicant')).state === 'sent';
        return res.status(200).json({
          recorded: false,
          reference,
          duplicate: false,
          supportNotified: true,
          confirmationEmail: confirmed ? 'accepted' : 'needs_review',
          canRetryNotifications: false,
          retryAfterSeconds: 0,
        });
      }
      const identity = tag(
        JSON.stringify([
          details.schoolId,
          details.machineId,
          details.requestType,
          details.email,
        ]),
      );
      const [state, raw] = await redis(
        'EVAL',
        RECORD_SCRIPT,
        7,
        'license:identity:' + identity,
        'license:' + legacyReference(body),
        'license:' + reference,
        'license:rate:email:' + tag(details.email),
        'license:rate:phone:' + tag(details.phone),
        'license:rate:machine:' + tag(details.machineId),
        'license:rate:day:' + new Date(now()).toISOString().slice(0, 10),
        JSON.stringify(record),
        RETENTION_SECONDS,
        DAILY_REQUESTS,
      );
      if (state === 'limited' || state === 'busy') {
        record = undefined;
        if (state === 'busy')
          console.error('[licence] The daily request limit was reached.');
        res.setHeader('Retry-After', '86400');
        return res.status(429).json({
          message: NOT_SENT,
        });
      }
      if (state !== 'created' && state !== 'existing') {
        record = undefined;
        throw new Error('Record unavailable');
      }
      record = JSON.parse(raw);
      duplicate = state === 'existing';
      if (!duplicate || body.retryNotifications === true)
        record = await deliverNotifications(redis, record, {
          env,
          fetcher,
          now,
          makeId,
        });
      return res.status(200).json(publicResult(record, now(), duplicate));
    } catch (error) {
      // Never log what the school typed.
      console.error('[licence] Request failed:', error?.name ?? 'Error');
      // Only a read-back of durable storage can confirm success after an error.
      if (record?.reference && client?.isOpen && redis) {
        try {
          const stored = await redis('GET', 'license:' + record.reference);
          if (stored)
            return res
              .status(200)
              .json(publicResult(JSON.parse(stored), now(), duplicate));
        } catch {
          /* storage remains unavailable */
        }
      }
      return res.status(503).json({
        message: NOT_SENT,
      });
    } finally {
      if (client?.isOpen) client.destroy();
    }
  };
}
