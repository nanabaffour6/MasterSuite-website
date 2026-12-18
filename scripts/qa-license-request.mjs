import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = process.env.MASTER_SUITE_QA_NODE_MODULES
  ? createRequire(
      path.join(process.env.MASTER_SUITE_QA_NODE_MODULES, 'package.json'),
    )
  : createRequire(import.meta.url);
const { chromium } = require('playwright');
const baseUrl =
  process.env.MASTER_SUITE_PREVIEW_URL ?? 'http://127.0.0.1:4173/';
const out = path.resolve(
  process.env.MASTER_SUITE_QA_OUTPUT ?? 'outputs/license-request/ui',
);
fs.mkdirSync(out, { recursive: true });
const widths = process.env.MASTER_SUITE_QA_WIDTHS?.split(',').map(Number) ?? [
  320, 375, 390, 430, 768, 1024, 1280, 1440, 1920,
];
const values = {
  schoolName: 'Cedar Grove Academy',
  location: 'Accra, Greater Accra, Ghana',
  schoolId: 'MS-CGA-A7B2C',
  machineId: 'MS-AB12-CD34-EF56-7890',
  fullName: 'Nana Yaa Dɔnkɔr',
  email: 'review@cedargrove.edu.gh',
  phone: '+233209492966',
  additional: 'Please activate our authorised school computer.',
};
const browser = await chromium.launch({
  headless: true,
  ...(process.env.MASTER_SUITE_QA_BROWSER
    ? { executablePath: process.env.MASTER_SUITE_QA_BROWSER }
    : {}),
});
const results = [];
async function choose(page, title = 'New License') {
  await page
    .getByRole('button', { name: 'Request License', exact: true })
    .first()
    .click();
  await page
    .getByRole('dialog', { name: 'Request License', exact: true })
    .getByRole('button', { name: new RegExp('^' + title) })
    .click();
}
async function fill(page) {
  for (const [key, value] of Object.entries(values))
    await page.locator('#licence-' + key).fill(value);
  await page.locator('#licence-position').selectOption('Administrator');
  await page.locator('#licence-confirmed').check();
}
function receipt(body, overrides = {}) {
  return {
    recorded: true,
    reference: 'MS-ABCDEF1234567890ABCD',
    duplicate: false,
    summary: {
      schoolName: body.schoolName,
      requestType: body.requestType,
      email: body.email,
    },
    confirmationEmail: 'accepted',
    canRetryNotifications: false,
    retryAfterSeconds: 0,
    ...overrides,
  };
}
try {
  for (const width of widths) {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
      hasTouch: width < 1280,
      isMobile: width < 768,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    if (['localhost', '127.0.0.1'].includes(new URL(baseUrl).hostname))
      await page.route('**/_vercel/insights/script.js', (r) =>
        r.fulfill({ contentType: 'application/javascript', body: '' }),
      );
    let scenario = 'success',
      requests = 0,
      lastBody,
      release;
    await page.route('**/api/license-request', async (route) => {
      requests++;
      lastBody = route.request().postDataJSON();
      if (scenario === 'wait')
        await new Promise((resolve) => {
          release = resolve;
        });
      const status =
        scenario === 'unavailable' ? 503 : scenario === 'invalid' ? 422 : 200;
      const body =
        scenario === 'unavailable'
          ? {
              message:
                'Storage unavailable. Your entries are preserved. Retry safely.',
            }
          : scenario === 'invalid'
            ? {
                message: 'Please check the highlighted fields.',
                errors: { schoolId: 'Copy your School ID again.' },
              }
            : receipt(
                lastBody,
                scenario === 'not-recorded'
                  ? { recorded: false }
                  : scenario === 'email-failed'
                    ? {
                        confirmationEmail: 'pending',
                        canRetryNotifications: true,
                        retryAfterSeconds: 0,
                      }
                    : {},
              );
      await route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    });
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const bounds = await page.evaluate(() => {
      const old = document.body.style.overflowX,
        oldRoot = document.documentElement.style.overflowX;
      document.body.style.overflowX = 'visible';
      document.documentElement.style.overflowX = 'visible';
      const overflow =
        Math.max(
          document.body.scrollWidth,
          document.documentElement.scrollWidth,
        ) - innerWidth;
      const clipped = [...document.querySelectorAll('header a,header button')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && (r.x < 0 || r.right > innerWidth);
        })
        .map((e) => e.textContent);
      document.body.style.overflowX = old;
      document.documentElement.style.overflowX = oldRoot;
      return { overflow, clipped };
    });
    assert.equal(bounds.overflow, 0, JSON.stringify({ width, ...bounds }));
    assert.deepEqual(bounds.clipped, []);
    if (width === 390 || width === 1024 || width === 1440)
      await page.screenshot({
        path: path.join(out, 'after-navbar-' + width + '.png'),
      });
    if (width < 1280) {
      await page
        .getByRole('button', { name: 'Open navigation menu', exact: true })
        .click();
      const sheet = page
        .getByRole('dialog')
        .filter({
          has: page.getByRole('link', { name: 'Features', exact: true }),
        });
      assert(
        await sheet
          .getByRole('button', { name: 'Request License', exact: true })
          .isVisible(),
      );
      await sheet
        .getByRole('button', { name: 'Request License', exact: true })
        .click();
    } else
      await page
        .getByRole('button', { name: 'Request License', exact: true })
        .first()
        .click();
    const dialog = page.getByRole('dialog', {
      name: 'Request License',
      exact: true,
    });
    await dialog.waitFor({ state: 'visible' });
    await page.waitForTimeout(250);
    assert(
      await dialog.evaluate((d) => d.contains(document.activeElement)),
      'Focus escaped licence modal',
    );
    assert.equal(
      await dialog
        .getByRole('button')
        .filter({ hasText: /^(New License|License Renewal|License Transfer)/ })
        .count(),
      3,
    );
    assert(
      (await dialog.textContent()).includes(
        'No Subscription. No Monthly Fees. No Hidden Charges.',
      ),
    );
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: path.join(out, 'type-selection-' + width + '.png'),
      });
    await dialog.getByRole('button', { name: /^New License/ }).click();
    await dialog
      .getByRole('button', { name: 'Submit License Request', exact: true })
      .click();
    assert.equal(requests, 0);
    assert(await dialog.getByRole('alert').isVisible());
    assert.equal(await dialog.locator('input[required]').count(), 8);
    assert.equal(await dialog.locator('select[required]').count(), 1);
    assert.equal(await dialog.locator('textarea[required]').count(), 1);
    await fill(page);
    await page
      .locator('#licence-schoolName')
      .fill('  ' + values.schoolName + '  ');
    await page.locator('#licence-schoolName').blur();
    assert.equal(
      await page.locator('#licence-schoolName').inputValue(),
      values.schoolName,
    );
    for (const title of [
      'License Renewal',
      'License Transfer',
      'New License',
    ]) {
      await dialog
        .getByRole('button', { name: 'Change type', exact: true })
        .click();
      await dialog
        .getByRole('button', { name: new RegExp('^' + title) })
        .click();
      for (const [field, value] of Object.entries(values))
        assert.equal(
          await page.locator('#licence-' + field).inputValue(),
          value,
        );
      assert(await page.locator('#licence-confirmed').isChecked());
    }
    if (width === 390 || width === 1440) {
      await dialog.evaluate((d) => (d.scrollTop = 0));
      await page.screenshot({
        path: path.join(out, 'request-form-' + width + '.png'),
      });
      await dialog.evaluate((d) => (d.scrollTop = d.scrollHeight));
      await page.screenshot({
        path: path.join(out, 'request-form-bottom-' + width + '.png'),
      });
    }
    scenario = 'wait';
    await dialog
      .getByRole('button', { name: 'Submit License Request', exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector('button[type="submit"]').disabled,
    );
    assert(
      await dialog
        .getByRole('button', { name: 'Saving your request…', exact: true })
        .isDisabled(),
    );
    await page.keyboard.press('Escape');
    assert(await dialog.isVisible());
    assert.equal(
      await dialog
        .getByRole('heading', { name: 'Licence Request Received', exact: true })
        .count(),
      0,
    );
    await dialog.locator('form').evaluate((form) => {
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
    assert.equal(requests, 1);
    scenario = 'success';
    release();
    await dialog
      .getByRole('heading', { name: 'Licence Request Received', exact: true })
      .waitFor();
    assert((await dialog.textContent()).includes('0–1 hour'));
    assert((await dialog.textContent()).includes('not a guaranteed deadline'));
    assert.equal(lastBody.requestType, 'New');
    await dialog
      .getByRole('button', { name: 'Copy Reference', exact: true })
      .click();
    await dialog.getByText('Reference copied.', { exact: true }).waitFor();
    assert((await dialog.textContent()).includes('Reference copied.'));
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      'MS-ABCDEF1234567890ABCD',
    );
    if (width === 390 || width === 1440) {
      await dialog.evaluate((d) => (d.scrollTop = 0));
      await page.screenshot({
        path: path.join(out, 'confirmation-' + width + '.png'),
      });
    }
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    // Recoverable API errors keep every field and never show premature success.
    if (width === 390 || width === 1440) {
      await choose(page, 'License Transfer');
      await fill(page);
      scenario = 'unavailable';
      await dialog
        .getByRole('button', { name: 'Submit License Request', exact: true })
        .click();
      await dialog.getByRole('alert').waitFor();
      for (const [field, value] of Object.entries(values))
        assert.equal(
          await page.locator('#licence-' + field).inputValue(),
          value,
        );
      scenario = 'invalid';
      await dialog
        .getByRole('button', { name: 'Submit License Request', exact: true })
        .click();
      await page.waitForFunction(
        () =>
          document
            .getElementById('licence-schoolId')
            .getAttribute('aria-invalid') === 'true',
      );
      assert(
        (await dialog.textContent()).includes('Copy your School ID again.'),
      );
      scenario = 'not-recorded';
      await dialog
        .getByRole('button', { name: 'Submit License Request', exact: true })
        .click();
      await page.waitForFunction(() =>
        document
          .querySelector('dialog[open]')
          .textContent.includes('could not confirm'),
      );
      assert.equal(
        await dialog
          .getByRole('heading', {
            name: 'Licence Request Received',
            exact: true,
          })
          .count(),
        0,
      );
      scenario = 'email-failed';
      await dialog
        .getByRole('button', { name: 'Submit License Request', exact: true })
        .click();
      await dialog
        .getByRole('heading', { name: 'Licence Request Received', exact: true })
        .waitFor();
      assert(
        (await dialog.textContent()).includes(
          'Email confirmation is not yet confirmed',
        ),
      );
      scenario = 'success';
      await dialog
        .getByRole('button', { name: 'Retry email notification', exact: true })
        .click();
      await page.waitForFunction(() =>
        document
          .querySelector('dialog[open]')
          .textContent.includes('accepted for delivery'),
      );
      assert.equal(lastBody.retryNotifications, true);
      // Native modal traps keyboard focus and Escape closes it when idle.
      for (let i = 0; i < 15; i++) {
        await page.keyboard.press('Tab');
        assert(
          await dialog.evaluate((d) => d.contains(document.activeElement)),
        );
      }
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await choose(page);
      await page.locator('#licence-email').fill('person@mailinator.com');
      await page.locator('#licence-email').blur();
      assert.equal(
        await page.locator('#licence-email').getAttribute('aria-invalid'),
        'true',
      );
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(
      errors.filter(
        (message) =>
          !/^Failed to load resource: the server responded with a status of (503|422)/.test(
            message,
          ),
      ),
      [],
      `Unexpected browser error at ${width}`,
    );
    results.push({
      width,
      overflow: 0,
      headerControlsFit: true,
      threeTypes: true,
      requiredFields: true,
      backForwardPreservesData: true,
      duplicateClickBlocked: true,
      confirmationOnlyAfterRecorded: true,
      copyReference: true,
      mobileMenu: width < 1280 ? 'passed' : 'desktop',
      ...(width === 390 || width === 1440
        ? {
            recoverableErrors: true,
            serverFieldErrors: true,
            unconfirmedResponseRejected: true,
            emailRetry: true,
            keyboardFocus: true,
          }
        : {}),
      integration: 'Browser API responses mocked; no real requests/emails',
    });
    console.log('PASS licence UI ' + width + 'px');
    await context.close();
  }
  fs.writeFileSync(
    path.join(out, 'results.json'),
    JSON.stringify(results, null, 2),
  );
} finally {
  await browser.close();
}
