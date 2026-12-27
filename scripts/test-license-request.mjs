import assert from 'node:assert/strict';
import { test, before, beforeEach, after } from 'node:test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { createClient } from 'redis';
import {
  createLicenseRequestHandler,
  deliverNotifications,
  readSavedDetails,
  redisCommands,
  FINISH_SCRIPT,
  RECORD_SCRIPT,
} from '../lib/server/license-request.js';
import {
  validateLicenseDetails,
  readActivationDetails,
  FIELD_LABELS,
} from '../lib/license-request-validation.js';

const valid = {
  fullName: 'Akosua Osei',
  schoolName: 'Adom Academy',
  schoolId: 'MS-AA-A7B2C',
  position: 'Headteacher',
  email: 'akosua@adomacademy.edu.gh',
  phone: '020 949 2966',
  location: 'Kumasi, Ashanti, Ghana',
  machineId: 'MS-AB12-CD34-EF56-7890',
  requestType: 'New',
  additional: 'Please activate our authorised school computer.',
  confirmed: 'yes',
  website: '',
};
let emulator,
  control,
  redisUrl,
  clock,
  calls,
  accepted,
  mode,
  handler,
  sequence;
const env = {
  LICENSE_REQUEST_ENABLED: 'true',
  REDIS_URL: '',
  RESEND_API_KEY: 'isolated-test-only',
};
const now = () => clock;
function clientFactory(url) {
  const c = createClient({
    url,
    socket: { connectTimeout: 1000, reconnectStrategy: false },
  });
  c.on('error', () => {});
  return c;
}
async function fetcher(url, options) {
  assert.equal(url, 'https://api.resend.com/emails');
  const payload = JSON.parse(options.body),
    key = options.headers['Idempotency-Key'];
  calls.push({ key, payload, body: options.body });
  assert(
    (await control.keys('license:MS-*')).length > 0,
    'Email attempted before record exists',
  );
  if (
    mode === 'all-fail' ||
    (mode === 'applicant-fail' && key.endsWith('/applicant')) ||
    (mode === 'admin-fail' && key.endsWith('/admin'))
  )
    return Response.json({ message: 'simulated failure' }, { status: 503 });
  if (mode === 'network-loss' && key.endsWith('/applicant'))
    throw new Error('simulated connection loss');
  if (accepted.has(key)) {
    assert.equal(accepted.get(key).body, options.body);
    return Response.json({ id: accepted.get(key).id });
  }
  const value = { body: options.body, id: 'test-email-' + accepted.size };
  accepted.set(key, value);
  return Response.json({ id: value.id });
}
function makeHandler(options = {}) {
  return createLicenseRequestHandler({
    env,
    clientFactory,
    fetcher,
    now,
    makeId: () => (++sequence).toString(16).padStart(20, '0').toUpperCase(),
    ...options,
  });
}
async function invoke(body = valid, options = {}) {
  const req = {
    method: 'POST',
    headers: {
      host: 'website.test',
      origin: 'https://website.test',
      'content-type': 'application/json',
      'x-vercel-forwarded-for': '192.0.2.12',
      ...options.headers,
    },
    body,
    socket: { remoteAddress: '127.0.0.1' },
  };
  if (options.method) req.method = options.method;
  const res = {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
  await (options.handler ?? handler)(req, res);
  return res;
}
async function record(reference) {
  return JSON.parse(await control.get('license:' + reference));
}
before(async () => {
  emulator = spawn(
    process.env.MASTER_SUITE_QA_PYTHON ?? 'python',
    ['scripts/test-support/fake-redis.py'],
    { windowsHide: true, env: process.env, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Redis emulator did not start')),
      15000,
    );
    const lines = createInterface({ input: emulator.stdout });
    lines.once('line', (line) => {
      clearTimeout(timer);
      lines.close();
      resolve(JSON.parse(line).port);
    });
    emulator.once('error', reject);
    emulator.stderr.on('data', (data) => {
      if (String(data).includes('Traceback')) reject(new Error(String(data)));
    });
  });
  redisUrl = `redis://127.0.0.1:${port}/15`;
  env.REDIS_URL = redisUrl;
  control = clientFactory(redisUrl);
  await control.connect();
});
beforeEach(async () => {
  await control.flushDb();
  clock = Date.parse('2026-12-05T18:00:00Z');
  calls = [];
  accepted = new Map();
  mode = 'success';
  sequence = 0;
  handler = makeHandler();
});
after(async () => {
  if (control?.isOpen) control.destroy();
  emulator?.kill();
});

void test('all required fields and accuracy confirmation are enforced server-side', async () => {
  for (const field of [
    ...Object.keys(FIELD_LABELS).filter((key) => key !== 'additional'),
    'confirmed',
  ]) {
    const response = await invoke(
      { ...valid, [field]: '' },
      {
        headers: {
          'x-vercel-forwarded-for':
            '192.0.2.' + (Object.keys(FIELD_LABELS).indexOf(field) + 30),
        },
      },
    );
    assert.equal(response.statusCode, 422, field);
    assert(response.body.errors[field]);
  }
  assert.equal(calls.length, 0);
});
void test('accepts Ghanaian Unicode names, apostrophes and international phones; trims values', () => {
  for (const fullName of [
    'Nana Yaa Dɔnkɔr',
    'Nii Odoi',
    'Anne-Marie D’Ávila',
    'Osei',
  ]) {
    for (const phone of [
      '0209492966',
      '+233 20 949 2966',
      '+44 20 7946 0958',
      '+1 (212) 555-0123',
      '+354 555 1234',
    ]) {
      const result = validateLicenseDetails({
        ...valid,
        fullName: '  ' + fullName + '  ',
        phone,
      });
      assert(result.valid, JSON.stringify(result.errors));
      assert.equal(result.details.fullName, fullName);
    }
  }
});
void test('rejects malformed/disposable emails, fake placeholders, markup and malformed IDs', () => {
  const cases = [
    ['email', 'a..b@school.org'],
    ['email', 'x@mailinator.com'],
    ['email', 'x@sub.yopmail.com'],
    ['email', 'x@example.com'],
    ['fullName', 'John Doe'],
    ['fullName', 'AAAAA'],
    ['schoolName', 'Test School'],
    ['location', 'unknown'],
    ['machineId', 'fake-machine'],
    ['schoolId', 'unknown'],
    ['fullName', '<script>alert(1)</script>'],
    ['additional', 'Hello\u0000world request'],
    ['phone', '1111111111'],
    ['schoolName', 'x'.repeat(201)],
  ];
  for (const [field, value] of cases)
    assert(
      validateLicenseDetails({ ...valid, [field]: value }).errors[field],
      field + ': ' + value,
    );
});
void test('records before emails, keeps manual processing, returns a genuine receipt without private fields', async () => {
  const res = await invoke();
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.recorded, true);
  assert.match(res.body.reference, /^MS-[A-F0-9]{20}$/);
  const stored = await record(res.body.reference);
  assert.equal(stored.status, 'Awaiting processing');
  assert.equal(readSavedDetails(stored, env).phone, '+233209492966');
  assert.equal(stored.adminNotified, true);
  assert.equal(stored.applicantNotified, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].payload.to[0], 'support@mastersuiteapp.net');
  assert.equal(calls[0].payload.reply_to, valid.email);
  assert(calls[0].payload.text.includes('Machine ID: ' + valid.machineId));
  assert.equal(res.body.supportNotified, true);
  assert.equal(calls[1].payload.to[0], valid.email);
  assert.equal(res.body.confirmationEmail, 'accepted');
  assert(!JSON.stringify(res.body).includes(env.RESEND_API_KEY));
  assert(!JSON.stringify(res.body).includes(valid.phone));
  assert((await control.ttl('license:' + res.body.reference)) > 0);
});
void test('parallel identical requests create one record and one pair of notifications', async () => {
  const responses = await Promise.all([invoke(), invoke()]);
  assert(responses.every((r) => r.statusCode === 200));
  assert.equal(responses[0].body.reference, responses[1].body.reference);
  assert.equal((await control.keys('license:MS-*')).length, 1);
  assert.equal(accepted.size, 2);
});
void test('changed formatting or reason does not create another request for the same identity', async () => {
  const one = await invoke();
  const two = await invoke({
    ...valid,
    email: valid.email.toUpperCase(),
    schoolId: valid.schoolId.toLowerCase(),
    phone: '+233209492966',
    additional: 'Additional context for the same request.',
  });
  assert.equal(two.body.reference, one.body.reference);
  assert.equal(two.body.duplicate, true);
  assert.equal(calls.length, 2);
});
void test('IP rate limit includes rejected requests and provides Retry-After', async () => {
  for (let i = 0; i < 5; i++)
    assert.equal((await invoke({ ...valid, website: 'spam' })).statusCode, 400);
  const res = await invoke();
  assert.equal(res.statusCode, 429);
  assert(Number(res.headers['Retry-After']) > 0);
  assert.equal(calls.length, 0);
});
void test('daily email, phone and machine limits apply atomically without partial records', async () => {
  for (let i = 0; i < 4; i++) {
    const res = await invoke(
      {
        ...valid,
        schoolId: 'MS-AA-A7B2' + i,
        machineId: 'MS-AB12-CD34-EF56-789' + i,
      },
      { headers: { 'x-vercel-forwarded-for': '192.0.2.' + (50 + i) } },
    );
    assert.equal(res.statusCode, i < 3 ? 200 : 429);
  }
  assert.equal((await control.keys('license:MS-*')).length, 3);
});
void test('method, origin, content type, honeypot, unknown fields and oversized bodies are rejected', async () => {
  assert.equal((await invoke(valid, { method: 'GET' })).statusCode, 405);
  assert.equal(
    (await invoke(valid, { headers: { origin: 'https://other.test' } }))
      .statusCode,
    403,
  );
  assert.equal(
    (await invoke(valid, { headers: { 'content-type': 'text/plain' } }))
      .statusCode,
    415,
  );
  assert.equal((await invoke({ ...valid, website: 'bot' })).statusCode, 400);
  assert.equal(
    (await invoke({ ...valid, arbitrary: 'field' })).statusCode,
    400,
  );
  assert.equal(
    (await invoke({ ...valid, additional: 'x'.repeat(17000) })).statusCode,
    413,
  );
});
void test('without storage the owner is still emailed, limits hold and nothing is claimed as saved', async () => {
  for (const options of [
    { env: { ...env, REDIS_URL: '' } },
    {
      clientFactory: () => ({
        isOpen: false,
        connect: async () => {
          throw Error('offline');
        },
      }),
    },
  ]) {
    const sent = [];
    const direct = makeHandler({
      ...options,
      fetcher: async (url, request) => {
        sent.push(JSON.parse(request.body));
        return mode === 'all-fail'
          ? Response.json({}, { status: 500 })
          : Response.json({ id: 'x' });
      },
    });
    const res = await invoke(valid, { handler: direct });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.recorded, false);
    assert.equal(res.body.supportNotified, true);
    assert.equal(sent[0].to[0], 'support@mastersuiteapp.net');
    assert.equal(sent.length, 2);
    mode = 'all-fail';
    const failed = await invoke(valid, { handler: direct });
    assert.equal(failed.statusCode, 503);
    assert.equal(sent.length, 3, 'no confirmation when the owner has no email');
    mode = 'success';
    await invoke(valid, { handler: direct });
    const stopped = await invoke(valid, { handler: direct });
    assert.equal(stopped.statusCode, 429);
  }
});
void test('unconfirmed durable write produces no success or email', async () => {
  const failing = makeHandler({
    clientFactory: (url) => {
      const c = clientFactory(url),
        send = c.sendCommand.bind(c);
      c.sendCommand = (args) =>
        args[0] === 'EVAL' && args[1] === RECORD_SCRIPT
          ? Promise.reject(Error('write failed'))
          : send(args);
      return c;
    },
  });
  const res = await invoke(valid, { handler: failing });
  assert.equal(res.statusCode, 503);
  assert.equal(calls.length, 0);
  assert.equal((await control.keys('license:MS-*')).length, 0);
});
void test('email failure preserves request; retry skips sent mail and reuses payload/key', async () => {
  mode = 'applicant-fail';
  const first = await invoke();
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.confirmationEmail, 'pending');
  assert.equal(accepted.size, 1);
  const duplicate = await invoke();
  assert.equal(duplicate.body.reference, first.body.reference);
  assert.equal(calls.length, 2);
  await invoke({ ...valid, retryNotifications: true });
  assert.equal(calls.length, 2, 'cooldown must prevent immediate send');
  clock += 61000;
  mode = 'success';
  const retry = await invoke({ ...valid, retryNotifications: true });
  assert.equal(retry.body.confirmationEmail, 'accepted');
  assert.equal(calls.length, 3);
  assert.equal(calls[1].key, calls[2].key);
  assert.equal(calls[1].body, calls[2].body);
});
void test('administrator failure does not suppress applicant confirmation; owner retry only sends missing mail', async () => {
  mode = 'admin-fail';
  const res = await invoke();
  assert.equal(res.body.confirmationEmail, 'accepted');
  assert.equal(res.body.supportNotified, false);
  assert.equal(res.body.canRetryNotifications, true);
  assert.equal(accepted.size, 1);
  clock += 61000;
  mode = 'success';
  await deliverNotifications(
    redisCommands(control),
    await record(res.body.reference),
    { env, fetcher, now, makeId: () => 'owner-lease' },
  );
  assert.equal(accepted.size, 2);
  assert.equal(calls.length, 3);
  assert(calls[2].key.endsWith('/admin'));
});
void test('lost email acknowledgement uses provider idempotency and never duplicates accepted emails', async () => {
  let lost = false;
  const failing = makeHandler({
    clientFactory: (url) => {
      const c = clientFactory(url),
        send = c.sendCommand.bind(c);
      c.sendCommand = (args) => {
        if (!lost && args[0] === 'EVAL' && args[1] === FINISH_SCRIPT) {
          lost = true;
          return Promise.reject(Error('ack lost'));
        }
        return send(args);
      };
      return c;
    },
  });
  const first = await invoke(valid, { handler: failing });
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.confirmationEmail, 'pending');
  clock += 61000;
  const retry = await invoke({ ...valid, retryNotifications: true });
  assert.equal(retry.body.reference, first.body.reference);
  assert.equal(retry.body.confirmationEmail, 'accepted');
  assert.equal(accepted.size, 2);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].body, calls[1].body);
});
void test('ambiguous sends past 23 hours require review, not a blind resend', async () => {
  mode = 'network-loss';
  await invoke();
  const count = calls.length;
  clock += 24 * 3600000;
  mode = 'success';
  const retry = await invoke({ ...valid, retryNotifications: true });
  assert.equal(retry.body.confirmationEmail, 'needs_review');
  assert.equal(retry.body.canRetryNotifications, false);
  assert.equal(calls.length, count);
});
void test('legacy references and notification flags are preserved on safe owner retry', async () => {
  const d = Object.fromEntries(
    Object.keys(FIELD_LABELS).map((k) => [k, valid[k].trim()]),
  );
  d.email = d.email.toLowerCase();
  d.phone = d.phone.replace(/[\s().-]/g, '');
  const reference =
    'MS-' +
    createHash('sha256')
      .update(JSON.stringify(d))
      .digest('hex')
      .slice(0, 20)
      .toUpperCase();
  await control.set(
    'license:' + reference,
    JSON.stringify({
      reference,
      submittedAt: new Date(clock - 60000).toISOString(),
      status: 'Awaiting processing',
      details: d,
      adminNotified: false,
      applicantNotified: true,
    }),
    { EX: 2592000 },
  );
  const res = await invoke({ ...valid, retryNotifications: true });
  assert.equal(res.body.reference, reference);
  assert.equal(res.body.confirmationEmail, 'accepted');
  assert.equal(calls.length, 1);
  assert(calls[0].key.endsWith('/admin'));
});

void test('lost durable-write acknowledgement reads back the record and retry does not create another', async () => {
  const failing = makeHandler({
    clientFactory: (url) => {
      const c = clientFactory(url),
        send = c.sendCommand.bind(c);
      c.sendCommand = async (args) => {
        const value = await send(args);
        if (args[0] === 'EVAL' && args[1] === RECORD_SCRIPT)
          throw new Error('write acknowledgement lost');
        return value;
      };
      return c;
    },
  });
  const first = await invoke(valid, { handler: failing });
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.recorded, true);
  assert.equal(calls.length, 0);
  const retry = await invoke({ ...valid, retryNotifications: true });
  assert.equal(retry.body.reference, first.body.reference);
  assert.equal((await control.keys('license:MS-*')).length, 1);
  assert.equal(accepted.size, 2);
});
void test('disabled configuration fails closed', async () => {
  assert.equal(
    (
      await invoke(valid, {
        handler: makeHandler({
          env: { ...env, LICENSE_REQUEST_ENABLED: 'false' },
        }),
      })
    ).statusCode,
    503,
  );
  assert.equal(calls.length, 0);
});
void test('zero identifiers are rejected while current and legacy identifier formats remain valid', () => {
  assert(
    validateLicenseDetails({ ...valid, schoolId: '0000' }).errors.schoolId,
  );
  assert(
    validateLicenseDetails({ ...valid, machineId: 'MS-0000-0000-0000-0000' })
      .errors.machineId,
  );
  assert(
    validateLicenseDetails({
      ...valid,
      schoolId: 'LEGACY-SCHOOL-001',
      machineId: 'A1'.repeat(32),
    }).valid,
  );
});

void test('legacy School IDs may contain only letters; formatting is not identity verification', () => {
  for (const schoolId of ['ABC', 'ST-MARYS', 'ADOM'])
    assert(validateLicenseDetails({ ...valid, schoolId }).valid, schoolId);
  for (const schoolId of ['UNKNOWN', 'FAKE', 'SCHOOL-ID'])
    assert(
      validateLicenseDetails({ ...valid, schoolId }).errors.schoolId,
      schoolId,
    );
});

void test('storage never holds readable details, and the confirmation repeats nothing typed', async () => {
  const res = await invoke({ ...valid, additional: '' });
  assert.equal(res.statusCode, 200);
  let everything = '';
  for (const key of await control.keys('*'))
    everything += key + (await control.get(key));
  const typed = [
    valid.schoolName,
    valid.fullName,
    valid.email,
    valid.machineId,
    valid.schoolId,
    '209492966',
  ];
  for (const value of typed) assert(!everything.includes(value), value);
  for (const value of typed.slice(0, 5))
    assert(!calls[1].payload.text.includes(value), value);
  assert.throws(() =>
    readSavedDetails(
      { details: JSON.parse(everything.match(/"v1\.[^"]+"/)[0]) },
      { RESEND_API_KEY: 'another-secret' },
    ),
  );
});
void test('a request without a sending page is refused', async () => {
  const res = await invoke(valid, { headers: { origin: undefined } });
  assert.equal(res.statusCode, 403);
  assert.equal(calls.length, 0);
});
void test('the whole site takes at most 40 new requests a day', async () => {
  await control.set('license:rate:day:2026-12-05', '40');
  const res = await invoke();
  assert.equal(res.statusCode, 429);
  assert(!/limit|resend|today/i.test(res.body.message));
  assert(/WhatsApp/.test(res.body.message));
  assert.equal(calls.length, 0);
  assert.equal((await control.keys('license:MS-*')).length, 0);
});
void test('reads pasted activation details and ignores missing values', () => {
  assert.deepEqual(
    readActivationDetails(
      'MasterSuite Activation\r\nSchool Name: Adom Academy\r\nSchool ID: ms-aa-a7b2c\r\nMachine ID: MS-AB12-CD34-EF56-7890\r\nPhone Number: Not provided',
    ),
    {
      schoolName: 'Adom Academy',
      schoolId: 'MS-AA-A7B2C',
      machineId: 'MS-AB12-CD34-EF56-7890',
      phone: '',
    },
  );
  assert.equal(readActivationDetails('hello').machineId, '');
});
