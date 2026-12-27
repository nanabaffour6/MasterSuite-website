// Owner-only CLI. Prints the saved copy of one request (kept for 30 days).
// Use the existing secure environment, never credential arguments.
import {
  connectRedis,
  readSavedDetails,
  redisCommands,
} from '../lib/server/license-request.js';
import { requestLines } from '../lib/license-request-validation.js';

const reference = process.argv[2];
if (!/^MS-[A-F0-9]{20}$/.test(reference ?? ''))
  throw new Error(
    'Usage: node scripts/read-licence-request.mjs MS-<20-character reference>',
  );
if (!process.env.REDIS_URL || !process.env.RESEND_API_KEY)
  throw new Error('REDIS_URL and RESEND_API_KEY must be set.');
const client = connectRedis(process.env.REDIS_URL);
try {
  await client.connect();
  const raw = await redisCommands(client)('GET', 'license:' + reference);
  if (!raw) throw new Error('Not found, or older than 30 days.');
  const record = JSON.parse(raw);
  console.log('Submitted: ' + record.submittedAt);
  console.log(requestLines(readSavedDetails(record, process.env)).join('\n'));
} finally {
  if (client.isOpen) client.destroy();
}
