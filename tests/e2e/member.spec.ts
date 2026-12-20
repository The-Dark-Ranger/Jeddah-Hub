/* The dashboards: changing a password, the Charter, news photos, and proposing
 * and approving a Hub Activity, each followed from start to finish. */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { decisionEmail } from '../../src/lib/emails/decision';
import { passwordReset } from '../../src/lib/emails/password';
import { mailsTo } from './fakeGoogle';
import { isEasyToGuess } from '../../src/lib/memberAccounts';
import { TEST_PASS_TOKEN } from '../../src/lib/serverRecaptcha';
import { expectNoSidewaysScroll, isInViewport, PEOPLE, signIn, UPLOAD_FILE, watchErrors } from './helpers';

/** Answers "are you sure?" pop-ups with yes. */
const acceptDialogs = (page: Page) => page.on('dialog', d => d.accept());

test.describe('signing in', () => {
  test('a wrong password is cleared and says nothing about the account; Caps Lock is pointed out', async ({ page }) => {
    await page.route('**/api/verify-recaptcha', route => route.fulfill({ json: { ok: true } }));
    await page.goto('/en/login');
    await page.locator('#login-email').fill(PEOPLE.signer.email);
    await page.locator('#login-password').fill('wrong-password');
    // A real Caps Lock can't be switched on in an automated browser: send the key event it produces.
    await page.locator('#login-password').dispatchEvent('keydown', { key: 'A', modifierCapsLock: true });
    await expect(page.getByText('Caps Lock is on.')).toBeVisible();
    await page.locator('#login-password').dispatchEvent('keyup', { key: 'a', modifierCapsLock: false });
    await expect(page.getByText('Caps Lock is on.')).toHaveCount(0);
    await page.waitForTimeout(1_700);
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByText('Invalid email or password.')).toBeVisible();
    await expect(page.locator('#login-password')).toHaveValue('');
  });

  test('the sign-in page remembers an unticked "Keep me signed in", with no mismatch with the server', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/en/login');
    // As a sign-in with the box unticked leaves it.
    await page.evaluate(() => localStorage.setItem('jh-keep-signed-in', '0'));
    await page.reload();
    const keep = page.getByRole('checkbox', { name: /Keep me signed in/ });
    await expect(keep).not.toBeChecked();
    await keep.check();
    await expect(keep).toBeChecked();
    expect(errors).toEqual([]);
  });

  test('not keeping the session means it ends with the browser; a signed-in visit to sign in goes to the dashboard', async ({ page }) => {
    await page.route('**/api/verify-recaptcha', route => route.fulfill({ json: { ok: true } }));
    await page.goto('/en/login');
    await page.getByRole('checkbox', { name: /Keep me signed in/ }).uncheck();
    await page.locator('#login-email').fill(PEOPLE.signer.email);
    await page.locator('#login-password').fill(PEOPLE.signer.password);
    await page.waitForTimeout(1_700);
    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/dashboard/);
    const kept = await page.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith('firebase:authUser')));
    expect(kept).toBe(true);

    await page.goto('/en/login');
    await page.waitForURL(/\/dashboard/);
  });

  test('each wrong password makes the next try wait a little longer', async ({ page }) => {
    await page.route('**/api/verify-recaptcha', route => route.fulfill({ json: { ok: true } }));
    await page.goto('/en/login');
    const submit = page.locator('form button[type="submit"]');
    for (const seconds of [1, 2]) {
      await page.locator('#login-email').fill(PEOPLE.leaver.email);
      await page.locator('#login-password').fill('wrong-password');
      await page.waitForTimeout(1_700);
      await submit.click();
      await expect(page.getByText('Invalid email or password.')).toBeVisible();
      await expect(submit).toBeDisabled();
      await expect(submit).toHaveText(`Try again in ${seconds}s`);
      await expect(submit).toBeEnabled({ timeout: seconds * 1000 + 2000 });
    }
  });

  test('an unconfirmed email address gets the link, and nothing else until it is opened', async ({ page, request, browser }) => {
    // The emailed link's code, which the Auth emulator keeps.
    const emailedLink = async () => {
      const codes = await (await request.get(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
      return (codes.oobCodes as { email: string; requestType: string; oobLink: string }[])
        .filter(c => c.email === PEOPLE.unconfirmed.email && c.requestType === 'VERIFY_EMAIL').at(-1)?.oobLink;
    };
    // The mail service refuses this address, so the hub's own email can't go
    // out and the page asks Firebase for its email instead.
    const asked = page.waitForResponse(r => r.url().includes('/api/members/confirm-email'));
    await signInOnly(page, PEOPLE.unconfirmed);
    expect((await asked).status()).toBe(503);
    await expect.poll(emailedLink).toBeTruthy();
    const heading = page.getByRole('heading', { name: 'Confirm your email address' });
    const done = page.getByRole('button', { name: /confirmed it, continue/ });
    await expect(heading).toBeVisible();
    await expect(page.getByText(PEOPLE.unconfirmed.email)).toBeVisible();
    // The dashboard sends them back here.
    await page.goto('/en/dashboard');
    await page.waitForURL(/\/login/);
    await expect(heading).toBeVisible();
    await done.click();
    await expect(page.getByText('Not confirmed yet.', { exact: false })).toBeVisible();

    // The link opens this site's sign-in page with the one-time code; signed
    // in here, it goes straight on to the dashboard.
    const link = await emailedLink();
    const confirmUrl = `/en/login?mode=verifyEmail&oobCode=${new URL(link!).searchParams.get('oobCode')}`;
    await page.goto(confirmUrl);
    await page.waitForURL(/\/dashboard/);

    // The code works once: opened again elsewhere, the page says so.
    const elsewhere = await browser.newPage();
    await elsewhere.goto(confirmUrl);
    await expect(elsewhere.getByText('This link has expired or has already been used', { exact: false })).toBeVisible();
    await expect(elsewhere).not.toHaveURL(/oobCode/);
    await elsewhere.close();
  });

  test('the confirmation email route only serves a signed-in, unconfirmed account', async ({ request }) => {
    expect((await request.post('/api/members/confirm-email', { data: { locale: 'en' } })).status()).toBe(401);
    const bogus = await request.post('/api/members/confirm-email', { headers: { Authorization: 'Bearer not-a-token' }, data: {} });
    expect(bogus.status()).toBe(401);
  });

  test('a shared-computer session ends after 30 minutes without activity', async ({ page }) => {
    await page.route('**/api/verify-recaptcha', route => route.fulfill({ json: { ok: true } }));
    await page.goto('/en/login');
    await page.getByRole('checkbox', { name: /Keep me signed in/ }).uncheck();
    await signInOnly(page, PEOPLE.signer, false);
    await page.waitForURL(/\/dashboard/);
    await page.evaluate(() => localStorage.setItem('jh-last-active', String(Date.now() - 31 * 60_000)));
    await page.reload();
    await page.waitForURL(/\/login/);
    await expect(page.getByText('You were signed out after 30 minutes of inactivity.', { exact: false })).toBeVisible();
  });

  test('a member signed out everywhere (new password, removal) loses access at once', async ({ page }) => {
    await signIn(page, PEOPLE.leaver);
    await signOutEverywhere(PEOPLE.leaver.uid);
    await page.reload();
    await page.waitForURL(/\/login/, { timeout: 20_000 });
    await expect(page.getByText('Your session was ended', { exact: false })).toBeVisible();
  });
});

const PROJECT = 'demo-jeddah-hub';

/** Fills in and sends the sign-in form, without waiting for the dashboard. */
async function signInOnly(page: Page, who: { email: string; password: string }, open = true) {
  await page.route('**/api/verify-recaptcha', route => route.fulfill({ json: { ok: true } }));
  if (open) await page.goto('/en/login');
  await page.locator('#login-email').fill(who.email);
  await page.locator('#login-password').fill(who.password);
  await page.waitForTimeout(1_700);
  await page.locator('form button[type="submit"]').click();
}

/** What the server does on a new password or a removal (src/lib/revokeSessions.ts). */
async function signOutEverywhere(uid: string) {
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  const { getApps, initializeApp } = await import('firebase-admin/app');
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: PROJECT });
  await new Promise(r => setTimeout(r, 1100)); // a later second than the sign-in
  await getFirestore(app).doc(`session_revocations/${uid}`).set({ at: Math.floor(Date.now() / 1000) });
  await getAuth(app).revokeRefreshTokens(uid);
}

test.describe('the Overview', () => {
  const waiting = (page: Page) => page.getByRole('heading', { name: 'Waiting for you' });

  test('everyone starts on the Overview; a curator sees what is waiting for them', async ({ page }) => {
    await signIn(page, PEOPLE.curator);
    await expect(page).toHaveURL(/\/en\/dashboard$/);
    await expect(page.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
    await expect(waiting(page)).toBeVisible();
    // Every queue was checked (the curator may read all of them).
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByText("Couldn't check", { exact: false })).toHaveCount(0);
  });

  test('an impact officer checks the initiative queues too, and handles them on the Initiatives page', async ({ page }) => {
    await signIn(page, PEOPLE.impact);
    await expect(waiting(page)).toBeVisible();
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    // The security rules let impact officers read every queue they're shown.
    await expect(page.getByText("Couldn't check", { exact: false })).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Dashboard navigation' }).getByRole('link', { name: 'Initiatives', exact: true }))
      .toHaveAttribute('href', '/en/dashboard/curator/initiatives');
    // The old address of their Projects page still leads there.
    await page.goto('/en/dashboard/impact/projects');
    await page.waitForURL('**/dashboard/curator/initiatives');
  });

  test("a lead sees their teams' requests; a member who leads none gets no list", async ({ browser }) => {
    const lead = await browser.newPage();
    await signIn(lead, PEOPLE.lead);
    await expect(waiting(lead)).toBeVisible();
    await lead.close();

    const member = await browser.newPage();
    await signIn(member, PEOPLE.shaper);
    await expect(member.getByRole('heading', { level: 1 })).toBeVisible();
    // Once the counts have loaded, there is still nothing to list.
    await expect(member.locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(waiting(member)).toHaveCount(0);
    await member.close();
  });
});

test.describe('changing a password', () => {
  test('My Profile has the form, and no extra button above it', async ({ page }) => {
    await signIn(page, PEOPLE.signer);
    await page.goto('/en/dashboard/shaper/profile');
    await expect(page.getByRole('heading', { name: PEOPLE.signer.name })).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change password' })).toHaveCount(0);
  });

  test('a one-time password leads straight to the form, and setting one clears the reminder', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await signIn(page, PEOPLE.newcomer);
    await page.waitForURL(/profile#password/);
    await expect.poll(() => isInViewport(page, '#password')).toBe(true);

    // The reminder's own button works too, after scrolling back up.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const banner = page.getByRole('alert').filter({ hasText: 'one-time password' });
    await banner.getByRole('link', { name: 'Change password' }).click();
    await expect.poll(() => isInViewport(page, '#password')).toBe(true);

    await page.locator('#pw-current').fill(PEOPLE.newcomer.password);
    await page.locator('#pw-new').fill('A-new-password-1');
    await page.locator('#pw-confirm').fill('A-new-password-1');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByText('Password updated.', { exact: false })).toBeVisible();
    await expect(banner).toHaveCount(0);
  });
});

test.describe('profile photo', () => {
  test('only a photo address is shown, and an uploaded photo is saved as its own photo', async ({ page }) => {
    await signIn(page, PEOPLE.signer);
    await page.goto('/en/dashboard/shaper/profile');
    const pasted = page.getByLabel('…or paste an image URL');

    // Anything that isn't a photo address is never loaded as one.
    await pasted.fill('javascript:alert(1)');
    await expect(page.locator('img[src^="javascript:"]')).toHaveCount(0);
    await expect(page.getByText('That image link could not be loaded.')).toBeVisible();
    await pasted.fill('');

    await page.locator('input[type="file"]').setInputFiles(UPLOAD_FILE);
    await expect(page.locator('img[src^="/api/media/"]:visible').first()).toBeVisible();
    // An uploaded photo's own address isn't offered for editing.
    await expect(pasted).toBeDisabled();
    await page.getByRole('button', { name: 'Save Profile' }).click();
    await expect(page.getByText('Profile updated!')).toBeVisible();

    await page.reload();
    await expect(page.locator('img[src^="/api/media/"]:visible').first()).toBeVisible();
  });
});

test.describe('the Community Charter', () => {
  test('a different name must be typed again; the account name and the tick sign it', async ({ page }) => {
    const errors = watchErrors(page);
    await signIn(page, PEOPLE.signer);

    // Read & sign opens the Charter at the top, not at the sign-off.
    await page.getByRole('link', { name: 'Read & sign' }).click();
    await page.waitForURL(/\/dashboard\/shaper\/charter$/);
    await expect(page.locator('#sign')).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    expect(await isInViewport(page, 'h1')).toBe(true);
    expect(await isInViewport(page, '#sign')).toBe(false);

    const name = page.locator('#charter-name');
    const tick = page.getByRole('checkbox', { name: /read the Community Charter/ });
    const submit = page.getByRole('button', { name: 'Submit confirmation' });

    // The name isn't filled in for them, and both are needed.
    await expect(name).toHaveValue('');
    await expect(submit).toBeDisabled();

    await name.fill('Someone Else');
    await expect(submit).toBeDisabled();
    await tick.check();
    await submit.click();
    await expect(page.getByRole('alert').filter({ hasText: "isn't the name on your account" })).toBeVisible();
    await expect(name).toHaveValue('');
    await expect(name).toBeFocused();

    // Capitals and spacing don't matter.
    await name.fill('  sara   SIGNER ');
    await submit.click();
    await expect(page.getByRole('heading', { name: "You've confirmed the Charter" })).toBeVisible();
    await expect(page.getByText(/Signed as Sara Signer/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the Arabic account name is accepted too', async ({ page }) => {
    await signIn(page, PEOPLE.shaper);
    await page.goto('/ar/dashboard/shaper/charter');
    await page.locator('#charter-name').fill('سامي شيبر');
    await page.getByRole('checkbox').check();
    await page.locator('form').getByRole('button').last().click();
    await expect(page.locator('#sign svg').first()).toBeVisible();
    await expect(page.locator('#sign')).toContainText('سامي شيبر');
  });

  test('the Curator and Vice Curator download who signed; nobody else can', async ({ browser }) => {
    for (const who of [PEOPLE.curator, PEOPLE.vice]) {
      const page = await (await browser.newContext()).newPage();
      await signIn(page, who);
      await page.goto('/en/dashboard/shaper/charter');
      await expect(page.getByText(/2 of \d+ Shapers signed/)).toBeVisible();

      const csvDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download sign-offs (CSV)' }).click();
      const csv = readFileSync(await (await csvDownload).path(), 'utf8');
      expect(csv).toContain('"Name","Email","Role","Name signed","Signed at (UTC)","Member ID"');
      expect(csv).toMatch(/"Sara Signer","signer@example.org","shaper","Sara Signer","\d{4}-\d{2}-\d{2}T/);
      // Only those who signed.
      expect(csv).not.toContain('Lena Lead');

      const excelDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download sign-offs (Excel)' }).click();
      const excel = await excelDownload;
      expect(excel.suggestedFilename()).toMatch(/\.xlsx$/);
      expect(readFileSync(await excel.path()).subarray(0, 2).toString()).toBe('PK');
    }

    const others = await (await browser.newContext()).newPage();
    await signIn(others, PEOPLE.impact);
    await others.goto('/en/dashboard/shaper/charter');
    await expect(others.locator('#sign')).toBeVisible();
    await expect(others.getByRole('button', { name: /Download sign-offs/ })).toHaveCount(0);
  });
});

test.describe('news photos', () => {
  test('a member adds photos, a curator publishes, and they appear on the News page', async ({ browser }) => {
    const title = 'Our first clean-up day';
    const member = await (await browser.newContext()).newPage();
    const errors = watchErrors(member);
    await signIn(member, PEOPLE.lead);
    await member.goto('/en/dashboard/shaper/blogs');
    await member.getByRole('button', { name: 'New Post' }).click();
    await member.getByLabel('Title *').fill(title);
    await member.getByLabel('Content *').fill('We cleaned the beach together.');

    // The cover, then two more photos.
    await member.locator('input[type="file"]').first().setInputFiles(UPLOAD_FILE);
    await expect(member.locator('img[src^="/api/media/"]').first()).toBeVisible();
    await member.locator('input[type="file"][multiple]').setInputFiles([UPLOAD_FILE, UPLOAD_FILE]);
    await expect(member.locator('img[src^="/api/media/"]')).toHaveCount(3);

    await member.getByLabel('Status').selectOption('pending_review');
    await member.getByRole('button', { name: 'Submit for Review' }).click();
    await expect(member.getByRole('heading', { name: title })).toBeVisible();
    expect(errors).toEqual([]);

    const curator = await (await browser.newContext()).newPage();
    await signIn(curator, PEOPLE.curator);
    await curator.goto('/en/dashboard/curator/blogs');
    const row = curator.locator('div').filter({ has: curator.getByRole('heading', { name: title }) }).last();
    await row.locator('..').getByRole('button', { name: 'Publish' }).click();

    await expect(async () => {
      await curator.goto('/en/news');
      await expect(curator.getByRole('link', { name: new RegExp(title) }).locator('img[src*="api%2Fmedia"]')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 90_000 });

    await curator.getByRole('link', { name: new RegExp(title) }).click();
    await expect(curator.locator('article figure img[src^="/api/media/"]')).toBeVisible();
    await expect(curator.getByRole('heading', { name: 'Gallery' })).toBeVisible();
  });
});

test.describe('Hub Activities', () => {
  const title = 'Beach clean-up workshop';

  test('a Shaper proposes, a curator declines with a note, and the second try goes live', async ({ browser }) => {
    const shaper = await (await browser.newContext()).newPage();
    const errors = watchErrors(shaper);
    await signIn(shaper, PEOPLE.shaper);
    await shaper.goto('/en/dashboard/shaper/activities');
    await expect(shaper.getByText('Nothing here yet')).toBeVisible();

    // The whole form, as a lead has it.
    await shaper.getByRole('button', { name: 'Propose an activity or workshop' }).first().click();
    const editor = shaper.getByRole('dialog');
    await expect(editor.getByRole('button', { name: 'Send for approval' })).toBeDisabled();
    await editor.getByLabel('Title *').fill(title);
    await editor.getByLabel('Type').selectOption('workshop');
    await editor.getByLabel('Description').fill('Bring gloves.');
    await editor.getByLabel('Date').fill('December 5, 2026');
    await editor.getByLabel('Location').fill('Obhur');
    await editor.locator('input[type="file"]').first().setInputFiles(UPLOAD_FILE);
    await expect(editor.locator('img[src^="/api/media/"]').first()).toBeVisible();

    // A link that can't work is caught here, and one with no https:// is fixed.
    await editor.getByLabel('CTA Button URL').fill('not a link at all');
    await editor.getByRole('button', { name: 'Send for approval' }).click();
    await expect(editor.getByRole('alert')).toContainText("isn't a valid web address");
    await editor.getByLabel('CTA Button URL').fill('example.org/join');
    await editor.getByRole('button', { name: 'Send for approval' }).click();

    await expect(shaper.getByRole('status').filter({ hasText: 'Sent.' })).toBeVisible();
    await expect(shaper.getByText('Awaiting Review')).toBeVisible();
    await expect(shaper.getByText(title)).toBeVisible();

    // An impact officer can read a proposal for the whole hub but not decide it.
    const impact = await (await browser.newContext()).newPage();
    await signIn(impact, PEOPLE.impact);
    await impact.goto('/en/dashboard/curator/activities');
    await expect(impact.getByText(title)).toBeVisible();
    await expect(impact.getByText('Only the Curator or Vice Curator can approve this one.')).toBeVisible();
    await impact.getByRole('button', { name: 'View Details' }).click();
    await expect(impact.getByRole('dialog').getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // The curator sees all of it, and declines with a note.
    const curator = await (await browser.newContext()).newPage();
    acceptDialogs(curator);
    await signIn(curator, PEOPLE.curator);
    await curator.goto('/en/dashboard/curator/activities');
    await curator.getByRole('button', { name: 'Review' }).click();
    const review = curator.getByRole('dialog');
    await expect(review).toContainText('Sami Shaper');
    await expect(review).toContainText('The whole hub');
    await expect(review).toContainText('https://example.org/join');
    await expect(review).toContainText('Bring gloves.');
    await review.getByLabel(/Note to the sender/).fill('Please add a time.');
    await review.getByRole('button', { name: 'Decline' }).click();
    await expect(curator.getByText('Waiting for review')).toHaveCount(0);

    // The Shaper sees why, fixes it and sends it again.
    await shaper.reload();
    await expect(shaper.getByText('Declined')).toBeVisible();
    await expect(shaper.getByText('Please add a time.')).toBeVisible();
    await shaper.getByRole('button', { name: 'Edit and send again' }).click();
    await shaper.getByRole('dialog').getByLabel('Date').fill('December 5, 2026, 9 am');
    await shaper.getByRole('dialog').getByRole('button', { name: 'Send for approval' }).click();
    await expect(shaper.getByText('Awaiting Review')).toBeVisible();

    // A member can't reach the curators' page.
    await shaper.goto('/en/dashboard/curator/activities');
    await expect(shaper.getByText(/restricted/i)).toBeVisible();

    await curator.reload();
    await curator.getByRole('button', { name: 'Review' }).click();
    await curator.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    await expect(curator.getByRole('heading', { name: title })).toBeVisible();

    // It's live for visitors, with the proposal's details.
    await expect(async () => {
      const res = await curator.goto('/en/activities/beach-clean-up-workshop');
      expect(res?.status()).toBe(200);
      await expect(curator.getByRole('heading', { name: title })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 90_000 });
    await expect(curator.getByText('Obhur').first()).toBeVisible();

    // The Shaper can now manage it, still through approval.
    await shaper.goto('/en/dashboard/shaper/activities');
    await expect(shaper.getByRole('heading', { name: 'Your activities' })).toBeVisible();
    await shaper.getByRole('button', { name: 'Hide from site' }).click();
    await expect(shaper.getByText('A change to this activity is awaiting approval.')).toBeVisible();

    await curator.goto('/en/dashboard/curator/activities');
    await curator.getByRole('button', { name: 'Review' }).click();
    const change = curator.getByRole('dialog');
    await expect(change).toContainText('What would change');
    await expect(change).not.toContainText('Bring gloves.');
    await change.getByRole('button', { name: 'Approve' }).click();
    await expect(curator.getByText('Waiting for review')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a lead can tie a proposal to their initiative, and an impact officer can decide that one', async ({ browser }) => {
    const lead = await (await browser.newContext()).newPage();
    await signIn(lead, PEOPLE.lead);
    await lead.goto('/en/dashboard/shaper/activities');
    await lead.getByRole('button', { name: 'Propose an activity or workshop' }).first().click();
    const editor = lead.getByRole('dialog');
    await expect(editor.getByLabel('Who is it for?')).toHaveValue('green-jeddah');
    await editor.getByLabel('Title *').fill('Tree planting day');
    await editor.getByRole('button', { name: 'Send for approval' }).click();
    await expect(lead.getByText('Tree planting day')).toBeVisible();

    const impact = await (await browser.newContext()).newPage();
    await signIn(impact, PEOPLE.impact);
    await impact.goto('/en/dashboard/curator/activities');
    await impact.getByRole('button', { name: 'Review' }).click();
    await expect(impact.getByRole('dialog')).toContainText('Green Jeddah');
    await impact.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
    await expect(impact.getByRole('heading', { name: 'Tree planting day' })).toBeVisible();
  });

  test('the member who created an activity, and its initiative’s leads, read its responses, and only theirs', async ({ page, browser }) => {
    // An activity from Sara's approved proposal, with a registration form and
    // two answers (sent through the public form, which a local run can't
    // reach), and one from someone else's.
    const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));
    const form = { enabled: true, closed: false, collectName: 'required', collectEmail: 'off', questions: [
      { id: 'q1', label: 'What do you hope to learn?', type: 'text', required: true },
      { id: 'q2', label: 'How excited are you?', type: 'rating', required: false },
    ] };
    await db.doc('initiatives/signers-workshop').set({
      type: 'hub_activity', title: 'Budgeting basics', slug: 'budgeting-basics', kind: 'workshop', active: false,
      proposedBy: PEOPLE.signer.uid, customForm: form, createdAt: new Date(),
    });
    await db.doc('initiatives/someone-elses').set({
      type: 'hub_activity', title: 'Someone else’s talk', slug: 'someone-elses-talk', kind: 'workshop', active: false,
      proposedBy: PEOPLE.lead.uid, customForm: form, createdAt: new Date(),
    });
    const answer = (n: string, a: string, r: string) => ({ activityId: 'signers-workshop', formType: 'registration', submitterName: n, answers: { q1: a, q2: r }, read: false, submittedAt: new Date().toISOString() });
    await db.doc('activity_responses/resp1').set(answer('Huda', 'Saving for a home', '5'));
    await db.doc('activity_responses/resp2').set(answer('Omar', 'Investing basics', '4'));
    await db.doc('activity_responses/resp3').set({ ...answer('Not hers', 'x', '1'), activityId: 'someone-elses' });
    // One for Green Jeddah, proposed by a team member: its lead (Lena) reads it too.
    await db.doc('initiatives/green-talk').set({
      type: 'hub_activity', title: 'Green Jeddah talk', slug: 'green-jeddah-talk', kind: 'workshop', active: false,
      proposedBy: PEOPLE.shaper.uid, initiativeId: 'green-jeddah', customForm: form, createdAt: new Date(),
    });
    await db.doc('activity_responses/resp4').set({ ...answer('Reem', 'Planting near home', '3'), activityId: 'green-talk' });

    // Taken away again afterwards, so no other test sees them.
    const cleanup = () => Promise.all(['initiatives/signers-workshop', 'initiatives/someone-elses', 'initiatives/green-talk',
      'activity_responses/resp1', 'activity_responses/resp2', 'activity_responses/resp3', 'activity_responses/resp4'].map(d => db.doc(d).delete()));
    try {
      const errors = watchErrors(page);
      await signIn(page, PEOPLE.signer);
      await page.goto('/en/dashboard/shaper/activities');
      await page.getByRole('button', { name: 'View Responses (2)' }).click();
      const responses = page.getByRole('dialog');
      await expect(responses.getByRole('cell', { name: 'Saving for a home' })).toBeVisible();
      await expect(responses.getByRole('cell', { name: 'Investing basics' })).toBeVisible();
      await expect(responses).toContainText('★ 4.5');
      await expect(responses).not.toContainText('Not hers');
      await responses.getByRole('button', { name: /close/i }).first().click();
      // Opening them marked them read.
      await expect(page.getByRole('button', { name: 'View Responses', exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('button', { name: 'View Responses', exact: true })).toBeVisible();
      // Only Sara's activity has the button; she never sees the other one's.
      await expect(page.getByRole('button', { name: /View Responses/ })).toHaveCount(1);
      expect(errors).toEqual([]);

      // Lena leads Green Jeddah: she reads the talk's responses, though she
      // didn't propose it (and her own activity's, which she did).
      const lead = await (await browser.newContext()).newPage();
      const leadErrors = watchErrors(lead);
      await signIn(lead, PEOPLE.lead);
      await lead.goto('/en/dashboard/shaper/activities');
      await expect(lead.getByRole('button', { name: /View Responses/ })).toHaveCount(2);
      await lead.locator('[class*="card"]', { hasText: 'Green Jeddah talk' }).getByRole('button', { name: 'View Responses (1)' }).click();
      await expect(lead.getByRole('dialog').getByRole('cell', { name: 'Planting near home' })).toBeVisible();
      await expect(lead.getByRole('dialog')).not.toContainText('Saving for a home');
      expect(leadErrors).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  test('an unsent proposal survives a reload', async ({ page }) => {
    await signIn(page, PEOPLE.signer);
    await page.goto('/en/dashboard/shaper/activities');
    await page.getByRole('button', { name: 'Propose an activity or workshop' }).first().click();
    await page.getByRole('dialog').getByLabel('Title *').fill('Half-written idea');
    await page.waitForTimeout(800);
    await page.reload();
    await page.getByRole('button', { name: 'Propose an activity or workshop' }).first().click();
    await expect(page.getByRole('dialog').getByLabel('Title *')).toHaveValue('Half-written idea');
    await expect(page.getByText('Your unsent proposal was restored.')).toBeVisible();
    await page.getByRole('button', { name: 'Start over' }).click();
    await expect(page.getByRole('dialog').getByLabel('Title *')).toHaveValue('');
  });
});

test.describe('Active Projects', () => {
  for (const screen of [{ width: 390, height: 844 }, { width: 900, height: 800 }, { width: 1366, height: 800 }]) {
    test(`projects have room at ${screen.width}px wide, with the team panel open`, async ({ page }) => {
      await page.setViewportSize(screen);
      await signIn(page, PEOPLE.lead);
      await page.goto('/en/dashboard/shaper/my-projects');
      await expect(page.getByText('Clean Shores')).toBeVisible();

      // Opening the team panel doesn't stretch the project's photo.
      const photo = page.locator('[class*="leadCard"] [class*="cardBanner"]');
      const before = (await photo.boundingBox())!;
      await page.getByRole('button', { name: /^Members/ }).click();
      await expect(page.getByRole('button', { name: /Request to Add a Member/ })).toBeVisible();
      const after = (await photo.boundingBox())!;
      expect(Math.round(after.height)).toBe(Math.round(before.height));

      // Each project uses the whole width of the page instead of a narrow column.
      const widths = await page.locator('main h3').evaluateAll(titles => titles.map(h => {
        const card = h.closest('[class*="leadCard"], [class*="card_"], a')!;
        return card.getBoundingClientRect().width / card.parentElement!.getBoundingClientRect().width;
      }));
      expect(widths.length).toBeGreaterThanOrEqual(2);
      for (const share of widths) expect(share).toBeGreaterThan(0.98);
      await expectNoSidewaysScroll(page);
    });
  }
});

test('a lead finds a member to add by typing, in English or Arabic', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, PEOPLE.lead);
  await page.goto('/en/dashboard/shaper/my-projects');
  await page.getByRole('button', { name: /^Members/ }).click();
  await page.getByRole('button', { name: /Request to Add a Member/ }).click();

  const search = page.getByRole('combobox');
  await expect(search).toBeFocused();
  await search.fill('سامي');
  await expect(page.getByRole('option')).toHaveText([/Sami Shaper/]);
  await search.fill('sara');
  await expect(page.getByRole('option')).toHaveText([/Sara Signer/]);
  // People already on the team aren't offered.
  await search.fill('lena');
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(page.getByText('No matches')).toBeVisible();

  // The results are not cut off at the bottom of the page.
  await search.fill('sa');
  const lastResult = page.getByRole('option').last();
  await lastResult.scrollIntoViewIfNeeded();
  const box = (await lastResult.boundingBox())!;
  const atThatPoint = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[role=option]') !== null, [box.x + 20, box.y + box.height / 2]);
  expect(atThatPoint).toBe(true);

  await search.fill('sara');
  await page.getByRole('option', { name: /Sara Signer/ }).click();
  await page.getByRole('button', { name: 'Send Request' }).click();
  await expect(page.getByText('Sara Signer')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // Asked for once: not offered a second time.
  await page.getByRole('button', { name: /Request to Add a Member/ }).click();
  await page.getByRole('combobox').fill('sara');
  await expect(page.getByRole('option')).toHaveCount(0);
});

test('on a phone the menu holds the dashboard pages and one Home link back to the site', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, PEOPLE.curator);
  await page.goto('/en/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  // No strip of tabs under the bar: the pages are in the menu.
  await expect(page.getByRole('navigation', { name: 'Dashboard navigation' })).toBeHidden();
  const drawer = page.locator('#mobile-nav-drawer');
  const menu = page.getByRole('button', { name: 'Toggle menu' });

  await menu.click();
  await expect(drawer.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  await expect(drawer.getByRole('link', { name: 'Role Assignments' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Who We Are' })).toHaveCount(0);
  await expect(drawer.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(0);
  await drawer.getByRole('link', { name: 'My Profile' }).click();
  await page.waitForURL(/\/en\/dashboard\/shaper\/profile/);
  await expect(drawer).toBeHidden();
  await menu.click();
  await expect(drawer.getByRole('link', { name: 'My Profile' })).toHaveAttribute('aria-current', 'page');

  // Home goes back to the site, whose menu shows its usual sections again.
  await drawer.getByRole('link', { name: 'Home', exact: true }).click();
  await page.waitForURL(/\/en$/);
  await menu.click();
  await expect(drawer.getByRole('link', { name: 'Who We Are' })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Overview' })).toHaveCount(0);
  await drawer.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.waitForURL(/\/en\/dashboard$/);

  // Signing out from the dashboard's menu lands on the home page.
  await menu.click();
  await drawer.getByRole('button', { name: 'Sign Out' }).click();
  await page.waitForURL(/\/en$/);

  // On a desktop the sidebar is still there.
  await signIn(page, PEOPLE.curator);
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/en/dashboard');
  await expect(page.getByRole('navigation', { name: 'Dashboard navigation' })).toBeVisible();
});

test.describe('every dashboard page on a phone and a desktop', () => {
  const ROLE_PAGES = {
    curator: ['', '/shaper/profile', '/shaper/my-projects', '/curator/members', '/curator/initiatives', '/curator/roster',
      '/curator/blogs', '/curator/messages', '/curator/activities', '/curator/exports', '/shaper/charter'],
    impact: ['', '/curator/initiatives', '/impact/blogs', '/curator/activities', '/shaper/charter'],
    shaper: ['', '/shaper/profile', '/shaper/my-projects', '/shaper/activities', '/shaper/initiatives', '/shaper/blogs', '/shaper/charter'],
  } as const;

  for (const [role, paths] of Object.entries(ROLE_PAGES)) {
    // 1024: a desktop with the sidebar, where the page beside it is narrowest.
    for (const screen of [{ width: 390, height: 844 }, { width: 1024, height: 768 }, { width: 1366, height: 800 }]) {
      test(`${role}, ${screen.width}px wide`, async ({ page }) => {
        await page.setViewportSize(screen);
        const errors = watchErrors(page);
        await signIn(page, PEOPLE[role as keyof typeof ROLE_PAGES]);
        for (const path of paths) {
          await page.goto(`/en/dashboard${path}`, { waitUntil: 'load' });
          await expect(page.locator('main').first()).toBeVisible();
          // Give the page's data a moment to arrive before measuring it.
          await page.waitForTimeout(1_200);
          await expect(page.getByText(/something went wrong/i)).toHaveCount(0);
          await expectNoSidewaysScroll(page);
        }
        expect(errors).toEqual([]);
      });
    }
  }
});

test('the curators\' Initiatives page lists every initiative, dated or not', async ({ page }) => {
  // The seeded initiatives have no createdAt: sorting in the query used to
  // leave them out, showing "No initiatives found" and the seed button.
  await signIn(page, PEOPLE.curator);
  await page.goto('/en/dashboard/curator/initiatives');
  await expect(page.getByRole('heading', { name: 'Green Jeddah' }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Load Default Initiatives/i })).toHaveCount(0);
});

/** A member's ID token, as their browser would send it. */
async function tokenOf(who: { email: string; password: string }): Promise<string> {
  const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: who.email, password: who.password, returnSecureToken: true }),
  });
  return (await res.json()).idToken;
}
const testDb = () => getFirestore(getApps()[0] ?? initializeApp({ projectId: PROJECT }));

test.describe('a forgotten password', () => {
  test('the emailed link sets a new password, signs in, and ends every other session', async ({ page, request, browser }) => {
    const who = PEOPLE.leaver;
    const NEW = 'A-fresh-password-9';
    const errors = watchErrors(page);
    // Signed in elsewhere, which must end.
    const other = await (await browser.newContext()).newPage();
    await signIn(other, who);
    await page.waitForTimeout(1_100); // a later second than that sign-in

    try {
      // As if the hub's email weren't set up: the page has Firebase send the link.
      await page.route('**/api/members/forgot-password', route => route.fulfill({ status: 503, json: {} }));
      await page.goto('/en/login');
      await page.locator('#login-email').fill(who.email);
      await page.getByRole('button', { name: 'Forgot password?' }).click();
      await expect(page.locator('#forgot-email')).toHaveValue(who.email);
      await page.getByRole('button', { name: 'Send the Link' }).click();
      await expect(page.getByRole('heading', { name: 'Check Your Inbox' })).toBeVisible();

      const { oobCodes } = await (await request.get(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
      const code = (oobCodes as { email: string; requestType: string; oobCode: string }[]).filter(c => c.email === who.email && c.requestType === 'PASSWORD_RESET').at(-1)!.oobCode;
      const link = `/en/login#mode=resetPassword&oobCode=${encodeURIComponent(code)}`;
      await page.goto(link);
      await expect(page.getByRole('heading', { name: 'Choose a New Password' })).toBeVisible();
      await expect(page).not.toHaveURL(/oobCode/);
      // Easily guessed ones are refused before anything is sent.
      await page.locator('#reset-new').fill('Jeddah2026!');
      await page.locator('#reset-again').fill('Jeddah2026!');
      await page.getByRole('button', { name: 'Save and Sign In' }).click();
      await expect(page.getByText('easy to guess', { exact: false })).toBeVisible();
      await page.locator('#reset-new').fill(NEW);
      await page.locator('#reset-again').fill('something-else');
      await page.getByRole('button', { name: 'Save and Sign In' }).click();
      await expect(page.getByText("The two passwords don't match.")).toBeVisible();
      await page.locator('#reset-again').fill(NEW);
      const told = page.waitForResponse('**/api/members/password-changed');
      await page.getByRole('button', { name: 'Save and Sign In' }).click();
      expect((await told).status()).toBe(200);
      await page.waitForURL(/\/dashboard/);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Leo');
      // And the member is told.
      await expect.poll(async () => (await mailsTo(who.email)).map(m => m.subject)).toContain('Your Jeddah Hub password was changed');

      await other.reload();
      await other.waitForURL(/\/login/, { timeout: 20_000 });

      // The link worked once.
      const late = await (await browser.newContext()).newPage();
      await late.goto(link);
      await expect(late.getByText('This link has expired or has already been used', { exact: false })).toBeVisible();
      await late.getByRole('button', { name: 'Send a New Link' }).click();
      await expect(late.locator('#forgot-email')).toBeVisible();
      expect(errors.filter(e => !e.includes('503'))).toEqual([]);
    } finally {
      const { getAuth } = await import('firebase-admin/auth');
      await getAuth(getApps()[0] ?? initializeApp({ projectId: PROJECT })).updateUser(who.uid, { password: who.password });
    }
  });

  /** Asks from a network of its own, so the tests' limits don't mix. */
  const asker = (request: APIRequestContext, ip: string) => (email: string, extra: object = {}) =>
    request.post('/api/members/forgot-password', { headers: { 'x-real-ip': ip }, data: { token: TEST_PASS_TOKEN, elapsedMs: 5000, website: '', email, locale: 'en', ...extra } });
  /** Emails are sent after the reply: gives a wrong one time to show up. */
  const settle = () => new Promise(r => setTimeout(r, 2500));
  const unknownCount = (ip: string) => testDb().doc(`rate_limits/${createHash('sha256').update(`forgot-unknown:${ip}`).digest('hex').slice(0, 40)}`);

  test('only a member is emailed; every other address is refused without a word', async ({ request }) => {
    const { getAuth } = await import('firebase-admin/auth');
    const admin = getAuth(getApps()[0] ?? initializeApp({ projectId: PROJECT }));
    const ask = asker(request, '203.0.113.10');
    const before = (await mailsTo(PEOPLE.shaper.email)).length;
    // Accounts that exist but aren't members', or are switched off.
    const outsider = await admin.createUser({ email: 'outsider@example.org', password: 'outsider-pass-1', emailVerified: true });
    const disabled = await admin.createUser({ email: 'disabled@example.org', password: 'disabled-pass-1', emailVerified: true, disabled: true });
    await testDb().doc(`users/${disabled.uid}`).set({ email: 'disabled@example.org', role: 'shaper' });
    try {
      const replies = [];
      for (const email of ['stranger@example.org', 'outsider@example.org', 'disabled@example.org', PEOPLE.shaper.email]) {
        const res = await ask(email);
        replies.push(`${res.status()} ${await res.text()}`);
      }
      // Word for word the same.
      expect(new Set(replies)).toEqual(new Set(['200 {"ok":true}']));
      await expect.poll(async () => (await mailsTo(PEOPLE.shaper.email)).length).toBe(before + 1);
      await settle();
      for (const email of ['stranger@example.org', 'outsider@example.org', 'disabled@example.org']) expect(await mailsTo(email), email).toEqual([]);
      // The code sits after the #, where no server sees it.
      const mail = (await mailsTo(PEOPLE.shaper.email)).at(-1)!;
      expect(mail.text).toMatch(/\/en\/login#mode=resetPassword&oobCode=\S{20,}/);
      expect(mail.text).not.toContain('?mode=');
    } finally {
      await admin.deleteUser(outsider.uid); await admin.deleteUser(disabled.uid);
      await testDb().doc(`users/${disabled.uid}`).delete();
    }
  });

  test('bots, floods and guessing get nowhere, and the hub hears about guessing', async ({ request }) => {
    // Refused outright: no check passed, not an address, from another site.
    const ask = asker(request, '203.0.113.20');
    expect((await ask(PEOPLE.signer.email, { token: 'made-up' })).status()).toBe(400);
    expect((await ask('a@b.co,c@d.co')).status()).toBe(400);
    expect((await request.post('/api/members/forgot-password', { headers: { Origin: 'https://evil.example' }, data: {} })).status()).toBe(403);
    // A bot that fills the hidden field is told all is well, and nothing is sent.
    const sent = async () => (await mailsTo(PEOPLE.signer.email)).length;
    const start = await sent();
    expect((await ask(PEOPLE.signer.email, { website: 'x' })).status()).toBe(200);
    await settle();
    expect(await sent()).toBe(start);

    // One inbox gets three links an hour, whichever networks ask.
    for (let n = 0; n < 5; n++) expect((await asker(request, `203.0.113.${30 + n}`)(PEOPLE.signer.email)).status()).toBe(200);
    await expect.poll(sent).toBe(start + 3);
    await settle();
    expect(await sent()).toBe(start + 3);

    // Seven wrong addresses already; the eighth reports the network and shuts it out.
    const ip = '203.0.113.50';
    const hub = 'jeddahglobalshapers@gmail.com';
    const alerts = async () => (await mailsTo(hub)).filter(m => m.subject.includes('guessing member emails')).length;
    const alertsBefore = await alerts();
    await unknownCount(ip).set({ start: Date.now(), count: 7, expiresAt: new Date(Date.now() + 86_400_000) });
    const guess = asker(request, ip);
    expect((await guess('guess-8@example.org')).status()).toBe(200);
    await expect.poll(alerts).toBe(alertsBefore + 1);
    // Now even a real member's address gets nothing from there, with the same reply.
    const lead = (await mailsTo(PEOPLE.lead.email)).length;
    const shutOut = await guess(PEOPLE.lead.email);
    expect(await shutOut.text()).toBe('{"ok":true}');
    await settle();
    expect((await mailsTo(PEOPLE.lead.email)).length).toBe(lead);
    // Too fast from one network: told to wait.
    const codes = [];
    for (let n = 0; n < 7; n++) codes.push((await guess(`more-${n}@example.org`)).status());
    expect(codes.at(-1)).toBe(429);

    // Signed out, or signed in without a password change: not for them.
    expect((await request.post('/api/members/password-changed', { data: {} })).status()).toBe(401);
  });

  test('passwords people guess first are recognised, ordinary ones are not', () => {
    for (const pw of ['password', 'Password123', 'P@ssw0rd!', '12345678', 'aaaaaaaa', 'abcabcabc', 'JeddahHub2026', 'qwertyuiop', 'Sara.signer1']) {
      expect(isEasyToGuess(pw, 'sarasigner@example.org') || isEasyToGuess(pw.replace('.', ''), 'sarasigner@example.org'), pw).toBe(true);
    }
    for (const pw of ['A-new-password-1', 'A-fresh-password-9', 'coral lamp seven river', 'x7Kp2mQz9w']) expect(isEasyToGuess(pw, 'sara@example.org'), pw).toBe(false);
  });

  test('the reminder to replace a one-time password outlives the tab', async ({ browser }) => {
    const { getAuth } = await import('firebase-admin/auth');
    const admin = getAuth(getApps()[0] ?? initializeApp({ projectId: PROJECT }));
    const temp = { email: PEOPLE.leaver.email, password: 'Tmp-WXYZ-2345-ABCD' };
    await admin.updateUser(PEOPLE.leaver.uid, { password: temp.password });
    try {
      const context = await browser.newContext();
      const first = await context.newPage();
      await signIn(first, temp);
      await first.waitForURL(/profile#password/);
      await first.close();
      const second = await context.newPage();
      await second.goto('/en/dashboard');
      await second.waitForURL(/profile#password/);
      await expect(second.getByRole('alert').filter({ hasText: 'one-time password' })).toBeVisible();
    } finally {
      await admin.updateUser(PEOPLE.leaver.uid, { password: PEOPLE.leaver.password });
    }
  });
});

test.describe('hearing about a decision', () => {
  test('only someone who may decide can have it emailed, and only once it is decided', async ({ request }) => {
    const db = testDb();
    const base = { initiativeId: 'green-jeddah', userId: PEOPLE.signer.uid, requestedAt: new Date().toISOString() };
    await db.doc('join_requests/waiting').set({ ...base, status: 'pending' });
    await db.doc('join_requests/declined').set({ ...base, status: 'rejected' });
    await db.doc('initiative_requests/declined').set({ title: 'Reading circles', proposedBy: PEOPLE.signer.uid, status: 'declined' });
    const ask = async (who: { email: string; password: string } | null, data: object) => (await request.post('/api/requests/decided', {
      data, headers: who ? { Authorization: `Bearer ${await tokenOf(who)}` } : {},
    })).status();
    try {
      expect(await ask(null, { kind: 'join', id: 'declined' })).toBe(401);
      // The team's lead, and a curator.
      expect(await ask(PEOPLE.lead, { kind: 'join', id: 'declined' })).toBe(200);
      expect(await ask(PEOPLE.curator, { kind: 'initiative', id: 'declined' })).toBe(200);
      // Someone who doesn't lead it; a lead deciding a curator's kind of request.
      expect(await ask(PEOPLE.shaper, { kind: 'join', id: 'declined' })).toBe(409);
      expect(await ask(PEOPLE.lead, { kind: 'initiative', id: 'declined' })).toBe(409);
      // Not decided yet; not on the team; nonsense.
      expect(await ask(PEOPLE.curator, { kind: 'join', id: 'waiting' })).toBe(409);
      expect(await ask(PEOPLE.curator, { kind: 'team', id: 'green-jeddah', userId: PEOPLE.newcomer.uid })).toBe(409);
      expect(await ask(PEOPLE.curator, { kind: 'join', id: '../users/x' })).toBe(400);
    } finally {
      await Promise.all(['join_requests/waiting', 'join_requests/declined', 'initiative_requests/declined'].map(d => db.doc(d).delete()));
    }
  });

  test('a post sent back, with the button or from the editor, reaches its author; so does an old activity proposal', async ({ browser, request }) => {
    const db = testDb();
    const post = (title: string) => ({ title, content: 'Text', excerpt: '', tags: [], status: 'pending_review', authorId: PEOPLE.signer.uid, authorName: PEOPLE.signer.name, authorRole: 'shaper', createdAt: new Date().toISOString(), likedBy: [] });
    await db.doc('blogs/back-button').set(post('Returned by button'));
    await db.doc('blogs/back-editor').set(post('Returned in editor'));
    await db.doc('activity_requests/old').set({ title: 'Old proposal', proposedBy: PEOPLE.signer.uid, status: 'declined' });
    const texts = async () => (await mailsTo(PEOPLE.signer.email)).map(m => m.text).join(' ');
    try {
      const page = await (await browser.newContext()).newPage();
      await signIn(page, PEOPLE.curator);
      await page.goto('/en/dashboard/curator/blogs');
      const row = (title: string) => page.locator('[class*="postItem"]', { hasText: title });
      await row('Returned by button').getByRole('button', { name: 'Return to Author' }).click();
      await expect(row('Returned by button').getByText('Draft', { exact: true })).toBeVisible();
      await row('Returned in editor').getByRole('button', { name: 'Edit' }).click();
      await page.getByLabel('Status').selectOption('draft');
      await page.locator('form button[type="submit"]').click();
      await expect(row('Returned in editor').getByText('Draft', { exact: true })).toBeVisible();
      expect((await request.post('/api/requests/decided', { data: { kind: 'old-activity', id: 'old' }, headers: { Authorization: `Bearer ${await tokenOf(PEOPLE.curator)}` } })).status()).toBe(200);
      for (const title of ['Returned by button', 'Returned in editor', 'Old proposal']) await expect.poll(texts).toContain(title);

      const author = await (await browser.newContext()).newPage();
      await signIn(author, PEOPLE.signer);
      const panel = author.getByRole('region', { name: 'Your Requests' });
      await expect(panel.getByRole('link', { name: /Returned by button[\s\S]*Returned$/ })).toBeVisible();
      await expect(panel.getByRole('link', { name: /Returned in editor[\s\S]*Returned$/ })).toBeVisible();
    } finally {
      await Promise.all(['blogs/back-button', 'blogs/back-editor', 'activity_requests/old'].map(d => db.doc(d).delete()));
    }
  });

  test('the emails carry both languages, the note, and never raw HTML from a title', () => {
    const mail = decisionEmail({ decision: 'activity-declined', email: 'm@example.com', title: '<img src=x> Talk', note: 'Add a <b>date</b>' });
    expect(mail.html).not.toContain('<img src=x>');
    expect(mail.html).toContain('&lt;img src=x&gt; Talk');
    expect(mail.html).toContain('Add a &lt;b&gt;date&lt;/b&gt;');
    expect(mail.html).toContain('بخصوص نشاطك');
    expect(mail.text).toContain('You can edit it and send it again.');
    const reset = passwordReset({ lang: 'ar', email: 'm@example.com', name: '<i>Sara</i>', url: 'https://jeddahhub.org/ar/login?mode=resetPassword&oobCode=abc' });
    expect(reset.html).toContain('dir="rtl"');
    expect(reset.html).not.toContain('<i>Sara</i>');
    expect(reset.text).toContain('oobCode=abc');
  });

  test('the Overview lists what a member asked for and where it stands, in their language', async ({ page }) => {
    const db = testDb();
    const at = new Date().toISOString();
    await db.doc('join_requests/mine').set({ initiativeId: 'green-jeddah', userId: PEOPLE.shaper.uid, status: 'pending', requestedAt: at });
    await db.doc('initiative_requests/mine').set({ title: 'Reading circles', proposedBy: PEOPLE.shaper.uid, status: 'approved', requestedAt: at, reviewedAt: at });
    try {
      const errors = watchErrors(page);
      await signIn(page, PEOPLE.shaper);
      const panel = page.getByRole('region', { name: 'Your Requests' });
      await expect(panel.getByRole('link', { name: /Green Jeddah[\s\S]*Pending Review/ })).toHaveAttribute('href', '/en/dashboard/shaper/initiatives');
      await expect(panel.getByRole('link', { name: /Reading circles[\s\S]*Approved/ })).toBeVisible();

      // The dashboard's footer is the small print and a way to ask for help.
      const footer = page.locator('footer');
      await expect(footer.getByRole('link', { name: 'Help & Contact' })).toBeVisible();
      await expect(footer.getByRole('heading')).toHaveCount(0);
      expect(errors).toEqual([]);

      await page.goto('/ar/dashboard');
      await expect(page.getByRole('region', { name: 'طلباتك' })).toBeVisible();
      await expect(page.getByText('عضو · البيئة')).toBeVisible();
    } finally {
      await Promise.all(['join_requests/mine', 'initiative_requests/mine'].map(d => db.doc(d).delete()));
    }
  });
});
