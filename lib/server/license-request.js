import { createHash, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { createClient } from 'redis';
import {
  FIELD_LABELS,
  validateLicenseDetails,
} from '../license-request-validation.js';

const RETENTION_SECONDS = 30 * 24 * 60 * 60;
const RETRY_DELAY_MS = 60_000;
const IDEMPOTENCY_WINDOW_MS = 23 * 60 * 60 * 1000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const id = () => randomBytes(10).toString('hex').toUpperCase();
const support = 'support@mastersuiteapp.net';
const administrator = 'bafcreativegh@gmail.com';

export const RATE_SCRIPT = `-- license-rate-v2
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}`;

// Atomic duplicate detection, daily limits and durable record creation.
export const RECORD_SCRIPT = `-- license-record-v2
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
if not redis.call('SET', KEYS[3], ARGV[1], 'NX', 'EX', ARGV[2]) then return {'collision', ''} end
redis.call('SET', KEYS[1], KEYS[3], 'EX', ARGV[2])
for i = 4, 6 do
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

function payloads(record, legacy = false) {
  const d = record.details;
  return {
    admin: {
      from: `MasterSuite Support <${support}>`,
      to: [administrator],
      reply_to: support,
      subject: 'New MasterSuite licence request ' + record.reference,
      text:
        'Reference: ' +
        record.reference +
        '\nSubmitted: ' +
        record.submittedAt +
        '\nStatus: Awaiting processing\n' +
        Object.entries(FIELD_LABELS)
          .map(([key, label]) => label + ': ' + d[key])
          .join('\n') +
        '\nAccuracy confirmed: Yes',
    },
    applicant: {
      from: `MasterSuite Support <${support}>`,
      to: [d.email],
      reply_to: support,
      subject: 'MasterSuite licence request received — ' + record.reference,
      text:
        'Dear ' +
        d.fullName +
        ',\n\nThank you for choosing MasterSuite.\nYour licence request for ' +
        d.schoolName +
        ' has been successfully received and is awaiting processing.\n\nRequest Reference: ' +
        record.reference +
        '\nExpected Licence Delivery Time: 0–1 hour\n' +
        (legacy ? '' : 'This is an estimate, not a guaranteed deadline.\n') +
        '\nYour activation licence will be sent to your registered email address once processed.\n\nMasterSuite remains 100% FREE.\nNo Subscription. No Monthly Fees. No Hidden Charges.\n\nFor enquiries contact 020 949 2966.\n\nKind regards,\nMasterSuite Support Team\nBAF Creative\nPhone/WhatsApp: 020 949 2966\nwww.mastersuiteapp.net',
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
  const legacyPayloads = payloads(record, true);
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
      JSON.stringify(legacyPayloads[kind]),
      Date.parse(record.submittedAt) || now(),
      IDEMPOTENCY_WINDOW_MS,
    );
    if (state !== 'claimed') continue;
    const claimed = JSON.parse(raw);
    const result = await sendResend(
      claimed.notifications[kind].payload,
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
    Math.ceil(((n?.lastAttemptAt ?? 0) + RETRY_DELAY_MS - clock) / 1000),
  );
  return {
    recorded: true,
    reference: record.reference,
    duplicate,
    summary: {
      schoolName: record.details.schoolName,
      requestType: record.details.requestType,
      email: record.details.email,
    },
    confirmationEmail:
      state === 'sent' ? 'accepted' : review ? 'needs_review' : 'pending',
    canRetryNotifications: state !== 'sent' && !review,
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
    if (req.headers.origin) {
      try {
        const origin = new URL(req.headers.origin);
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
      !env.REDIS_URL ||
      !env.RESEND_API_KEY
    )
      return res.status(503).json({
        message:
          'Online requests are temporarily unavailable. Please contact MasterSuite Support on 020 949 2966.',
      });
    let client;
    let redis;
    let record;
    let duplicate = false;
    try {
      client = clientFactory(env.REDIS_URL);
      redis = redisCommands(client);
      await client.connect();
      const forwarded = String(req.headers['x-vercel-forwarded-for'] || '')
        .split(',')[0]
        .trim();
      const ip = isIP(forwarded)
        ? forwarded
        : req.socket?.remoteAddress || 'unknown';
      const [attempts, ttl] = await redis(
        'EVAL',
        RATE_SCRIPT,
        1,
        'license:rate:' + hash(ip),
        3600,
      );
      if (Number(attempts) > 5) {
        res.setHeader('Retry-After', String(Math.max(1, Number(ttl))));
        return res.status(429).json({
          message:
            'Too many attempts. Please try again later or contact support.',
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
        details,
      };
      const mail = payloads(record);
      record.notifications = {
        admin: { state: 'pending', attempts: 0, payload: mail.admin },
        applicant: { state: 'pending', attempts: 0, payload: mail.applicant },
      };
      const identity = hash(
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
        6,
        'license:identity:' + identity,
        'license:' + legacyReference(body),
        'license:' + reference,
        'license:rate:email:' + hash(details.email),
        'license:rate:phone:' + hash(details.phone),
        'license:rate:machine:' + hash(details.machineId),
        JSON.stringify(record),
        RETENTION_SECONDS,
      );
      if (state === 'limited') {
        record = undefined;
        res.setHeader('Retry-After', '86400');
        return res.status(429).json({
          message:
            'Daily request limit reached. Please contact MasterSuite Support.',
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
    } catch {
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
        message:
          'We could not confirm that your request was saved. Your entries are preserved. Retry safely, or contact support on 020 949 2966.',
      });
    } finally {
      if (client?.isOpen) client.destroy();
    }
  };
}
