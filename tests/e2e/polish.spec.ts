/* Hidden and past activities, the Activities link in the bar, activities on
 * the calendar, the search window, the member directory's profiles, the
 * sidebar's member card and initiative pictures shown whole. */
import { expect, test } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { searchEntries, type SearchEntry } from '../../src/lib/searchIndex';
import { ACTIVE_ACTIVITIES, PEOPLE, PHOTO_URI, expectNoSidewaysScroll, signIn, watchErrors } from './helpers';

const testDb = () => getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));

test('a hidden activity has no page and is in no list; a visible archived one is a past event', async ({ page, request }) => {
  await page.goto('/en/activities/secret-draft');
  await expect(page.getByRole('heading', { name: 'Secret Draft' })).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('secret-draft');

  await page.goto('/en/activities');
  const past = page.getByRole('region', { name: 'Past Activities' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'Past Activities' }) }));
  await expect(past.getByRole('heading', { name: 'Interactive Demo' })).toBeVisible();
  await expect(page.getByText('Secret Draft')).toHaveCount(0);
});

test('Activities is in the bar on computers and in the menu on phones', async ({ page }) => {
  const errors = watchErrors(page);
  for (const width of [905, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/en');
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Activities', exact: true }).click();
    await page.waitForURL('**/en/activities');
    await expect(page.getByRole('link', { name: 'Activities', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    await expectNoSidewaysScroll(page);
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/ar');
  await page.locator('[aria-controls="mobile-nav-drawer"]').click();
  await page.locator('#mobile-nav-drawer').getByRole('link', { name: 'الأنشطة' }).click();
  await page.waitForURL('**/ar/activities');
  expect(errors).toEqual([]);
});

test('search forgives a typo, groups and filters results, and remembers what was opened', async ({ page }) => {
  const entries: SearchEntry[] = [
    { kind: 'initiative', title: 'The Green Jeddah', href: '/1' },
    { kind: 'post', title: 'Planting day', href: '/2' },
  ];
  expect(searchEntries(entries, 'grene jeddah').map(e => e.href)).toEqual(['/1']);
  expect(searchEntries(entries, 'plantng').map(e => e.href)).toEqual(['/2']);
  expect(searchEntries(entries, 'zzzz')).toEqual([]);

  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/en');
  const box = page.getByRole('combobox', { name: /Search initiatives/ });
  await expect(async () => { await page.keyboard.press('Control+k'); await expect(box).toBeFocused({ timeout: 2000 }); }).toPass();
  await box.fill('grene jedah');
  await expect(page.getByRole('option').first()).toContainText('Green Jeddah');
  await box.fill('green');
  const list = page.getByRole('listbox');
  await expect(list.getByRole('group', { name: 'Initiatives' })).toBeVisible();
  await expect(list.getByRole('group', { name: 'Activities' })).toBeVisible();
  await page.getByRole('button', { name: /^Activities \d/ }).click();
  await expect(list.getByRole('group', { name: 'Initiatives' })).toHaveCount(0);
  await expect(list.getByRole('option', { name: /Green Saturday/ })).toBeVisible();
  await expect(list.locator('mark').first()).toHaveText(/green/i);
  await list.getByRole('option', { name: /Green Saturday/ }).click();
  await page.waitForURL(`**/en/activities/${ACTIVE_ACTIVITIES[1].slug}`);

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(list.getByRole('group', { name: 'Recently opened' }).getByRole('option', { name: /Green Saturday/ })).toBeVisible();
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('the calendar shows dated activities as public events, with what is up next', async ({ page }) => {
  const errors = watchErrors(page);
  const doc = testDb().doc(`initiatives/${ACTIVE_ACTIVITIES[0].slug}`);
  const day = new Date(Date.now() + 3 * 86_400_000 + 3 * 3_600_000).toISOString().slice(0, 10);
  await doc.update({ startsAt: `${day}T18:00` });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, PEOPLE.shaper);
    await page.goto('/en/dashboard/shaper/calendar?view=month');
    const upNext = page.getByRole('complementary', { name: 'Up next' });
    await expect(upNext.getByRole('button', { name: new RegExp(ACTIVE_ACTIVITIES[0].title) })).toBeVisible();
    await expect(upNext).not.toContainText('Secret Draft');
    await upNext.getByRole('button', { name: new RegExp(ACTIVE_ACTIVITIES[0].title) }).click();
    const details = page.getByRole('dialog');
    await expect(details).toContainText('Public');
    await expect(details.getByRole('link', { name: 'View public page' })).toHaveAttribute('href', `/en/activities/${ACTIVE_ACTIVITIES[0].slug}`);
    await expect(details.getByRole('button', { name: 'Edit' })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await doc.update({ startsAt: '' });
  }
});

test('the directory opens a member’s profile, and the sidebar card shows the whole name', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1366, height: 640 });
  await signIn(page, PEOPLE.curator);
  await page.goto('/en/dashboard/shaper/directory');
  await expect(page.getByRole('heading', { level: 1, name: 'Member Directory' })).toBeVisible();
  await expect(page.getByRole('main').getByText('Members', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: `View profile: ${PEOPLE.lead.name}` }).click();
  const profile = page.getByRole('dialog', { name: PEOPLE.lead.name });
  await expect(profile.getByRole('link', { name: 'Green Jeddah · Lead' })).toBeVisible();
  await expect(profile).not.toContainText('@');
  await page.keyboard.press('Escape');
  await expect(profile).toHaveCount(0);
  await page.getByLabel('Sort by').selectOption('name');

  // A long menu on a short screen used to squeeze the card until the photo and name were cut.
  const card = await page.locator('aside').first().locator('[class*="userCard"]').boundingBox();
  expect(card!.height).toBeGreaterThanOrEqual(64);
  for (const width of [360, 1366]) {
    await page.setViewportSize({ width, height: 740 });
    await expectNoSidewaysScroll(page);
  }
  expect(errors).toEqual([]);
});

test('initiative pictures are shown whole, never cropped', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/en/projects');
  const fits = await page.locator('main img:not([aria-hidden="true"])').evaluateAll(imgs =>
    imgs.filter(i => i.closest('a[href*="/projects/"]')).map(i => getComputedStyle(i).objectFit));
  expect(fits.length).toBeGreaterThan(0);
  expect(new Set(fits)).toEqual(new Set(['contain']));
});

test('on a phone, initiatives read at full size and no text is tiny', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const path of ['/en/projects', '/ar/projects', '/en/projects/green-jeddah']) {
    await page.goto(path);
    await expectNoSidewaysScroll(page);
    const smallest = await page.evaluate(() => {
      let min = 99;
      for (const el of Array.from(document.querySelectorAll('main *'))) {
        const own = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent!.trim().length > 1);
        if (own && (el as HTMLElement).offsetParent) min = Math.min(min, parseFloat(getComputedStyle(el).fontSize));
      }
      return { min, root: parseFloat(getComputedStyle(document.documentElement).fontSize) };
    });
    expect(smallest.root, path).toBe(16);
    expect(smallest.min, path).toBeGreaterThanOrEqual(12.8);
  }
  await page.goto('/en/projects');
  const desc = page.locator('[class*="cardDesc"]').first();
  expect(parseFloat(await desc.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
});

test('the directory shows photos stored inline on a profile, and no stray photo in its banner', async ({ page }) => {
  const ref = testDb().doc(`public_profiles/${PEOPLE.vice.uid}`);
  await ref.set({ photoURL: PHOTO_URI }, { merge: true });
  try {
    await signIn(page, PEOPLE.shaper);
    await page.goto('/en/dashboard/shaper/directory');
    const card = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: PEOPLE.vice.name }) });
    await expect(card.locator('img[src^="data:image/jpeg"]')).toHaveCount(1);
    await expect(page.locator('header img')).toHaveCount(0);
  } finally {
    await ref.update({ photoURL: '' });
  }
});
