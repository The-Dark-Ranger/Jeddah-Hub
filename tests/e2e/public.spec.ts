/* The public site: every page opens in both languages, on phone and desktop. */
import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { ACTIVE_ACTIVITIES, expectNoSidewaysScroll, PHOTO_PATH, PUBLISHED_POST, watchErrors } from './helpers';
import { TEST_PASS_TOKEN } from '../../src/lib/serverRecaptcha';

const PAGES = ['', '/about', '/projects', '/projects/green-jeddah', '/news', `/news/${PUBLISHED_POST.slug}`,
  '/become-a-shaper', '/contact', '/login', '/privacy-policy', '/terms-of-use'];
const SCREENS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1366, height: 800 },
];

for (const screen of SCREENS) {
  for (const locale of ['en', 'ar']) {
    test(`public pages open cleanly: ${locale}, ${screen.name}`, async ({ page }) => {
      await page.setViewportSize({ width: screen.width, height: screen.height });
      const errors = watchErrors(page);
      for (const path of PAGES) {
        const res = await page.goto(`/${locale}${path}`, { waitUntil: 'load' });
        expect(res?.status(), `/${locale}${path}`).toBe(200);
        await expect(page.locator('h1').first()).toBeVisible();
        await expectNoSidewaysScroll(page);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('the Initiatives page has no summary strip', async ({ page }) => {
  await page.goto('/en/projects');
  await expect(page.getByRole('link', { name: /Green Jeddah/ })).toBeVisible();
  await expect(page.locator('dl')).toHaveCount(0);
  await expect(page.getByText('Shapers involved')).toHaveCount(0);
  await expect(page.getByText('Focus areas')).toHaveCount(0);
});

test('a news post shows its photos on the list and the post', async ({ page }) => {
  await page.goto('/en/news');
  const card = page.getByRole('link', { name: new RegExp(PUBLISHED_POST.title) });
  await expect(card.locator('img').first()).toHaveAttribute('src', new RegExp(encodeURIComponent(PHOTO_PATH)));

  await card.click();
  await page.waitForURL(`**/news/${PUBLISHED_POST.slug}`);
  await expect(page.locator(`article figure img[src="${PHOTO_PATH}"]`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Gallery' })).toBeVisible();
});

test('a shared news post has its own title and picture, and the share links carry its address', async ({ page }) => {
  await page.goto(`/en/news/${PUBLISHED_POST.slug}`);
  await expect(page.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', new RegExp(`news%2F${PUBLISHED_POST.slug}`));
  await expect(page).toHaveTitle(new RegExp(PUBLISHED_POST.title));
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', new RegExp(PHOTO_PATH));
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/en/news/${PUBLISHED_POST.slug}`));
});

test('photos are served as images, and bad addresses are refused', async ({ request }) => {
  const ok = await request.get(PHOTO_PATH);
  expect(ok.status()).toBe(200);
  expect(ok.headers()['content-type']).toBe('image/jpeg');
  expect(ok.headers()['x-content-type-options']).toBe('nosniff');
  expect((await request.get('/api/media/not-a-real-id')).status()).toBe(404);
});

test('server routes refuse what they should', async ({ request }) => {
  // Uploading a photo needs a signed-in member.
  expect((await request.post('/api/media', { data: { data: 'x' } })).status()).toBe(401);
  // So does dropping the public pages' cache.
  expect((await request.post('/api/revalidate')).status()).toBe(401);
  // Account routes are for curators.
  expect((await request.post('/api/members/create-account', { data: {} })).status()).toBe(401);
  // Every change sent from another website's page is refused, before any
  // route runs: forms, admin routes, and pages alike.
  const evil = { origin: 'https://evil.example' };
  expect((await request.post('/api/contact/send', { data: {}, headers: evil })).status()).toBe(403);
  expect((await request.post('/api/members/create-account', { data: {}, headers: evil })).status()).toBe(403);
  expect((await request.post('/api/revalidate', { headers: { 'sec-fetch-site': 'cross-site' } })).status()).toBe(403);
  expect((await request.post('/api/media', { data: {}, headers: { 'sec-fetch-site': 'same-site' } })).status()).toBe(403);
  expect((await request.post('/en/contact', { data: {}, headers: evil })).status()).toBe(403);
});

test('the server checks the sign-in form for bots too', async ({ request }) => {
  const attempt = (extra: object) => request.post('/api/verify-recaptcha', { data: { token: 'x', action: 'login', email: 'bot-check@example.org', ...extra } });
  // The hidden field filled in, sent instantly, or with no timing at all.
  expect((await attempt({ website: 'spam', elapsedMs: 5000 })).status()).toBe(403);
  expect((await attempt({ elapsedMs: 200 })).status()).toBe(403);
  expect((await attempt({})).status()).toBe(403);
});

test('the server slows down and then limits sign-in attempts per account, whatever the browser does', async ({ request }) => {
  // `ip` stands in for the visitor's network (locally nothing else sets it),
  // so this part doesn't share the per-network limit with the part below.
  const send = (email: string, token: string, ip = '198.51.100.1') =>
    request.post('/api/verify-recaptcha', { data: { token, action: 'login', email, website: '', elapsedMs: 5000 }, headers: { 'x-real-ip': ip } });
  // Attempts that fail reCAPTCHA aren't counted: sending someone's address
  // over and over can't lock them out.
  for (let i = 0; i < 12; i++) expect((await send('victim@example.org', 'x', '198.51.100.2')).status()).toBe(400);
  expect((await send('victim@example.org', TEST_PASS_TOKEN, '198.51.100.2')).status()).toBe(200);

  // Attempts that pass it are: the first 10 go through, and from the fourth
  // on each is answered a second later (up to 5).
  const attempt = () => send('target@example.org', TEST_PASS_TOKEN);
  for (let i = 0; i < 10; i++) {
    const started = Date.now();
    expect((await attempt()).status()).not.toBe(429);
    if (i >= 3) expect(Date.now() - started).toBeGreaterThanOrEqual(Math.min(i - 2, 5) * 1000 - 50);
  }
  expect((await attempt()).status()).toBe(429);
  // Other accounts aren't affected.
  const other = await request.post('/api/verify-recaptcha', { data: { token: 'x', action: 'login', email: 'someone@example.org', elapsedMs: 5000 } });
  expect(other.status()).not.toBe(429);
});

test('security headers are sent', async ({ request }) => {
  const res = await request.get('/en');
  const headers = res.headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-powered-by']).toBeUndefined();
});

test('on a phone, the open menu stays put: the page does not scroll under it and the bar stays', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en', { waitUntil: 'networkidle' });
  const bar = page.getByRole('navigation', { name: 'Main navigation' });
  // Partway down the page, then up a little so the bar is showing.
  await page.evaluate(() => window.scrollTo({ top: 900, behavior: 'instant' }));
  await expect(bar).toHaveClass(/navbarHidden/);
  await page.evaluate(() => window.scrollTo({ top: 850, behavior: 'instant' }));
  await expect(bar).not.toHaveClass(/navbarHidden/);
  await expect.poll(async () => (await bar.boundingBox())?.y).toBe(0);
  const before = await page.evaluate(() => window.scrollY);

  await page.getByRole('button', { name: 'Toggle menu' }).click();
  await expect(page.getByRole('link', { name: 'Member Login' }).last()).toBeVisible();
  // Trying to scroll the page down while the menu is open (this used to
  // move the page and tuck the bar away, leaving a gap above the menu).
  await page.evaluate(() => window.scrollBy({ top: 1200, behavior: 'instant' }));
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.scrollY)).toBe(0); // pinned: nothing to scroll
  expect((await bar.boundingBox())?.y).toBe(0);

  await page.keyboard.press('Escape');
  // Back exactly where the reader was.
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(Math.round(before));
});

/** The emulator's database, as the server sees it (Admin SDK). */
async function serverDb() {
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
  const { getApps, initializeApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));
}

test('a newsletter link takes an address off the list, only with its own token', async ({ page, request }) => {
  const db = await serverDb();
  const subscribe = async (email: string, token: string) => {
    const id = createHash('sha256').update(email).digest('hex');
    await db.doc(`newsletter_subscribers/${id}`).set({ email, unsubToken: token, subscribedAt: new Date().toISOString(), locale: 'en' });
    return id;
  };
  const listed = async (id: string) => (await db.doc(`newsletter_subscribers/${id}`).get()).exists;

  const token = 'tok_abcdefghijklmnopqrstuvwx';
  const id = await subscribe('leaving@example.com', token);
  // A wrong token changes nothing, and answers like an address not on the list.
  expect((await request.post('/api/newsletter/unsubscribe', { data: { id, t: 'not_the_right_token_12345' } })).status()).toBe(404);
  // Opening the link (as link scanners do) only leads to the page.
  const opened = await request.get(`/api/newsletter/unsubscribe?id=${id}&t=${token}&l=ar`, { maxRedirects: 0 });
  expect(opened.status()).toBe(303);
  expect(opened.headers().location).toContain(`/ar/unsubscribe?id=${id}&t=${token}`);
  expect(await listed(id)).toBe(true);

  // The page asks first, then takes the address off.
  await page.goto(`/en/unsubscribe?id=${id}&t=${token}`);
  await page.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.getByRole('heading', { name: "You're unsubscribed" })).toBeVisible();
  expect(await listed(id)).toBe(false);
  // The same link again: nothing left to do.
  await page.reload();
  await page.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(page.getByText("This link doesn't work any more", { exact: false })).toBeVisible();

  // A mail app's own Unsubscribe button (RFC 8058 one-click).
  const id2 = await subscribe('oneclick@example.com', 'tok_zyxwvutsrqponmlkjihgfedc');
  const oneClick = await request.post(`/api/newsletter/unsubscribe?id=${id2}&t=tok_zyxwvutsrqponmlkjihgfedc&l=en`, { form: { 'List-Unsubscribe': 'One-Click' } });
  expect(oneClick.status()).toBe(200);
  expect(await listed(id2)).toBe(false);
});

test('a newsletter signup joins the list only through its own confirmation link', async ({ page, request }) => {
  const db = await serverDb();
  const pending = async (email: string, token: string, ageMs = 0) => {
    const id = createHash('sha256').update(email).digest('hex');
    await db.doc(`newsletter_pending/${id}`).set({ email, token, locale: 'en', requestedAt: new Date(Date.now() - ageMs).toISOString() });
    return id;
  };
  const listed = async (id: string) => (await db.doc(`newsletter_subscribers/${id}`).get()).exists;

  const token = 'conf_abcdefghijklmnopqrstuv';
  const id = await pending('joining@example.com', token);
  // A wrong token changes nothing.
  expect((await request.post('/api/newsletter/confirm', { data: { id, t: 'not_the_right_token_12345' } })).status()).toBe(404);
  // Opening the link (as link scanners do) only leads to the page.
  const opened = await request.get(`/api/newsletter/confirm?id=${id}&t=${token}&l=ar`, { maxRedirects: 0 });
  expect(opened.status()).toBe(303);
  expect(opened.headers().location).toContain(`/ar/newsletter/confirm?id=${id}&t=${token}`);
  expect(await listed(id)).toBe(false);

  // The page asks first, then puts the address on the list with its own
  // unsubscribe token, and the pending request is gone.
  await page.goto(`/en/newsletter/confirm?id=${id}&t=${token}`);
  await page.getByRole('button', { name: 'Confirm Subscription' }).click();
  await expect(page.getByRole('heading', { name: "You're subscribed" })).toBeVisible();
  const saved = await db.doc(`newsletter_subscribers/${id}`).get();
  expect(saved.get('email')).toBe('joining@example.com');
  expect(String(saved.get('unsubToken'))).toMatch(/^[A-Za-z0-9_-]{32}$/);
  expect((await db.doc(`newsletter_pending/${id}`).get()).exists).toBe(false);
  // The same link again does nothing more.
  await page.reload();
  await page.getByRole('button', { name: 'Confirm Subscription' }).click();
  await expect(page.getByText("This link doesn't work any more", { exact: false })).toBeVisible();

  // A link older than 7 days no longer works.
  const old = await pending('late@example.com', 'conf_zyxwvutsrqponmlkjihgfe', 8 * 24 * 60 * 60_000);
  expect((await request.post('/api/newsletter/confirm', { data: { id: old, t: 'conf_zyxwvutsrqponmlkjihgfe' } })).status()).toBe(404);
  expect(await listed(old)).toBe(false);
});

test('photos come in smaller copies on request, and only at the allowed widths', async ({ request }) => {
  // A real 600 x 400 photo, stored the way uploads are.
  const sharp = (await import('sharp')).default;
  const jpeg = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#0f5a9f' } }).jpeg().toBuffer();
  const db = await serverDb();
  await db.doc('media/ResizeTestPhoto00001').set({ data: `data:image/jpeg;base64,${jpeg.toString('base64')}` });
  const path = '/api/media/ResizeTestPhoto00001';

  const full = await request.get(path);
  expect(full.headers()['content-type']).toBe('image/jpeg');
  const small = await request.get(`${path}?w=96`);
  expect(small.status()).toBe(200);
  expect(small.headers()['content-type']).toBe('image/webp');
  expect(small.headers()['cache-control']).toContain('immutable');
  expect((await sharp(await small.body()).metadata()).width).toBe(96);
  // Made-up parameters are refused: each would be a new, uncached address.
  expect((await request.get(`${path}?w=96&x=1`)).status()).toBe(404);
  // Any other width is ignored: the CDN only ever keeps the listed sizes.
  expect((await request.get(`${path}?w=97`)).headers()['content-type']).toBe('image/jpeg');
  // A photo the image library can't read still arrives, full size.
  expect((await request.get(`${PHOTO_PATH}?w=96`)).headers()['content-type']).toBe('image/jpeg');
});

test('the join banner buttons keep a normal height on phones, in Arabic too', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ['en', 'ar']) {
    await page.goto(`/${locale}`);
    for (const href of ['become-a-shaper', 'contact']) {
      const box = await page.locator(`footer a[href$="/${href}"]`).first().boundingBox();
      // A wrapping column once sized these as if stacked: ~100px ovals in Arabic.
      expect(box!.height, `${locale} ${href}`).toBeLessThan(64);
    }
  }
});

test('Hub Activities: the whole picture shows, arrows slide to the next one, and the picture opens it', async ({ page }) => {
  // Other tests may approve more live activities, so this works with any number (2 or more).
  const errors = watchErrors(page);
  for (const locale of ['en', 'ar']) {
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.goto(`/${locale}`);
    const section = page.locator('section', { has: page.getByRole('heading', { name: ACTIVE_ACTIVITIES[0].title, includeHidden: true }) });
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByText(/^1 \/ \d+$/)).toBeVisible();
    const total = Number((await section.getByText(/^1 \/ \d+$/).textContent())!.split('/')[1]);
    expect(total).toBeGreaterThanOrEqual(2);
    const slides = section.locator('[data-slide]');
    await expect(slides).toHaveCount(total);

    // Pictures are fitted inside their frame, never cropped. (An activity
    // another test approves has none, so look at one that has.)
    await expect(slides.filter({ has: page.locator('img') }).first().locator('img').last()).toHaveCSS('object-fit', 'contain');

    // Only the one shown can be reached; the rest wait off to the side,
    // outside the carousel's window.
    const inWindow = (n: number) => slides.nth(n).evaluate(el => {
      const frame = el.parentElement!.parentElement!.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return Math.abs(r.left - frame.left) < 2 && Math.abs(r.right - frame.right) < 2;
    });
    await expect(section.locator('[data-slide][inert]')).toHaveCount(total - 1);
    expect(await inWindow(0)).toBe(true);
    expect(await inWindow(1)).toBe(false);

    await section.getByRole('button', { name: locale === 'en' ? 'Next activity' : 'النشاط التالي' }).click();
    await expect(section.getByText(`2 / ${total}`)).toBeVisible();
    await expect(slides.nth(1)).not.toHaveAttribute('inert');
    // It slides across (about .7 s), then rests in the window.
    await expect.poll(() => inWindow(1)).toBe(true);
    expect(await inWindow(0)).toBe(false);
  }

  // Clicking the picture opens the activity, as its View Details button does.
  await page.goto('/en');
  // Moves to the first one with a picture (the dots below go to each).
  const all = page.locator('[data-slide]');
  await all.first().scrollIntoViewIfNeeded();
  const withPicture = await all.evaluateAll(els => els.findIndex(el => el.querySelector('img')));
  await page.getByRole('button', { name: `Go to activity ${withPicture + 1}` }).click();
  const slide = page.locator('[data-slide]:not([inert])');
  const href = await slide.getByRole('link', { name: 'View Details' }).getAttribute('href');
  await slide.locator(`a[href="${href}"]`).filter({ has: page.locator('img') }).click();
  await page.waitForURL(`**${href}`);
  expect(errors).toEqual([]);
});

test('links stay short: tracking tags come off, links without a language open in the reader’s', async ({ browser }) => {
  const [activity] = ACTIVE_ACTIVITIES;
  const en = await (await browser.newContext({ locale: 'en-US' })).newPage();
  // The link from the Instagram bio: the tags go, the page stays.
  await en.goto(`/en/activities/${activity.slug}?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=PAZnRzaAWIv9FleHRuA2FlbQIxMQBw`);
  await expect(en).toHaveURL(new RegExp(`/en/activities/${activity.slug}$`));
  await expect(en.getByRole('heading', { name: activity.title }).first()).toBeVisible();
  // Tags the site does read are kept.
  await en.goto('/en/news?page=2&utm_source=x');
  await expect(en).toHaveURL(/\/en\/news\?page=2$/);

  // A short link opens in the reader's language.
  await en.goto(`/activities/${activity.slug}`);
  await expect(en).toHaveURL(new RegExp(`/en/activities/${activity.slug}$`));
  const ar = await (await browser.newContext({ locale: 'ar-SA' })).newPage();
  await ar.goto(`/activities/${activity.slug}?fbclid=abc`);
  await expect(ar).toHaveURL(new RegExp(`/ar/activities/${activity.slug}$`));
});

test('share buttons copy the short link, and a shared link previews its own page', async ({ browser }) => {
  const [activity] = ACTIVE_ACTIVITIES;
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  const errors = watchErrors(page);

  // Arrived with tags: the copied link is still the short one.
  await page.goto(`/en/activities/${activity.slug}?utm_source=ig&fbclid=abc`);
  await page.getByRole('button', { name: 'Share Activity' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://jeddahhub.org/activities/${activity.slug}`);

  // Its preview: its own title, line, picture and address.
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', activity.title);
  await expect(page.locator('meta[property="og:description"]')).toHaveAttribute('content', activity.subtitle);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/logo\.png$/);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `https://jeddahhub.org/en/activities/${activity.slug}`);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/en/activities/${activity.slug}$`));

  await page.goto('/en/projects/green-jeddah');
  await page.getByRole('button', { name: 'Share Initiative' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('https://jeddahhub.org/projects/green-jeddah');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/en\/projects\/green-jeddah$/);

  await page.goto(`/en/news/${PUBLISHED_POST.slug}`);
  // The test can click before the page's code has started: press until it answers.
  await expect(async () => {
    await page.getByRole('button', { name: 'Copy link' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`https://jeddahhub.org/news/${PUBLISHED_POST.slug}`);
  }).toPass({ timeout: 20_000 });

  // Pages without their own address no longer claim the homepage's.
  await page.goto('/en/about');
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});
