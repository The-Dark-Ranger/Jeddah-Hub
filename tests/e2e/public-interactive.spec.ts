/* A Hub Activity's interactive page (an uploaded HTML file in a sandboxed
 * frame): it must load for every visitor on every kind of screen, survive
 * reloads, and open and close full screen as often as asked, without
 * starting over. EMBED_FILE=<path> runs the same checks on a real file.
 * Named to run after member.spec.ts (files run in name order): visiting an
 * activity page loads the cached activity list, which that file expects fresh. */
import { expect, test, type Browser, type FrameLocator, type Page } from '@playwright/test';
import { EMBED_ACTIVITY_SLUG, EMBED_ID, expectNoSidewaysScroll, watchErrors } from './helpers';

const REAL_FILE = !!process.env.EMBED_FILE;
const PAGE_PATH = `/activities/${EMBED_ACTIVITY_SLUG}`;
const SCREENS = [
  { name: 'iPhone', width: 390, height: 844, mobile: true },
  { name: 'Android', width: 412, height: 915, mobile: true },
  { name: 'phone, landscape', width: 844, height: 390, mobile: true },
  { name: 'tablet', width: 820, height: 1180, mobile: true },
  { name: 'laptop', width: 1366, height: 768, mobile: false },
  { name: 'desktop', width: 1920, height: 1080, mobile: false },
];

const wrap = (page: Page) => page.locator('#interactive [aria-busy]');
const frame = (page: Page): FrameLocator => page.frameLocator('#interactive iframe');

async function openOn(browser: Browser, screen: typeof SCREENS[number]) {
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    isMobile: screen.mobile, hasTouch: screen.mobile,
  });
  return { context, page: await context.newPage() };
}

/** Loaded: the spinner gone and the page inside the frame showing. */
async function expectReady(page: Page) {
  await expect(wrap(page)).toHaveAttribute('aria-busy', 'false', { timeout: 15_000 });
  await expect(page.locator('#interactive [role="status"]')).toHaveCount(0);
  await expect(frame(page).locator('h1').first()).toBeVisible();
}

for (const screen of SCREENS) {
  test(`interactive page loads and goes full screen: ${screen.name}`, async ({ browser }) => {
    const { context, page } = await openOn(browser, screen);
    const errors = watchErrors(page);
    for (const locale of ['en', 'ar']) {
      await page.goto(`/${locale}${PAGE_PATH}`, { waitUntil: 'load' });
      await expectReady(page);
      await expectNoSidewaysScroll(page);
      const box = (await wrap(page).boundingBox())!;
      expect(box.width).toBeLessThanOrEqual(screen.width);
      expect(box.height).toBeGreaterThan(Math.min(300, screen.height * 0.6));
    }

    // Reloading (the page arrives rendered by the server) never leaves the
    // spinner up.
    for (let i = 0; i < 3; i++) {
      await page.reload({ waitUntil: 'load' });
      await expectReady(page);
    }

    if (!REAL_FILE) {
      await frame(page).locator('#bump').click();
      await expect(frame(page).locator('#count')).toHaveText('1');
    }

    // Full screen, again and again, closed each way: the page inside keeps
    // its state (it is the same frame, never reloaded).
    const closers = ['button', 'Escape', 'button'] as const;
    for (const how of closers) {
      await page.locator('#interactive').getByRole('button', { name: /full screen|ملء الشاشة/i }).first().click();
      const dialog = page.locator('#interactive [role="dialog"]');
      await expect(dialog).toBeVisible();
      const full = (await dialog.boundingBox())!;
      expect(Math.round(full.width)).toBeGreaterThanOrEqual(screen.width - 1);
      expect(Math.round(full.height)).toBeGreaterThanOrEqual(screen.height - 1);
      await expect(frame(page).locator('h1').first()).toBeVisible();
      if (!REAL_FILE) await expect(frame(page).locator('#count')).toHaveText('1');
      if (how === 'Escape') await page.keyboard.press('Escape');
      else await dialog.getByRole('button', { name: /exit full screen|الخروج/i }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('html')).not.toHaveCSS('overflow', 'hidden');
    }
    if (!REAL_FILE) await expect(frame(page).locator('#count')).toHaveText('1');

    // Reload starts the page over.
    await page.locator('#interactive').getByRole('button', { name: /reload|إعادة/i }).click();
    await expectReady(page);
    if (!REAL_FILE) await expect(frame(page).locator('#count')).toHaveText('0');

    expect(errors).toEqual([]);
    await context.close();
  });
}

test('the new-tab link opens the page every time', async ({ page, context }) => {
  await page.goto(`/en${PAGE_PATH}`);
  await expectReady(page);
  const link = page.locator('#interactive a[target="_blank"]');
  await expect(link).toHaveAttribute('href', `/api/embed/${EMBED_ID}`);
  for (let i = 0; i < 3; i++) {
    const [tab] = await Promise.all([context.waitForEvent('page'), link.click()]);
    await tab.waitForLoadState('load');
    await expect(tab.locator('h1').first()).toBeVisible();
    await tab.close();
  }
});

test('the page is served sandboxed, and a missing one shows a notice', async ({ request, page }) => {
  const res = await request.get(`/api/embed/${EMBED_ID}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-security-policy']).toMatch(/^sandbox allow-scripts/);
  expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'self'");
  expect(res.headers()['x-frame-options']).toBe('SAMEORIGIN');

  const missing = await request.get('/api/embed/AAAAAAAAAAAAAAAAAAAA');
  expect(missing.status()).toBe(404);
  expect(missing.headers()['cache-control']).toBe('no-store');
  expect(await missing.text()).toContain('no longer available');

  if (!REAL_FILE) {
    // Inside the frame, the site's cookies and storage are out of reach.
    await page.goto(`/en${PAGE_PATH}`);
    await expectReady(page);
    await expect(frame(page).locator('#sandbox')).toHaveText('storage blocked');
  }
});
