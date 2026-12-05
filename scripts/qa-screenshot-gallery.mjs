import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as config from '../lib/site-config.ts';

// Use an existing Playwright installation; no production dependency is needed.
const require = createRequire(import.meta.url);
const qaRequire = process.env.MASTER_SUITE_QA_NODE_MODULES
  ? createRequire(
      path.join(process.env.MASTER_SUITE_QA_NODE_MODULES, 'package.json'),
    )
  : require;
const { chromium } = qaRequire('playwright');
const baseUrl =
  process.env.MASTER_SUITE_PREVIEW_URL ?? 'http://127.0.0.1:4173/';
const outputDir = path.resolve(
  process.env.MASTER_SUITE_QA_OUTPUT ?? 'outputs/gallery-update/qa',
);
fs.mkdirSync(outputDir, { recursive: true });
const expected = [
  ['Module Launcher', 'module-launcher', 1907, 841],
  ['Student Management', 'student-management', 1908, 1004],
  ['Assessment & Results', 'assessment-results', 1900, 994],
  ['Fees & Finance', 'fees-finance', 1908, 997],
  ['Staff & Payroll', 'staff-payroll', 1908, 1008],
  ['Communications', 'communications', 1892, 1010],
];
const local = ['localhost', '127.0.0.1'].includes(new URL(baseUrl).hostname);
const browser = await chromium.launch({
  headless: true,
  ...(process.env.MASTER_SUITE_QA_BROWSER
    ? { executablePath: process.env.MASTER_SUITE_QA_BROWSER }
    : {}),
});
const results = [];

async function swipeNext(page) {
  const viewport = page.locator('#screenshots [data-slot="carousel-content"]');
  await viewport.scrollIntoViewIfNeeded();
  const rect = await viewport.boundingBox();
  const session = await page.context().newCDPSession(page);
  const y = rect.y + rect.height / 2;
  const start = rect.x + rect.width * 0.82;
  const end = rect.x + rect.width * 0.18;
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: start, y }],
  });
  for (let step = 1; step <= 10; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: start + ((end - start) * step) / 10, y }],
    });
    await page.waitForTimeout(16);
  }
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await session.detach();
  await page.waitForTimeout(650);
}

try {
  const widths = process.env.MASTER_SUITE_QA_WIDTHS?.split(',').map(Number) ?? [
    320, 375, 390, 430, 768, 1024, 1280, 1440, 1920,
  ];
  for (const width of widths) {
    const page = await browser.newPage({
      viewport: { width, height: width < 768 ? 920 : 1000 },
      hasTouch: width < 1024,
      isMobile: width < 768,
      deviceScaleFactor: width === 390 ? 2 : 1,
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    if (local) {
      // Vercel injects this endpoint only on hosted deployments.
      await page.route('**/_vercel/insights/script.js', (route) =>
        route.fulfill({ contentType: 'application/javascript', body: '' }),
      );
    }
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const gallery = page.locator('#screenshots');
    await gallery.scrollIntoViewIfNeeded();
    const images = await gallery.locator('img').evaluateAll(async (images) => {
      await Promise.all(
        images.map(async (image) => {
          image.loading = 'eager';
          await image.decode();
        }),
      );
      return images.map((image) => ({
        src: image.getAttribute('src'),
        alt: image.alt,
        width: image.naturalWidth,
        height: image.naturalHeight,
        fit: getComputedStyle(image).objectFit,
      }));
    });
    assert.equal(images.length, 6);
    expected.forEach(([title, slug, w, h], i) => {
      assert.equal(images[i].src, `/assets/mastersuite-${slug}.webp`);
      assert.equal(images[i].width, w, title);
      assert.equal(images[i].height, h, title);
      assert.equal(images[i].fit, 'contain');
      assert(images[i].alt.length > 20);
    });
    const metrics = await page.evaluate(() => ({
      width: innerWidth,
      overflow:
        Math.max(
          document.body.scrollWidth,
          document.documentElement.scrollWidth,
        ) - innerWidth,
      brokenAnchors: [...document.querySelectorAll('a[href^="#"]')]
        .map((a) => a.getAttribute('href'))
        .filter(
          (href) => href.length > 1 && !document.getElementById(href.slice(1)),
        ),
      downloads: [
        ...document.querySelectorAll('a[data-download-platform]'),
      ].map((a) => ({ platform: a.dataset.downloadPlatform, href: a.href })),
      demos: [...document.querySelectorAll('a')]
        .filter((a) => a.textContent.includes('Watch Demo'))
        .map((a) => a.href),
      mailto: [...document.querySelectorAll('a[href^="mailto:"]')].map((a) =>
        a.getAttribute('href'),
      ),
      release: document.querySelector('#download').textContent,
      canonical: document.querySelector('link[rel="canonical"]').href,
      h1: document.querySelectorAll('h1').length,
    }));
    let existingHeaderOverflow = 0;
    if (metrics.overflow > 0) {
      // Baseline branch issue: the unchanged licence button overhangs at 1024px.
      // Prove the gallery is not responsible; do not conceal new overflow.
      assert.equal(width, 1024);
      assert(metrics.overflow <= 3);
      const unrelated = await page.evaluate(() => {
        const gallery = document.getElementById('screenshots');
        const previousDisplay = gallery.style.display;
        gallery.style.display = 'none';
        const withoutGallery =
          Math.max(
            document.body.scrollWidth,
            document.documentElement.scrollWidth,
          ) - innerWidth;
        gallery.style.display = previousDisplay;
        const offenders = [
          ...document.querySelectorAll('header button'),
        ].filter((button) => button.getBoundingClientRect().right > innerWidth);
        return {
          withoutGallery,
          labels: offenders.map((button) => button.textContent.trim()),
        };
      });
      assert.equal(unrelated.withoutGallery, metrics.overflow);
      assert.deepEqual(unrelated.labels, ['Request License']);
      existingHeaderOverflow = metrics.overflow;
    }
    const galleryBounds = await gallery.boundingBox();
    assert(
      galleryBounds.x >= 0 && galleryBounds.x + galleryBounds.width <= width,
    );
    assert.deepEqual(metrics.brokenAnchors, []);
    assert(metrics.downloads.length >= 2);
    metrics.downloads.forEach((link) =>
      assert.equal(
        link.href,
        link.platform === 'android'
          ? config.MASTER_SUITE_COMPANION_DOWNLOAD_URL
          : config.MASTER_SUITE_DOWNLOAD_URL,
      ),
    );
    assert(metrics.demos.length > 0);
    metrics.demos.forEach((href) =>
      assert.equal(href, config.MASTER_SUITE_DEMO_URL),
    );
    metrics.mailto.forEach((href) =>
      assert.equal(href, config.MASTER_SUITE_SUPPORT_MAILTO),
    );
    assert(
      metrics.release.includes(config.MASTER_SUITE_VERSION) &&
        metrics.release.includes(config.MASTER_SUITE_BUILD),
    );
    assert.equal(metrics.canonical, config.MASTER_SUITE_SITE_URL);
    assert.equal(metrics.h1, 1);
    assert(
      (await gallery.textContent()).includes(
        'Screenshots contain fictional demonstration data.',
      ),
    );

    await page
      .getByRole('button', {
        name: 'Open Module Launcher screenshot',
        exact: true,
      })
      .focus();
    await page.keyboard.press('Enter');
    const dialog = page
      .getByRole('dialog')
      .filter({ has: page.locator('[data-lightbox-title]') });
    await dialog.waitFor({ state: 'visible' });
    assert.equal(
      await dialog.locator('[data-lightbox-title]').textContent(),
      'Module Launcher',
    );
    if (width === 1440 || width === 390) {
      for (let i = 1; i < 6; i++) {
        await page.keyboard.press('ArrowRight');
        assert.equal(
          await dialog.locator('[data-lightbox-title]').textContent(),
          expected[i][0],
        );
        await dialog.locator('img').evaluate((img) => img.decode());
      }
      await page.keyboard.press('ArrowRight');
      assert.equal(
        await dialog.locator('[data-lightbox-title]').textContent(),
        'Module Launcher',
      );
      await page.keyboard.press('ArrowLeft');
      assert.equal(
        await dialog.locator('[data-lightbox-title]').textContent(),
        'Communications',
      );
      await dialog
        .getByRole('button', { name: 'Show next screenshot', exact: true })
        .click();
      assert.equal(
        await dialog.locator('[data-lightbox-title]').textContent(),
        'Module Launcher',
      );
      await dialog
        .getByRole('button', { name: 'Show previous screenshot', exact: true })
        .click();
      assert.equal(
        await dialog.locator('[data-lightbox-title]').textContent(),
        'Communications',
      );
      await dialog.locator('img').evaluate((img) => img.decode());
      await page.screenshot({
        path: path.join(outputDir, `lightbox-${width}.png`),
      });
      const dialogBounds = await dialog.boundingBox();
      assert(
        dialogBounds.x >= 0 && dialogBounds.x + dialogBounds.width <= width + 1,
      );
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });

    if (width === 1440 || width === 390) {
      for (let i = 0; i < 6; i++) {
        const button = page.getByRole('button', {
          name: `Open ${expected[i][0]} screenshot`,
          exact: true,
        });
        await page.waitForFunction(
          (title) => {
            const button = document.querySelector(
              `button[aria-label="Open ${title} screenshot"]`,
            );
            const frame = document.querySelector(
              '#screenshots [data-slot="carousel-content"]',
            );
            return (
              Math.abs(
                button.getBoundingClientRect().x -
                  frame.getBoundingClientRect().x,
              ) < 20
            );
          },
          expected[i][0],
          { timeout: 3000 },
        );
        const bounds = await button.boundingBox();
        const frame = await page
          .locator('#screenshots [data-slot="carousel-content"]')
          .boundingBox();
        assert(
          Math.abs(bounds.x - frame.x) < 20,
          `Slide ${i} not aligned at ${width}: ${bounds.x} vs ${frame.x}`,
        );
        await button.click();
        assert.equal(
          await dialog.locator('[data-lightbox-title]').textContent(),
          expected[i][0],
        );
        await dialog
          .getByRole('button', { name: 'Close', exact: true })
          .click();
        await dialog.waitFor({ state: 'hidden' });
        if (i < 5) {
          if (width === 390) await swipeNext(page);
          else {
            await gallery
              .getByRole('button', { name: 'Next slide', exact: true })
              .click();
            await page.waitForTimeout(650);
          }
        }
      }
      if (width === 1440) {
        for (let i = 0; i < 5; i++) {
          await gallery
            .getByRole('button', { name: 'Previous slide', exact: true })
            .click();
          await page.waitForTimeout(650);
        }
      } else {
        // Keyboard carousel navigation also works on touch layouts.
        await page
          .getByRole('button', {
            name: 'Open Communications screenshot',
            exact: true,
          })
          .focus();
        for (let i = 0; i < 5; i++) {
          await page.keyboard.press('ArrowLeft');
          await page.waitForTimeout(650);
        }
      }
      await gallery.screenshot({
        path: path.join(outputDir, `gallery-${width}.png`),
      });
    }
    if (width === 390) {
      await page.getByLabel('Open navigation menu').click();
      await page
        .getByRole('dialog')
        .getByRole('link', { name: 'Screenshots', exact: true })
        .click();
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
      assert.equal(new URL(page.url()).hash, '#screenshots');
    }
    if (width === 1440 || width === 390) {
      await page
        .getByRole('button', { name: 'Request License', exact: true })
        .first()
        .click();
      const licence = page.getByRole('dialog', {
        name: 'Request License',
        exact: true,
      });
      await licence
        .getByRole('button', { name: /New License For schools/ })
        .click();
      assert.equal(await licence.locator('form input[required]').count(), 8);
      assert.equal(await licence.locator('form select[required]').count(), 1);
      await licence
        .getByRole('button', { name: 'Close licence request', exact: true })
        .click();
      // No licence request is submitted; email and Redis integrations are untouched.
    }
    assert.deepEqual(errors, [], `Browser errors at ${width}`);
    results.push({
      width,
      imageCount: images.length,
      overflow: metrics.overflow,
      existingHeaderOverflow,
      galleryWithinViewport: true,
      imagesDecoded: true,
      lightboxOpenClose: true,
      navigationAndLinks: true,
      ...(width === 1440 || width === 390
        ? {
            allSlidesAndKeyboard: true,
            licenceFormOpens: true,
            ...(width === 390
              ? { touchSwipe: true }
              : { carouselButtons: true }),
          }
        : {}),
      browserErrors: errors,
    });
    console.log(`PASS ${width}px`);
    await page.close();
  }
  const crawler = await browser.newPage({ javaScriptEnabled: false });
  await crawler.goto(baseUrl);
  assert.equal(await crawler.locator('#screenshots img').count(), 6);
  assert(
    (await crawler.locator('#screenshots').textContent()).includes(
      'fictional demonstration data',
    ),
  );
  results.push({ prerenderedSixImagesWithoutJavaScript: true });
  fs.writeFileSync(
    path.join(outputDir, 'results.json'),
    JSON.stringify(results, null, 2),
  );
  console.log('Screenshot gallery validation passed.');
} finally {
  await browser.close();
}
