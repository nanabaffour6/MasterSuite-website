# MasterSuite-website

The public website of MasterSuite (React and Vite, hosted on Vercel).

## Licence requests

`api/license-request.js` saves each request, emails it to support@mastersuiteapp.net and sends the school a confirmation. Set these in Vercel, never in this repository:

- `RESEND_API_KEY`: a Resend key with sending access. mastersuiteapp.net must be verified in Resend.
- `REDIS_URL` (optional): storage for saved copies and stronger limits. Without it, or when it is down, requests are still emailed but no copy is saved.
- `LICENSE_REQUEST_ENABLED`: `true` to accept requests.

If one is missing, or anything fails, the form tells the school that nothing was sent and offers WhatsApp. It never says why.

Saved copies are kept for 30 days and encrypted with a key made from `RESEND_API_KEY`. After that key is changed, older copies cannot be read. The emails are not affected.

- Read a saved copy: `node scripts/read-licence-request.mjs MS-...`
- Send emails that did not go: `node scripts/retry-license-notifications.mjs MS-...`

`npm test` checks the rules. It needs Python with `scripts/test-support/requirements.txt`; set `MASTER_SUITE_QA_PYTHON` if the command is not `python`.
