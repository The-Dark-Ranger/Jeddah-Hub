/* A Hub Activity's interactive page (an uploaded HTML file in a sandboxed
 * frame): it must load for every visitor on every kind of screen, survive
 * reloads, and open and close full screen as often as asked, without
 * starting over. EMBED_FILE=<path> runs the same checks on a real file.
 * Named to run after member.spec.ts (files run in name order): visiting an
 * activity page loads the cached activity list, which that file expects fresh. */
import { expect, test, type Browser, type FrameLocator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { EMBED_ACTIVITY_SLUG, EMBED_ID, EMBED_SITE_ID, EMBED_SITE_SLUG, PEOPLE, SITE_FIXTURE, expectNoSidewaysScroll, signIn, watchErrors } from './helpers';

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

/* ── A whole site: several pages, a script, a style sheet, pictures, data ── */

const SITE = `/api/embed/${EMBED_SITE_ID}`;
const siteFiles = () => readdirSync(SITE_FIXTURE, { recursive: true, encoding: 'utf8' })
  .map(p => p.split('\\').join('/')).filter(p => /\.[a-z]+$/.test(p)).sort();

test('a whole site is served file by file, sandboxed, and its links work', async ({ request, page }) => {
  // The site's address opens its start page, inside the site's own folder.
  const start = await request.get(SITE, { maxRedirects: 0 });
  expect(start.status()).toBe(307);
  expect(start.headers()['location']).toBe(`${SITE}/index.html`);

  const home = await request.get(`${SITE}/index.html`);
  expect(home.status()).toBe(200);
  expect(home.headers()['content-type']).toBe('text/html; charset=utf-8');
  expect(home.headers()['content-security-policy']).toMatch(/^sandbox allow-scripts/);
  expect(home.headers()['x-frame-options']).toBe('SAMEORIGIN');

  const pic = await request.get(`${SITE}/assets/dot.png`);
  expect(pic.headers()['content-type']).toBe('image/png');
  expect(pic.headers()['access-control-allow-origin']).toBe('*');
  expect(pic.headers()['cache-control']).toContain('immutable');
  expect(Buffer.compare(await pic.body(), readFileSync(`${SITE_FIXTURE}/assets/dot.png`))).toBe(0);
  // Files uploaded without their folders are still found by name.
  expect((await request.get(`${SITE}/dot.png`)).status()).toBe(200);
  for (const missing of ['assets/none.png', 'assets/%2e%2e/%2e%2e/index.html', 'secret.exe']) {
    const res = await request.get(`${SITE}/${missing}`);
    expect(res.status()).toBe(404);
    expect(res.headers()['cache-control']).toBe('no-store');
  }

  const errors = watchErrors(page);
  await page.goto(SITE);
  await expect(page.locator('h1')).toHaveText('Site test home');
  await expect(page.locator('#config')).toHaveText('config loaded');
  await expect(page.locator('#fetched')).toHaveText('fetched hello');
  await expect(page.locator('#sandbox')).toHaveText('storage blocked');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 246, 236)');
  for (const img of ['#pic', '#logo']) {
    await expect.poll(() => page.locator(img).evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  // A link to another page, with a query string (an emailed RSVP link).
  await page.locator('#next').click();
  await expect(page.locator('h1')).toHaveText('Second page');
  await expect(page.locator('#query')).toHaveText('answer yes');
  await page.locator('#back').click();
  await expect(page.locator('h1')).toHaveText('Site test home');
  expect(errors).toEqual([]);
});

test('a member uploads a whole site from the activity editor: a folder, loose files or a .zip', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext()).newPage();
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.lead);
  await page.goto('/en/dashboard/shaper/activities');
  await page.getByRole('button', { name: 'Propose an activity or workshop' }).first().click();
  const editor = page.getByRole('dialog');
  const field = editor.locator('fieldset').filter({ hasText: 'Interactive page' });
  const preview = editor.frameLocator('iframe[title="Preview"]');
  const count = siteFiles().length;

  const expectSite = async () => {
    await expect(field.getByText(new RegExp(`^${count} files · `))).toBeVisible({ timeout: 30_000 });
    await expect(preview.locator('h1')).toHaveText('Site test home');
    await expect(preview.locator('#config')).toHaveText('config loaded');
    await expect(preview.locator('#fetched')).toHaveText('fetched hello');
    await expect.poll(() => preview.locator('#pic').evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  };

  // A folder: the folder itself is dropped, its own folders kept.
  await field.locator('input[webkitdirectory]').setInputFiles(SITE_FIXTURE);
  await expectSite();
  // Another start page, without uploading again.
  await field.getByLabel('Opens on').selectOption('rsvp.html');
  await expect(preview.locator('h1')).toHaveText('Second page');

  // Loose files, all in one place: found by name.
  await field.locator('input[multiple]').setInputFiles(siteFiles().map(p => `${SITE_FIXTURE}/${p}`));
  await expectSite();

  // A .zip, with a folder around everything and some clutter.
  const zip = new JSZip();
  for (const p of siteFiles()) zip.file(`my-site/${p}`, readFileSync(`${SITE_FIXTURE}/${p}`));
  zip.file('__MACOSX/._index.html', 'x');
  zip.file('my-site/notes.docx', 'x');
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/site.zip', await zip.generateAsync({ type: 'nodebuffer' }));
  await field.locator('input[multiple]').setInputFiles('test-results/site.zip');
  await expectSite();
  await expect(field.getByText('Left out (not a kind of file a page can use): notes.docx')).toBeVisible();

  // Nothing to show: refused with a reason.
  await field.locator('input[multiple]').setInputFiles([`${SITE_FIXTURE}/config.js`, `${SITE_FIXTURE}/assets/dot.png`]);
  await expect(field.getByRole('alert')).toHaveText("There's no web page (.html) among those files.");
  expect(errors).toEqual([]);
});

test('a long page fits its frame, so there is one page to scroll; short and screen-filling pages keep the usual frame', async ({ browser }) => {
  for (const screen of [SCREENS[0], SCREENS[4]]) {
    const { context, page } = await openOn(browser, screen);
    const errors = watchErrors(page);
    await page.goto(`/en/activities/${EMBED_SITE_SLUG}`, { waitUntil: 'load' });
    const height = async () => (await wrap(page).boundingBox())!.height;
    const site = () => page.frames().find(f => f.url().includes(EMBED_SITE_ID))!;

    // The long home page: the frame grows to it and doesn't scroll inside.
    await expect(frame(page).locator('h1')).toHaveText('Site test home', { timeout: 15_000 });
    await expect.poll(height, { timeout: 10_000 }).toBeGreaterThan(2400);
    expect(await site().evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(2);
    await expectNoSidewaysScroll(page);
    // Its end is reached by scrolling the activity page itself.
    await frame(page).locator('#end').scrollIntoViewIfNeeded();
    await expect(frame(page).locator('#end')).toBeInViewport();

    // Another page of the site, a short one: back to the usual frame.
    await frame(page).locator('#next').click();
    await expect(frame(page).locator('h1')).toHaveText('Second page');
    await expect.poll(height, { timeout: 10_000 }).toBeLessThan(screen.height + 1);

    // A page as tall as its window: kept at the usual frame, not grown for ever.
    await frame(page).locator('#loop').click();
    await expect(frame(page).locator('h1')).toHaveText('As tall as its window');
    await page.waitForTimeout(2500);
    expect(await height()).toBeLessThan(screen.height + 1);

    // Full screen still covers the screen, and closes back to the page.
    await page.locator('#interactive').getByRole('button', { name: /full screen/i }).first().click();
    const full = (await page.locator('#interactive [role="dialog"]').boundingBox())!;
    expect(Math.round(full.height)).toBeGreaterThanOrEqual(screen.height - 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#interactive [role="dialog"]')).toHaveCount(0);
    expect(errors).toEqual([]);
    await context.close();
  }
});
