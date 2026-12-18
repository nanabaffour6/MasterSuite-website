// Owner-only CLI. Use the existing secure environment, never credential arguments.
import {
  connectRedis,
  deliverNotifications,
  redisCommands,
} from '../lib/server/license-request.js';

const reference = process.argv[2];
if (!/^MS-[A-F0-9]{20}$/.test(reference ?? ''))
  throw new Error(
    'Usage: node scripts/retry-license-notifications.mjs MS-<20-character reference>',
  );
if (
  process.env.LICENSE_REQUEST_ENABLED !== 'true' ||
  !process.env.REDIS_URL ||
  !process.env.RESEND_API_KEY
)
  throw new Error(
    'Use the existing approved licence-request environment. Credentials must not be passed as arguments.',
  );
const client = connectRedis(process.env.REDIS_URL);
try {
  await client.connect();
  const redis = redisCommands(client);
  const raw = await redis('GET', 'license:' + reference);
  if (!raw) throw new Error('Request not found or retention period expired.');
  const record = await deliverNotifications(redis, JSON.parse(raw), {
    env: process.env,
  });
  console.log(
    JSON.stringify(
      {
        reference,
        notifications: Object.fromEntries(
          ['admin', 'applicant'].map((kind) => [
            kind,
            {
              state: record.notifications?.[kind]?.state ?? 'unknown',
              attempts: record.notifications?.[kind]?.attempts ?? 0,
            },
          ]),
        ),
      },
      null,
      2,
    ),
  );
} catch {
  console.error(
    'Notification retry could not be confirmed. Check the stored request and provider dashboard before retrying.',
  );
  process.exitCode = 1;
} finally {
  if (client.isOpen) client.destroy();
}
