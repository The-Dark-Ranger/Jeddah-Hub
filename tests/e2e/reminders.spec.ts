/* Registering for an activity: the confirmation email, the reminder the day
 * before, and the date shown on the site. */
import { expect, test, type APIRequestContext } from '@playwright/test';
import { getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { TEST_PASS_TOKEN } from '../../src/lib/serverRecaptcha';
import { activityWhen, calendarFile, jeddahDay, startOf } from '../../src/lib/activityTime';
import { mailsTo } from './fakeGoogle';
import { PEOPLE, signIn, watchErrors } from './helpers';

const db = () => getFirestore(getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' }));
const form = { enabled: true, questions: [], collectName: 'optional', collectEmail: 'optional', successMessage: 'Bring water.' };
const ACTIVITY = 'remindedactivity01';
const save = (id: string, extra: object) => db().doc(`initiatives/${id}`).set({
  type: 'hub_activity', title: 'Reef & <b>Beach</b> day', slug: id, kind: 'workshop', active: true, location: 'Obhur, Jeddah',
  customForm: form, createdAt: '2025-01-01T00:00:00.000Z', ...extra,
});
const register = (request: APIRequestContext, email: string, extra: object = {}, ip = '198.51.100.7') => request.post('/api/activities/respond', {
  headers: { 'x-real-ip': ip },
  data: { activityId: ACTIVITY, formType: 'registration', answers: {}, name: 'Sara Ali', email, locale: 'en', recaptchaToken: TEST_PASS_TOKEN, website: '', elapsedMs: 9000, ...extra },
});
const run = async (request: APIRequestContext) => (await request.post('/api/jobs/activity-reminders')).json();
const subjects = async (email: string) => (await mailsTo(email)).map(m => m.subject);

test('a start is Jeddah time, whatever the clock of the device', () => {
  expect(startOf('2027-01-15T01:30')!.toISOString()).toBe('2027-01-14T22:30:00.000Z');
  for (const bad of ['', '2027-01-15', 'soon', '2027-13-45T99:99', null, 5]) expect(startOf(bad), String(bad)).toBeNull();
  expect(jeddahDay(new Date('2027-01-14T21:30:00Z'))).toBe('2027-01-15');
  expect(jeddahDay(new Date('2027-01-14T20:30:00Z'), 1)).toBe('2027-01-15');
  expect(activityWhen({ startsAt: '2027-01-15T18:30' }, 'en')).toMatch(/Friday, January 15, 2027.*6:30\sPM/);
  expect(activityWhen({ date: 'April 23–25', startsAt: '2027-04-23T09:00' }, 'en')).toBe('April 23–25');
  expect(activityWhen({}, 'en')).toBe('');
  const file = calendarFile({ id: 'x', title: 'A, b; "c"\nBEGIN:VEVENT ' + 'ميناء '.repeat(30), startsAt: '2027-01-15T18:30' }, 'https://jeddahhub.org/x')!;
  expect(file).toContain('DTSTART:20270115T153000Z');
  expect(file).toContain('SUMMARY:A\\, b\\; "c"\\nBEGIN:VEVENT');
  expect(file.match(/^BEGIN:VEVENT\r$/gm)).toHaveLength(1);
  for (const line of file.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
});

test('registering sends one confirmation with the date; the day before, one reminder each', async ({ request }) => {
  const tomorrow = `${jeddahDay(new Date(), 1)}T18:30`;
  const longAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const answer = (id: string, email: string, extra: object = {}) => db().doc(`activity_responses/${id}`).set({
    activityId: ACTIVITY, formType: 'registration', answers: {}, read: false, submittedAt: longAgo, submitterEmail: email, ...extra,
  });
  await save(ACTIVITY, { startsAt: tomorrow });
  await save('hiddenactivity0001', { startsAt: tomorrow, active: false });
  // Never switched on: not on the site, so nobody is reminded of it.
  await save('unsetactivity00001', { startsAt: tomorrow });
  await db().doc('initiatives/unsetactivity00001').update({ active: FieldValue.delete() });
  await save('lateractivity00001', { startsAt: `${jeddahDay(new Date(), 2)}T18:30` });
  try {
    expect((await register(request, 'sara@example.org')).status()).toBe(200);
    await expect.poll(() => subjects('sara@example.org')).toEqual(["You're registered: Reef & <b>Beach</b> day"]);
    const [mail] = await mailsTo('sara@example.org');
    expect(mail.text).toContain("You're registered, Sara!");
    expect(mail.text).toContain('Bring water.');
    expect(mail.text).toMatch(/When: .*6:30\sPM/);
    expect(mail.text).toContain(`/en/activities/${ACTIVITY}`);
    expect(mail.html).not.toContain('<b>Beach</b>');
    const ics = Buffer.from(mail.attachments!.find(a => a.filename === 'activity.ics')!.content, 'base64').toString();
    expect(ics).toContain(`DTSTART:${tomorrow.slice(0, 10).replaceAll('-', '')}T153000Z`);
    // The same person again, and in Arabic.
    expect(await (await register(request, 'sara@example.org')).json()).toMatchObject({ status: 'already' });
    expect((await register(request, 'noura@example.org', { locale: 'ar', name: 'نورة' })).status()).toBe(200);
    await expect.poll(() => subjects('noura@example.org')).toEqual(['تم تسجيلك: Reef & <b>Beach</b> day']);
    expect(await subjects('sara@example.org')).toHaveLength(1);

    await answer('early', 'early@example.org', { locale: 'ar' });
    await answer('feedback', 'feedback@example.org', { formType: 'feedback' });
    await answer('nomail', '');
    await answer('hidden', 'hidden@example.org', { activityId: 'hiddenactivity0001' });
    await answer('unset', 'unset@example.org', { activityId: 'unsetactivity00001' });
    await answer('later', 'later@example.org', { activityId: 'lateractivity00001' });
    await answer('broken', 'unconfirmed@example.org'); // the mail service refuses this one

    // Two runs at once, as a repeated delivery would be.
    const [one, two] = await Promise.all([run(request), run(request)]);
    expect(one.sent + two.sent).toBe(1);
    expect(await subjects('early@example.org')).toEqual(['غداً: Reef & <b>Beach</b> day']);
    // Not those who registered today, gave feedback, or registered for something else.
    for (const e of ['feedback@example.org', 'hidden@example.org', 'unset@example.org', 'later@example.org']) expect(await subjects(e), e).toEqual([]);
    expect(await subjects('sara@example.org')).toHaveLength(1);
    // The one that failed is tried again by the next run; nobody else is.
    expect((await db().doc('activity_responses/broken').get()).get('remindedFor')).toBeUndefined();
    expect(await run(request)).toMatchObject({ sent: 0, failed: 1 });

    // Moved to another time tomorrow: people are told again, once.
    await db().doc(`initiatives/${ACTIVITY}`).update({ startsAt: tomorrow.replace('18:30', '20:00') });
    await run(request); await run(request);
    expect(await subjects('early@example.org')).toHaveLength(2);
  } finally {
    const answers = await db().collection('activity_responses').where('activityId', 'in', [ACTIVITY, 'hiddenactivity0001', 'unsetactivity00001', 'lateractivity00001']).get();
    await Promise.all([...answers.docs.map(d => d.ref), ...[ACTIVITY, 'hiddenactivity0001', 'unsetactivity00001', 'lateractivity00001'].map(i => db().doc(`initiatives/${i}`))].map(r => r.delete()));
  }
});

test('a curator sets the start; visitors see it, with a way to save it to a calendar', async ({ page }) => {
  const errors = watchErrors(page);
  page.on('dialog', d => d.accept());
  await signIn(page, PEOPLE.curator);
  await page.goto('/en/dashboard/curator/activities');
  await page.getByRole('button', { name: 'New Activity' }).first().click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Title *').fill('Night reading');
  await editor.getByLabel('Starts (Jeddah time)').fill('2030-05-03T20:15');
  await editor.getByRole('button', { name: /^(Create|Save) Activity$/ }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByText(/Friday, May 3, 2030.*8:15/)).toBeVisible();
  const saved = await db().collection('initiatives').where('slug', '==', 'night-reading').get();
  try {
    expect(saved.docs[0].get('startsAt')).toBe('2030-05-03T20:15');
    await page.goto(`/ar/activities/${saved.docs[0].id}`);
    const add = page.getByRole('link', { name: 'إضافة إلى التقويم' });
    await expect(add).toHaveAttribute('href', /dates=20300503T171500Z/);
    expect(errors).toEqual([]);
  } finally { await Promise.all(saved.docs.map(d => d.ref.delete())); }
});
