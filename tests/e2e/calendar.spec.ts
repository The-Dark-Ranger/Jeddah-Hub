/* The Calendar from start to finish with its Google link: events saved by
 * members, a curator linking the hub's Google Calendar, the invites Google
 * would email (to a stand-in for Google, tests/e2e/fakeGoogle.ts), members'
 * replies coming back, edits, a skipped week, deleting, and the hub removing
 * the site's access. Each step follows on from the one before. */
import { expect, test, type Page } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { googleAdd, googleControl, googleRemove, googleReply, googleState, type FakeEvent } from './fakeGoogle';
import { expectNoSidewaysScroll, PEOPLE, signIn, watchErrors } from './helpers';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
const db = getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));

const CALENDAR = '/en/dashboard/shaper/calendar';
const HUB = 'jeddahglobalshapers@gmail.com';
const BRIEFING = 'Beach clean-up briefing';
const PLANTING = 'Weekly tree planting';
/** Today in Jeddah, as the calendar dates events. */
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

test.describe.configure({ mode: 'serial' });

async function openCalendar(page: Page) {
  await page.goto(CALENDAR);
  await expect(page.getByRole('heading', { name: 'Calendar', level: 1 })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Loading events…' })).toHaveCount(0);
}

/** A date `n` days from today in Jeddah. */
const inDays = (n: number) => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** "December 2026": the month heading the calendar shows for a date. */
const monthTitle = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const ALL_MEMBERS = Object.values(PEOPLE).map(p => p.email).sort();

/** The calendar checks everything with Google at most every 10 minutes; a test can't wait that long. */
async function checkWithGoogleNow(page: Page) {
  await db.doc('server_secrets/google_calendar_sweep').delete();
  const synced = page.waitForResponse(r => r.url().endsWith('/api/calendar/sync') && r.request().method() === 'POST');
  await openCalendar(page);
  expect((await synced).status()).toBe(200);
}

async function eventDoc(title: string) {
  const snap = await db.collection('calendar_events').where('title', '==', title).get();
  return snap.docs[0];
}

const dialog = (page: Page) => page.getByRole('dialog');

/** Picks a member in the event form, by name, in the given role. */
async function pick(page: Page, name: string, role: 'Organising' | 'Attending') {
  await dialog(page).getByRole('searchbox', { name: 'Search members' }).fill(name.split(' ')[0]);
  await dialog(page).getByRole('group', { name }).getByRole('button', { name: role }).click();
  await dialog(page).getByRole('searchbox', { name: 'Search members' }).fill('');
}

async function openEvent(page: Page, title: string) {
  await page.getByRole('button', { name: new RegExp(title) }).first().click();
  await expect(dialog(page).getByRole('heading', { name: title })).toBeVisible();
}

test('before Google is linked, a member’s event saves and says no invites go out; only curators can link', async ({ page, request }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.shaper);
  await openCalendar(page);
  // Members aren't offered the link; the server refuses them too.
  await expect(page.getByRole('button', { name: 'Link Google Calendar' })).toHaveCount(0);
  expect((await request.post('/api/calendar/google/link', { data: {} })).status()).toBe(401);
  expect((await request.post('/api/calendar/sync', { data: {} })).status()).toBe(401);

  await page.getByRole('button', { name: 'Add event' }).first().click();
  await dialog(page).locator('#cal-title').fill(BRIEFING);
  await dialog(page).getByRole('button', { name: /^Hub/ }).click();
  await dialog(page).locator('#cal-from').fill('18:00');
  await dialog(page).locator('#cal-to').fill('19:30');
  await dialog(page).locator('#cal-location').fill('Corniche, gate 3');
  await pick(page, PEOPLE.lead.name, 'Organising');
  await pick(page, PEOPLE.impact.name, 'Attending');
  await expect(dialog(page).getByText('No invites are sent yet. People are only listed on the event for now.')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

  await expect.poll(async () => (await eventDoc(BRIEFING))?.get('people')?.length).toBe(2);
  const saved = await eventDoc(BRIEFING);
  expect(saved.get('createdBy')).toBe(PEOPLE.shaper.uid);
  expect(saved.get('google')).toBeUndefined();
  expect((await googleState()).events).toHaveLength(0);
  await expectNoSidewaysScroll(page);
  expect(errors).toEqual([]);
});

test('a curator links the hub’s Google Calendar: other accounts are refused, then the waiting invites go out', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.curator);
  await openCalendar(page);
  await expect(page.getByText('Invites are off until Google Calendar is linked.')).toBeVisible();

  // Signed in to Google as someone else: refused, nothing saved.
  await googleControl({ account: 'someone.else@gmail.com' });
  await page.getByRole('button', { name: 'Link Google Calendar' }).click();
  await expect(page.getByText('That was another Google account.', { exact: false })).toBeVisible();
  await expect(page).not.toHaveURL(/google=/);
  // The hub account, but without ticking the calendar box.
  await googleControl({ account: HUB, noCalendar: true });
  await page.getByRole('button', { name: 'Link Google Calendar' }).click();
  await expect(page.getByText('Calendar access wasn’t allowed.', { exact: false }).or(page.getByText("Calendar access wasn't allowed.", { exact: false }))).toBeVisible();
  expect((await db.doc('server_secrets/google_calendar').get()).exists).toBe(false);

  await googleControl({ noCalendar: false });
  await page.getByRole('button', { name: 'Link Google Calendar' }).click();
  await expect(page.getByText('Linked. Invites now go out from the hub’s Google Calendar.').or(page.getByText("Linked. Invites now go out from the hub's Google Calendar."))).toBeVisible();
  await expect(page.getByRole('button', { name: 'Link Google Calendar' })).toHaveCount(0);

  // The event saved before linking went out straight away, with its guests.
  const { events, calls } = await googleState();
  expect(events).toHaveLength(1);
  const [briefing] = events;
  expect(briefing.summary).toBe(BRIEFING);
  expect(briefing.start).toEqual({ dateTime: `${today}T18:00:00`, timeZone: 'Asia/Riyadh' });
  expect(briefing.end).toEqual({ dateTime: `${today}T19:30:00`, timeZone: 'Asia/Riyadh' });
  expect(briefing.attendees.map(a => a.email).sort()).toEqual([PEOPLE.impact.email, PEOPLE.lead.email]);
  expect(calls).toEqual([{ method: 'POST', id: '', sendUpdates: 'all' }]);
  expect((await eventDoc(BRIEFING)).get('google.hash')).toBeTruthy();
  // The key itself is never readable from a browser, even a curator's.
  const settings = await db.doc('calendar_settings/google').get();
  expect(settings.get('connected')).toBe(true);
  expect(JSON.stringify(settings.data())).not.toContain('refresh');

  await openEvent(page, BRIEFING);
  await expect(dialog(page).getByText('0 going · 0 maybe · 0 not going · 2 no reply')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a lead’s weekly event invites at once; replies come back; edits and a skipped week update the invites', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.lead);
  await openCalendar(page);
  await page.getByRole('button', { name: 'Add event' }).first().click();
  await dialog(page).locator('#cal-title').fill(PLANTING);
  await dialog(page).getByRole('button', { name: /^Initiative/ }).click();
  await dialog(page).locator('#cal-initiative').selectOption('green-jeddah');
  await dialog(page).getByRole('checkbox', { name: 'Repeats every week' }).check();
  await dialog(page).locator('#cal-from').fill('07:00');
  await pick(page, PEOPLE.shaper.name, 'Attending');
  await pick(page, PEOPLE.curator.name, 'Organising');
  await expect(dialog(page).getByText('Saving will email a calendar invite to 2 people.')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  // Opened straight away: the details follow along as the invites go out.
  await openEvent(page, PLANTING);
  await expect(dialog(page).getByText('0 going · 0 maybe · 0 not going · 2 no reply')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  // Sent as soon as it was saved, not at the next check.
  await expect.poll(async () => (await googleState()).events.find(e => e.summary === PLANTING)?.attendees.length).toBe(2);
  let planting = (await googleState()).events.find(e => e.summary === PLANTING)!;
  expect(planting.recurrence).toEqual(['RRULE:FREQ=WEEKLY']);
  // No end time: an hour and a half, as everywhere else on the calendar.
  expect(planting.start.dateTime).toBe(`${today}T07:00:00`);
  expect(planting.end.dateTime).toBe(`${today}T08:30:00`);
  expect(planting.attendees.map(a => a.email).sort()).toEqual([PEOPLE.curator.email, PEOPLE.shaper.email]);

  // Members answer in their own calendar apps; the next check reads it.
  await googleReply(PEOPLE.shaper.email, 'accepted');
  await googleReply(PEOPLE.curator.email, 'declined');
  await googleReply(PEOPLE.lead.email, 'tentative'); // the briefing
  await checkWithGoogleNow(page);
  await openEvent(page, PLANTING);
  await expect(dialog(page).getByText('1 going · 0 maybe · 1 not going · 0 no reply')).toBeVisible();
  await expect(dialog(page).getByRole('listitem').filter({ hasText: PEOPLE.shaper.name })).toContainText('Going');
  await expect(dialog(page).getByRole('listitem').filter({ hasText: PEOPLE.curator.name })).toContainText('Not going');

  // An edit updates the invite (Google emails the change) and keeps the replies.
  await dialog(page).getByRole('button', { name: 'Edit' }).click();
  await dialog(page).locator('#cal-location').fill('Al-Hamra park');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(async () => (await googleState()).events.find(e => e.summary === PLANTING) as unknown as { location?: string } | undefined)
    .toMatchObject({ location: 'Al-Hamra park' });
  const id = (await googleState()).events.find(e => e.summary === PLANTING)!.id;
  expect((await googleState()).calls.filter(c => c.id === id)).toEqual([{ method: 'PUT', id, sendUpdates: 'all' }]);
  planting = (await googleState()).events.find(e => e.summary === PLANTING)!;
  expect(planting.attendees.find(a => a.email === PEOPLE.shaper.email)?.responseStatus).toBe('accepted');

  // Skipping this week: the series stays, without today.
  await openEvent(page, PLANTING);
  await dialog(page).getByRole('button', { name: 'Skip this week only' }).click();
  await dialog(page).getByRole('button', { name: /Tap again to skip/ }).click();
  await expect.poll(async () => (await googleState()).events.find(e => e.summary === PLANTING)?.recurrence)
    .toEqual(['RRULE:FREQ=WEEKLY', `EXDATE;TZID=Asia/Riyadh:${today.replaceAll('-', '')}T070000`]);
  expect(errors).toEqual([]);
});

test('deleting an event cancels its invites first, then removes it', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.curator);
  await openCalendar(page);
  const id = (await googleState()).events.find(e => e.summary === BRIEFING)!.id;
  await openEvent(page, BRIEFING);
  await dialog(page).getByRole('button', { name: 'Edit' }).click();
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await dialog(page).getByRole('button', { name: 'Tap again to delete' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: new RegExp(BRIEFING) })).toHaveCount(0);

  await expect.poll(async () => (await googleState()).events.some(e => e.summary === BRIEFING)).toBe(false);
  expect((await googleState()).calls.filter(c => c.id === id).at(-1)).toEqual({ method: 'DELETE', id, sendUpdates: 'all' });
  await expect.poll(async () => !!(await eventDoc(BRIEFING))).toBe(false);
  expect(errors).toEqual([]);
});

test('when the hub removes the site’s access, curators are asked to link again, and events wait until they do', async ({ page }) => {
  const errors = watchErrors(page);
  await googleControl({ revoked: true });
  await signIn(page, PEOPLE.curator);
  await checkWithGoogleNow(page);
  await expect(page.getByText('Invites stopped: the hub’s Google Calendar needs linking again.').or(page.getByText("Invites stopped: the hub's Google Calendar needs linking again."))).toBeVisible();
  expect((await db.doc('server_secrets/google_calendar').get()).exists).toBe(false);

  // Saved while unlinked: listed, not sent.
  await page.getByRole('button', { name: 'Add event' }).first().click();
  await dialog(page).locator('#cal-title').fill('Hub retreat planning');
  await dialog(page).getByRole('button', { name: /^Hub/ }).click();
  await dialog(page).getByRole('checkbox', { name: 'All day' }).check();
  await pick(page, PEOPLE.vice.name, 'Attending');
  await dialog(page).getByRole('button', { name: 'Add event' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(async () => !!(await eventDoc('Hub retreat planning'))).toBe(true);
  expect((await googleState()).events.some(e => e.summary === 'Hub retreat planning')).toBe(false);

  // Linked again: it goes out at once, as an all-day event.
  await googleControl({ revoked: false });
  await page.getByRole('button', { name: 'Link Google Calendar' }).click();
  await expect(page.getByText('Linked.', { exact: false })).toBeVisible();
  const retreat = (await googleState()).events.find(e => e.summary === 'Hub retreat planning');
  expect(retreat?.start).toEqual({ date: today });
  expect(retreat?.attendees.map(a => a.email)).toEqual([PEOPLE.vice.email]);
  expect(errors).toEqual([]);
});

test('saving moves the calendar to the event’s date, and a changed date moves it and its invite again', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.curator);
  await openCalendar(page);
  const later = inDays(40);
  await page.getByRole('button', { name: 'Add event' }).first().click();
  await dialog(page).locator('#cal-title').fill('Retreat weekend');
  await dialog(page).getByRole('button', { name: /^Hub/ }).click();
  await dialog(page).locator('#cal-start').fill(later);
  await dialog(page).getByRole('checkbox', { name: 'All day' }).check();
  await pick(page, PEOPLE.lead.name, 'Attending');
  await dialog(page).getByRole('button', { name: 'Add event' }).click();
  // The calendar is now on that month, with the event in view.
  await expect(page.getByRole('button', { name: new RegExp(monthTitle(later)) })).toBeVisible();
  await expect(page.getByRole('button', { name: /Retreat weekend/ }).first()).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`date=${later}`));

  // Moved earlier: the calendar follows, and the invite gets the new date.
  const sooner = inDays(3);
  await page.getByRole('button', { name: /Retreat weekend/ }).first().click();
  await dialog(page).getByRole('button', { name: 'Edit' }).click();
  await dialog(page).locator('#cal-start').fill(sooner);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: new RegExp(monthTitle(sooner)) })).toBeVisible();
  await expect(page.getByRole('button', { name: /Retreat weekend/ }).first()).toBeVisible();
  await expect.poll(async () => (await googleState()).events.find(e => e.summary === 'Retreat weekend')?.start).toEqual({ date: sooner });
  expect(errors).toEqual([]);
});

test('“Invite everyone” sends the invite to every current member, and their replies come back', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.curator);
  await openCalendar(page);
  await page.getByRole('button', { name: 'Add event' }).first().click();
  await dialog(page).locator('#cal-title').fill('Hub assembly');
  await dialog(page).getByRole('button', { name: /^Hub/ }).click();
  await dialog(page).locator('#cal-start').fill(inDays(5));
  await dialog(page).locator('#cal-from').fill('19:00');
  await dialog(page).getByRole('checkbox', { name: 'Invite everyone in the hub' }).check();
  await expect(dialog(page).getByText(`All ${ALL_MEMBERS.length} members get a calendar invite`)).toBeVisible();
  await expect(dialog(page).getByText(`Saving will email a calendar invite to ${ALL_MEMBERS.length - 1} people.`)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Add event' }).click();
  await expect.poll(async () => (await googleState()).events.find(e => e.summary === 'Hub assembly')?.attendees.map(a => a.email).sort())
    .toEqual(ALL_MEMBERS);

  await googleReply(PEOPLE.signer.email, 'accepted');
  await googleReply(PEOPLE.newcomer.email, 'declined');
  await checkWithGoogleNow(page);
  await page.getByRole('button', { name: /Hub assembly/ }).first().click();
  await expect(dialog(page).getByText(`Everyone in the hub is invited (${ALL_MEMBERS.length})`)).toBeVisible();
  await expect(dialog(page).getByText(`1 going · 0 maybe · 1 not going · ${ALL_MEMBERS.length - 2} no reply`)).toBeVisible();
  await expect(dialog(page).getByRole('listitem').filter({ hasText: PEOPLE.signer.name })).toContainText('Going');
  expect(errors).toEqual([]);
});

test('members see what’s new since their last visit, on the calendar and the navbar, until they’ve looked', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.shaper);
  // The badge counts what was added since this member last looked (on another browser, in an earlier test).
  const badge = page.getByRole('button', { name: /This week's events: .* · \d+ new/ });
  await expect(badge).toBeVisible();
  await badge.click();
  await expect(dialog(page).getByText('New since your last visit')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: /Hub assembly/ }).first()).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: /This week's events: .* new/ })).toHaveCount(0);

  // The calendar marks them for this visit too, and opens one from the list.
  // (First let the browser's own "looked now" land, so it can't arrive after this.)
  await expect.poll(async () => {
    const at = (await db.doc(`calendar_seen/${PEOPLE.shaper.uid}`).get()).get('at');
    return at ? Date.now() - at.toMillis() : Infinity;
  }).toBeLessThan(60_000);
  await db.doc(`calendar_seen/${PEOPLE.shaper.uid}`).set({ at: new Date(Date.now() - 3_600_000) });
  await openCalendar(page);
  await expect(page.getByText(/new events? since your last visit/)).toBeVisible();
  await page.locator('[role="status"] button', { hasText: 'Hub assembly' }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Hub assembly' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  // Looked at: gone next time.
  await openCalendar(page);
  await expect(page.getByText(/new events? since your last visit/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the link in an invite opens that event; keys and the List view get around', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page, PEOPLE.lead);
  const assembly = (await googleState()).events.find(e => e.summary === 'Hub assembly') as unknown as { description: string };
  const link = new URL(assembly.description.match(/https?:\/\/\S+/)![0]);
  await page.goto(`${link.pathname}${link.search}`);
  await expect(dialog(page).getByRole('heading', { name: 'Hub assembly' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  await openCalendar(page);
  const thisMonth = monthTitle(today);
  await expect(page.getByRole('button', { name: new RegExp(thisMonth) })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  const [y, m] = today.split('-').map(Number);
  await expect(page.getByRole('button', { name: new RegExp(monthTitle(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10))) })).toBeVisible();
  await page.keyboard.press('t');
  await expect(page.getByRole('button', { name: new RegExp(thisMonth) })).toBeVisible();
  await page.keyboard.press('l');
  await expect(page.getByRole('button', { name: 'List', pressed: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Hub assembly/ }).first()).toBeVisible();
  // Remembered next time.
  await openCalendar(page);
  await expect(page.getByRole('button', { name: 'List', pressed: true })).toBeVisible();
  await page.getByRole('button', { name: 'Month', exact: true }).click();
  expect(errors).toEqual([]);
});

test('events already on the hub’s Google Calendar show on the site, read-only, follow Google, and lead the dashboard', async ({ page }) => {
  const errors = watchErrors(page);
  const at = (day: string, hm: string) => `${day}T${hm}:00+03:00`;
  const hub = { email: HUB, self: true };
  const familyDay: FakeEvent = {
    id: 'gfamilyday', summary: 'Shapers family day', location: 'Corniche park',
    description: 'Bring <b>snacks</b><br>and water &amp; hats',
    start: { dateTime: at(inDays(2), '16:00') }, end: { dateTime: at(inDays(2), '19:00') },
    organizer: hub, created: new Date().toISOString(),
    attendees: [{ ...hub, responseStatus: 'accepted' }, { email: PEOPLE.shaper.email, responseStatus: 'accepted' }, { email: 'friend@outside.org', responseStatus: 'needsAction' }],
  };
  await googleAdd(familyDay);
  await googleAdd({ id: 'gpartner', summary: 'Partner roundtable', start: { date: inDays(3) }, end: { date: inDays(5) },
    organizer: { email: 'host@partner.org', displayName: 'Partner Org' }, attendees: [{ ...hub, responseStatus: 'accepted' }] });
  // Left out: private, cancelled, declined by the hub, and Google's special kinds.
  const left = { start: { dateTime: at(inDays(2), '09:00') }, end: { dateTime: at(inDays(2), '10:00') }, organizer: hub, attendees: [] };
  await googleAdd({ ...left, id: 'gprivate', summary: 'Private dentist', visibility: 'private' });
  await googleAdd({ ...left, id: 'gcancelled', summary: 'Cancelled thing', status: 'cancelled' });
  await googleAdd({ ...left, id: 'gdeclined', summary: 'Declined thing', organizer: { email: 'x@y.org' }, attendees: [{ ...hub, responseStatus: 'declined' }] });
  await googleAdd({ ...left, id: 'gooo', summary: 'Out of office', eventType: 'outOfOffice' });
  const googleBefore = (await googleState()).calls.length;

  await signIn(page, PEOPLE.curator);
  await checkWithGoogleNow(page);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: /Shapers family day/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Partner roundtable/ }).first()).toBeVisible();
  for (const out of ['Private dentist', 'Cancelled thing', 'Declined thing', 'Out of office']) {
    await expect(page.getByText(out)).toHaveCount(0);
  }

  // Read-only, from Google: its notes as plain text, the member's reply, no Edit.
  await openEvent(page, 'Shapers family day');
  await expect(dialog(page)).toContainText("From the hub's Google Calendar");
  await expect(dialog(page)).toContainText('Bring snacks');
  await expect(dialog(page)).toContainText('and water & hats');
  await expect(dialog(page)).toContainText('Sami Shaper');
  await expect(dialog(page)).toContainText('1 going');
  await expect(dialog(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await openEvent(page, 'Partner roundtable');
  await expect(dialog(page)).toContainText("From Partner Org's calendar invite");
  // Nothing was sent back to Google.
  expect((await googleState()).calls.length).toBe(googleBefore);

  // A curator hides one: gone, and it stays gone after the next check, while Google keeps it.
  await dialog(page).getByRole('button', { name: 'Hide' }).click();
  await expect(page.getByText('Hidden from the calendar')).toBeVisible();
  await expect(page.getByRole('button', { name: /Partner roundtable/ })).toHaveCount(0);
  await checkWithGoogleNow(page);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: /Shapers family day/ }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Partner roundtable/ })).toHaveCount(0);
  expect((await googleState()).events.some(e => e.id === 'gpartner')).toBe(true);

  // Changed in Google: the site follows.
  await googleAdd({ ...familyDay, summary: 'Shapers family day at the beach' });
  await checkWithGoogleNow(page);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: /Shapers family day at the beach/ }).first()).toBeVisible();

  // Every member's dashboard shows what's next, soonest first, and opens it on the calendar.
  await page.goto('/en/dashboard');
  const next = page.locator('section', { has: page.getByRole('heading', { name: "What's next" }) });
  const first = next.getByRole('listitem').first().getByRole('link');
  await expect(first).toBeVisible();
  const title = (await first.locator('[class*="liveTitle"]').textContent())!.replace(/(Now|New)$/, '').trim();
  await first.click();
  await expect(dialog(page).getByRole('heading', { name: title })).toBeVisible();

  // Deleted in Google: gone from the site.
  await googleRemove('gfamilyday');
  await checkWithGoogleNow(page);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('button', { name: /Shapers family day/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

/* Every member, on every kind of screen, in both languages: the calendar
 * loads, its events open, and the add form fits with its button in reach. */
const SCREENS = [
  { name: 'iPhone', width: 390, height: 844, mobile: true },
  { name: 'Android', width: 412, height: 915, mobile: true },
  { name: 'phone, landscape', width: 844, height: 390, mobile: true },
  { name: 'tablet', width: 820, height: 1180, mobile: true },
  { name: 'laptop', width: 1366, height: 768, mobile: false },
  { name: 'desktop', width: 1920, height: 1080, mobile: false },
];
const WORDS = {
  en: { title: 'Calendar', add: 'Add event', create: 'Add event', close: 'Close' },
  ar: { title: 'التقويم', add: 'إضافة فعالية', create: 'إضافة الفعالية', close: 'إغلاق' },
};

for (const screen of SCREENS) {
  test(`the calendar works on every screen, in English and Arabic: ${screen.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: screen.width, height: screen.height }, isMobile: screen.mobile, hasTouch: screen.mobile });
    const page = await context.newPage();
    const errors = watchErrors(page);
    await signIn(page, PEOPLE.shaper);
    for (const locale of ['en', 'ar'] as const) {
      const w = WORDS[locale];
      await page.goto(`/${locale}/dashboard/shaper/calendar`);
      // The test server's own badge (Next.js, development only) sits where the
      // Arabic page's add button is; the live site has no such badge.
      await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
      await expect(page.getByRole('heading', { name: w.title, level: 1 })).toBeVisible();
      const event = page.getByRole('button', { name: /Hub retreat planning/ }).filter({ visible: true }).first();
      await expect(event).toBeVisible();
      await expectNoSidewaysScroll(page);

      await event.click();
      await expect(dialog(page).getByRole('heading', { name: 'Hub retreat planning' })).toBeVisible();
      // On screen once it has slid in.
      await expect.poll(async () => {
        const box = (await dialog(page).boundingBox())!;
        return box.x >= -1 && box.x + box.width <= screen.width + 1;
      }).toBe(true);
      await dialog(page).getByRole('button', { name: w.close }).click();
      await expect(dialog(page)).toHaveCount(0);

      await page.getByRole('button', { name: w.add }).filter({ visible: true }).first().click();
      await expect(dialog(page).locator('#cal-title')).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: w.create, exact: true })).toBeInViewport();
      await expectNoSidewaysScroll(page);
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    }
    expect(errors).toEqual([]);
    await context.close();
  });
}
