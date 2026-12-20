/* Finding things: the Activities page, the site's search, the member
 * directory, and a new Shaper's first steps. */
import { expect, test } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { searchEntries, type SearchEntry } from '../../src/lib/searchIndex';
import { listedActivities } from '../../src/lib/listedActivities';
import { ACTIVE_ACTIVITIES, expectNoSidewaysScroll, PEOPLE, signIn, watchErrors } from './helpers';

const testDb = () => getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));

test('hidden activities are never listed; archived ones are past', () => {
  const a = (id: string, extra: object) => ({ id, title: id, type: 'hub_activity', ...extra });
  const { current, past } = listedActivities([
    a('live', { active: true }), a('hidden', { active: false }), a('old', { active: false, archived: true }),
    a('old-but-live', { active: true, archived: true }), { id: 'initiative', title: 'Not an activity', active: true },
  ]);
  expect(current.map(x => x.id)).toEqual(['live']);
  expect(past.map(x => x.id)).toEqual(['old-but-live']); // a hidden one stays hidden when archived too
});

test('search ranks titles first and forgives Arabic spelling', () => {
  const entries: SearchEntry[] = [
    { kind: 'post', title: 'A walk', text: 'planting green trees', href: '/1' },
    { kind: 'initiative', title: 'The Green Jeddah', titleAr: 'مبادرة الأحياء', href: '/2' },
    { kind: 'activity', title: 'Green Saturday', href: '/3' },
  ];
  expect(searchEntries(entries, 'green').map(e => e.href)).toEqual(['/3', '/2', '/1']);
  expect(searchEntries(entries, 'trees green').map(e => e.href)).toEqual(['/1']);
  expect(searchEntries(entries, 'مبادره الاحياء').map(e => e.href)).toEqual(['/2']);
  expect(searchEntries(entries, '  ')).toEqual([]);
});

test('the Activities page lists live activities and opens them, in both languages and on phones', async ({ page }) => {
  const errors = watchErrors(page);
  for (const [locale, title] of [['en', 'Activities & Workshops'], ['ar', 'الأنشطة وورش العمل']]) {
    for (const width of [360, 1366]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/${locale}/activities`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      for (const a of ACTIVE_ACTIVITIES) await expect(page.getByRole('heading', { name: a.title })).toBeVisible();
      await expect(page.getByText('Secret Draft')).toHaveCount(0); // hidden by a curator
      await expect(page.getByRole('heading', { name: 'Interactive Demo' })).toBeVisible(); // visible and archived: a past event
      await expectNoSidewaysScroll(page);
    }
  }
  await page.goto('/en/activities');
  await page.getByRole('link', { name: new RegExp(ACTIVE_ACTIVITIES[1].title) }).click();
  await page.waitForURL(`**/en/activities/${ACTIVE_ACTIVITIES[1].slug}`);
  await page.getByRole('link', { name: 'All Activities' }).click();
  await page.waitForURL('**/en/activities');
  expect(errors).toEqual([]);
});

test('search opens from the bar, the keyboard and the phone menu, and goes to what was picked', async ({ page, request }) => {
  const errors = watchErrors(page);
  // Nothing hidden or private is in what the browser downloads.
  const index = JSON.stringify(await (await request.get('/search-index.json')).json());
  expect(index).toContain('Green Jeddah');
  expect(index).not.toContain('Secret Draft');
  expect(index).not.toMatch(/@|proposedBy|members|userId/);

  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/en');
  const box = page.getByRole('combobox', { name: /Search initiatives/ });
  await expect(async () => { await page.keyboard.press('Control+k'); await expect(box).toBeFocused({ timeout: 2000 }); }).toPass();
  await box.fill('green jed');
  await expect(page.getByRole('option').first()).toContainText('Green Jeddah');
  await box.fill('zzzz');
  await expect(page.getByText('No results for "zzzz".')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toHaveCount(0);

  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await box.fill('corniche');
  await expect(page.getByRole('option').first()).toContainText('Trees along the corniche');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/en/news/trees-along-the-corniche');

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/ar');
  await page.locator('[aria-controls="mobile-nav-drawer"]').click();
  await page.locator('#mobile-nav-drawer').getByRole('button', { name: 'البحث' }).click();
  await page.getByRole('combobox').fill('تواصل');
  await page.getByRole('option', { name: /تواصل معنا/ }).click();
  await page.waitForURL('**/ar/contact');
  // The page scrolls again once the search has closed.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden');
  expect(errors).toEqual([]);
});

test('the bar fits with everything in it at the narrowest desktop width', async ({ page }) => {
  await signIn(page, PEOPLE.curator);
  for (const locale of ['en', 'ar']) {
    await page.setViewportSize({ width: 905, height: 800 });
    await page.goto(`/${locale}/dashboard`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
    // Nothing in the bar sits on top of anything else.
    const overlaps = await page.evaluate(() => {
      const kids = [...document.querySelectorAll('nav')].find(n => n.querySelector('[aria-controls="mobile-nav-drawer"]'))!.children;
      const boxes = [...kids].slice(0, 3).map(k => k.getBoundingClientRect()).sort((a, b) => a.left - b.left);
      return boxes.slice(1).some((b, i) => b.left < boxes[i].right - 1);
    });
    expect(overlaps, locale).toBe(false);
  }
});

test('the directory finds members by name, role and initiative, and shows no email', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.shaper);
  await page.getByRole('navigation', { name: 'Dashboard navigation' }).getByRole('link', { name: 'Member Directory' }).click();
  const search = page.getByRole('searchbox', { name: /Search by name/ });
  const names = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(names.filter({ hasText: PEOPLE.lead.name })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText('@');
  await search.fill('green jeddah');
  await expect(names).toHaveText([PEOPLE.lead.name]);
  await expect(page.getByRole('link', { name: 'Green Jeddah · Lead' })).toHaveAttribute('href', '/en/projects/green-jeddah');
  await search.fill('');
  await page.getByRole('button', { name: /^Curatorship/ }).click();
  await expect(names.filter({ hasText: PEOPLE.curator.name })).toBeVisible();
  await expect(names.filter({ hasText: PEOPLE.lead.name })).toHaveCount(0);
  await page.setViewportSize({ width: 360, height: 740 });
  await expectNoSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('a new Shaper sees their first steps, ticked as they go, and can hide them for good', async ({ page }) => {
  const profile = testDb().doc(`users/${PEOPLE.shaper.uid}`);
  const before = (await profile.get()).data()!;
  try {
    await signIn(page, PEOPLE.shaper);
    const panel = page.getByRole('region', { name: 'Getting Started' });
    await expect(panel).toHaveAttribute('aria-busy', 'false');
    await expect(panel.getByRole('link', { name: /Complete your profile/ })).toHaveAttribute('href', '/en/dashboard/shaper/profile');
    await expect(panel.getByRole('link', { name: /Join an initiative.*done/ })).toBeVisible(); // on Clean Shores
    await expect(panel.getByRole('link', { name: /Complete your profile.*done/ })).toHaveCount(0);

    await profile.update({ photoURL: '/logo.png', bio: 'I plant trees.' });
    await page.reload();
    await expect(panel.getByRole('link', { name: /Complete your profile.*done/ })).toBeVisible();

    if (await panel.isVisible()) {
      await panel.getByRole('button', { name: 'Hide' }).click();
      await expect(panel).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(panel).toHaveCount(0);
    }
  } finally {
    await profile.set(before);
    await testDb().doc(`public_profiles/${PEOPLE.shaper.uid}`).set({ displayName: PEOPLE.shaper.name, role: 'shaper', displayNameAr: before.displayNameAr });
  }
});
