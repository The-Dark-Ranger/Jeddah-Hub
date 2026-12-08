/* Server only. The hub's Google Calendar: the calendar's events are copied
 * into the hub Gmail account's calendar, with hub members as guests, so
 * Google emails the invites and members reply from their own calendar app.
 * Their replies are read back into each event's `replies`.
 *
 * The link: a curator signs in to the hub's Google account once
 * (Dashboard > Calendar > Link Google Calendar) and allows "see and edit
 * events" only (the calendar.events scope: no email, contacts or files).
 * Google then gives a long-lived key (refresh token), kept in
 * server_secrets/google_calendar, which firestore.rules opens to nobody;
 * only this server reads it, through the Admin SDK. Unlinking: remove the
 * site's access at myaccount.google.com/permissions on the hub account.
 *
 * Needs GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (see
 * docs/GOOGLE_CALENDAR.md). Every Google request is a plain fetch: no
 * Google library to keep up to date. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { decodeJwt } from 'jose';
import { FieldValue, Timestamp, getFirestore, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import { adminApp } from './firebaseAdmin';
import { USE_EMULATORS } from './emulators';
import { SITE_URL } from './seo';
import { isEveryoneRole } from './calendar/everyone';

const CLIENT_ID = process.env.GOOGLE_OAUTH_CLIENT_ID ?? '';
const CLIENT_SECRET = process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '';
/** The only Google account that may be linked: the hub's. */
export const HUB_ACCOUNT = (process.env.GOOGLE_CALENDAR_ACCOUNT || 'jeddahglobalshapers@gmail.com').toLowerCase();
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

// Local test runs point these at a stand-in for Google; never in production.
const OAUTH_BASE = (USE_EMULATORS && process.env.GOOGLE_OAUTH_BASE) || 'https://oauth2.googleapis.com';
const AUTH_PAGE = (USE_EMULATORS && process.env.GOOGLE_AUTH_PAGE) || 'https://accounts.google.com/o/oauth2/v2/auth';
const API = `${(USE_EMULATORS && process.env.GOOGLE_API_BASE) || 'https://www.googleapis.com'}/calendar/v3/calendars/primary/events`;

const TZ = 'Asia/Riyadh';
const SECRET_DOC = 'server_secrets/google_calendar';
const STATUS_DOC = 'calendar_settings/google';

export const googleConfigured = () => !!CLIENT_ID && !!CLIENT_SECRET;
const db = (): Firestore | null => { const app = adminApp(); return app ? getFirestore(app) : null; };

/* ── Linking the hub account ─────────────────────────────────────────── */

/** `state` carries who asked and the page language through Google's sign-in,
 *  signed so it can't be forged, and expires after 10 minutes. */
function sign(text: string) {
  return createHmac('sha256', CLIENT_SECRET).update(text).digest('base64url');
}
function makeState(uid: string, locale: string) {
  const body = Buffer.from(JSON.stringify({ uid, locale, exp: Date.now() + 10 * 60_000, n: randomBytes(8).toString('hex') })).toString('base64url');
  return `${body}.${sign(body)}`;
}
export function readState(state: string): { uid: string; locale: string } | null {
  const [body, sig] = state.split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (typeof s.uid !== 'string' || typeof s.exp !== 'number' || s.exp < Date.now()) return null;
    return { uid: s.uid, locale: s.locale === 'ar' ? 'ar' : 'en' };
  } catch {
    return null;
  }
}

/** Google's sign-in page, asking the hub account for calendar access. */
export function consentUrl(uid: string, locale: string, redirectUri: string) {
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: `openid email ${CALENDAR_SCOPE}`,
    access_type: 'offline', // a key that keeps working after today
    prompt: 'consent', // always issue that key, even when linked before
    login_hint: HUB_ACCOUNT,
    state: makeState(uid, locale),
  });
  return `${AUTH_PAGE}?${q}`;
}

/** Finishes linking: trades Google's one-time code for the key and saves it.
 *  Refuses any account but the hub's, and a sign-in without calendar access. */
export async function finishLink(code: string, redirectUri: string, uid: string): Promise<'linked' | 'wrong_account' | 'no_access' | 'failed'> {
  const store = db();
  if (!store) return 'failed';
  const res = await fetch(`${OAUTH_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) return 'failed';
  const t = await res.json().catch(() => null);
  // The ID token comes straight from Google over HTTPS, so its email can be read as is.
  let email = '';
  try { email = String(decodeJwt(String(t?.id_token)).email ?? '').toLowerCase(); } catch { /* no email */ }
  if (email !== HUB_ACCOUNT) return 'wrong_account';
  if (!String(t?.scope ?? '').split(' ').includes(CALENDAR_SCOPE) || typeof t?.refresh_token !== 'string') return 'no_access';
  await store.doc(SECRET_DOC).set({ refreshToken: t.refresh_token, email, linkedBy: uid, linkedAt: FieldValue.serverTimestamp() });
  await store.doc(STATUS_DOC).set({ connected: true, email, linkedAt: FieldValue.serverTimestamp(), error: null });
  cached = null;
  return 'linked';
}

/* ── Talking to Google Calendar ──────────────────────────────────────── */

let cached: { token: string; until: number } | null = null;

class Unlinked extends Error {}

/** A short-lived access token from the saved key, reused until it's about to expire. */
async function accessToken(store: Firestore): Promise<string | null> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const saved = await store.doc(SECRET_DOC).get();
  const refreshToken = saved.get('refreshToken');
  if (typeof refreshToken !== 'string') return null;
  const res = await fetch(`${OAUTH_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: refreshToken, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(10_000),
  });
  const t = await res.json().catch(() => null);
  if (!res.ok) {
    // invalid_grant: access was removed in the Google account, or the
    // password changed. Say so on the calendar, so a curator links it again.
    if (t?.error === 'invalid_grant') {
      await store.doc(STATUS_DOC).set({ connected: false, error: 'relink' }, { merge: true });
      await store.doc(SECRET_DOC).delete();
      throw new Unlinked();
    }
    throw new Error(`token ${res.status}`);
  }
  cached = { token: t.access_token, until: Date.now() + Number(t.expires_in ?? 3000) * 1000 };
  return cached.token;
}

async function google(token: string, method: string, path: string, body?: unknown) {
  return fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
}

/** Google event ids allow only 0-9 and a-v, so the Firestore id is written in hex.
 *  The same event always gets the same id, so a retry can never make a copy. */
const googleId = (id: string) => `jh${Buffer.from(id).toString('hex')}`;

const addDay = (d: string, n = 1) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
/** "2026-11-26" + "23:30" + 90 minutes = "2026-11-27T01:00:00". */
function plusMinutes(date: string, time: string, minutes: number) {
  const x = new Date(`${date}T${time}:00Z`);
  x.setUTCMinutes(x.getUTCMinutes() + minutes);
  return x.toISOString().slice(0, 19);
}

type EventData = Record<string, unknown> & {
  title: string; kind: string; startDate: string; endDate: string; startTime?: string; endTime?: string;
  weekly?: boolean; repeatUntil?: string | null; skipDates?: string[]; location?: string; notes?: string;
  allMembers?: boolean;
};

/** The calendar event as Google wants it, with the guests' email addresses. */
export function googleEvent(id: string, d: EventData, emails: string[]) {
  const allDay = !d.startTime || d.kind === 'deadline' || d.endDate !== d.startDate;
  const start = allDay ? { date: d.startDate } : { dateTime: `${d.startDate}T${d.startTime}:00`, timeZone: TZ };
  const end = allDay
    ? { date: addDay(d.endDate) } // Google's all-day end is the day after
    // No end time: 90 minutes, as the rest of the calendar assumes (clashes, "add to my calendar").
    : { dateTime: d.endTime ? `${d.startDate}T${d.endTime}:00` : plusMinutes(d.startDate, d.startTime!, 90), timeZone: TZ };
  const recurrence: string[] = [];
  if (d.weekly && d.endDate === d.startDate) {
    recurrence.push(`RRULE:FREQ=WEEKLY${d.repeatUntil ? `;UNTIL=${d.repeatUntil.replaceAll('-', '')}` : ''}`);
    const skips = (d.skipDates ?? []).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)).map(s => s.replaceAll('-', ''));
    if (skips.length) {
      recurrence.push(allDay
        ? `EXDATE;VALUE=DATE:${skips.join(',')}`
        : `EXDATE;TZID=${TZ}:${skips.map(s => `${s}T${d.startTime!.replace(':', '')}00`).join(',')}`);
    }
  }
  return {
    id: googleId(id),
    summary: d.kind === 'deadline' ? `Due: ${d.title}` : d.title,
    location: d.location || undefined,
    // The link opens this event on the site's calendar.
    description: [d.notes, `Jeddah Hub calendar: ${SITE_URL}/en/dashboard/shaper/calendar?event=${encodeURIComponent(id)}&date=${d.startDate}`].filter(Boolean).join('\n\n'),
    start, end,
    recurrence: recurrence.length ? recurrence : undefined,
    attendees: emails.map(email => ({ email })),
    guestsCanInviteOthers: false,
    extendedProperties: { private: { jeddahHubId: id } },
  };
}

const hashOf = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('base64url').slice(0, 22);

/** Members' email addresses by uid, and who counts as "everyone": those
 *  given, or all members (one read of the members list per sweep instead of
 *  one per guest per event). */
interface Book { emails: Map<string, string>; everyone: string[] }
async function emailBook(store: Firestore, uids?: string[]): Promise<Book> {
  const docs = uids
    ? (uids.length ? await store.getAll(...uids.map(u => store.doc(`users/${u}`))) : [])
    : (await store.collection('users').select('email', 'role').get()).docs;
  const emails = new Map<string, string>();
  const everyone: string[] = [];
  for (const u of docs) {
    const email = String(u.get('email') ?? '').trim().toLowerCase();
    if (!email.includes('@') || email === HUB_ACCOUNT) continue;
    emails.set(u.id, email);
    if (!uids && isEveryoneRole(u.get('role'))) everyone.push(u.id);
  }
  return { emails, everyone };
}

/** The book one event needs: an "everyone" event needs all members. */
const bookFor = (store: Firestore, d: EventData) => emailBook(store, d.allMembers === true ? undefined : peopleOf(d));

const peopleOf = (d: EventData) =>
  [...new Set(((d.people ?? []) as { userId?: unknown }[]).map(p => p.userId).filter((u): u is string => typeof u === 'string' && !!u))];

/** Everyone the event invites: its people, and every member for an "everyone" event. */
const invitedOf = (d: EventData, book: Book) => [...new Set([...peopleOf(d), ...(d.allMembers === true ? book.everyone : [])])];

/** The event's guests' email addresses. */
const guestEmails = (d: EventData, book: Book) =>
  invitedOf(d, book).map(u => book.emails.get(u)).filter((e): e is string => !!e);

/** What would be sent to Google for this event, and its fingerprint. */
function planned(snap: DocumentSnapshot, book: Book) {
  const body = googleEvent(snap.id, snap.data() as EventData, guestEmails(snap.data() as EventData, book));
  return { body, hash: hashOf(body) };
}

/** Brings one event's Google copy in line with the database: creates,
 *  updates or cancels it (Google emails the guests each time), and removes
 *  an event marked deleted. Does nothing when nothing changed. */
async function syncEvent(token: string | null, snap: DocumentSnapshot, book: Book) {
  const d = snap.data() as EventData | undefined;
  if (!d) return;
  // Brought in from the hub's Google Calendar: it lives there, never sent back.
  if (d.source === 'invite') return;
  const synced = d.google as { hash?: string } | undefined;
  if (d.deleted === true) {
    if (synced?.hash && token) {
      const res = await google(token, 'DELETE', `/${googleId(snap.id)}?sendUpdates=all`);
      if (!res.ok && res.status !== 404 && res.status !== 410) throw new Error(`delete ${res.status}`);
    } else if (synced?.hash) {
      return; // Unlinked for now: keep it, so its invite is cancelled once linked again.
    }
    await snap.ref.delete();
    return;
  }
  if (!token) return;
  const { body, hash } = planned(snap, book);
  if (synced?.hash === hash) return;
  let res = synced?.hash
    ? await google(token, 'PUT', `/${body.id}?sendUpdates=all`, body)
    : await google(token, 'POST', `?sendUpdates=all`, body);
  // Already there (a retry), or gone from Google (deleted by hand): try the other way.
  if (res.status === 409) res = await google(token, 'PUT', `/${body.id}?sendUpdates=all`, body);
  else if (res.status === 404 || res.status === 410) res = await google(token, 'POST', `?sendUpdates=all`, body);
  if (res.status === 429 || res.status >= 500) throw new Error(`google ${res.status}`); // try again next time
  const failed = !res.ok;
  if (failed) console.error('[calendar] Google refused event', snap.id, res.status, (await res.text().catch(() => '')).slice(0, 300));
  // Only if nobody edited it meanwhile; otherwise their own sync follows.
  await snap.ref.update({ google: { hash, syncedAt: FieldValue.serverTimestamp(), failed } }, { lastUpdateTime: snap.updateTime! })
    .catch(() => {});
}

const REPLY: Record<string, string> = { accepted: 'yes', declined: 'no', tentative: 'maybe' };

/** Reads every upcoming event's guest replies from Google into `replies`. */
async function pullReplies(token: string, docs: DocumentSnapshot[], book: Book) {
  const byId = new Map(docs.filter(s => (s.get('google') as { hash?: string } | undefined)?.hash).map(s => [s.id, s]));
  if (!byId.size) return;
  const timeMin = new Date(Date.now() - 2 * 86_400_000).toISOString();
  let page = '';
  for (let i = 0; i < 5; i++) {
    const res = await google(token, 'GET', `?maxResults=250&timeMin=${encodeURIComponent(timeMin)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    if (!res.ok) return;
    const list = await res.json();
    for (const item of list.items ?? []) {
      const snap = byId.get(item.extendedProperties?.private?.jeddahHubId);
      if (!snap) continue;
      const uidOf = new Map(invitedOf(snap.data() as EventData, book).filter(u => book.emails.has(u)).map(u => [book.emails.get(u)!, u]));
      const replies: Record<string, string> = {};
      for (const a of item.attendees ?? []) {
        const uid = uidOf.get(String(a.email ?? '').toLowerCase());
        if (uid && REPLY[a.responseStatus]) replies[uid] = REPLY[a.responseStatus];
      }
      if (JSON.stringify(replies) !== JSON.stringify(snap.get('replies') ?? {})) {
        await snap.ref.update({ replies }).catch(() => {});
      }
    }
    page = list.nextPageToken ?? '';
    if (!page) return;
  }
}

/** How often the calendar checks everything with Google, however many people open it. */
const SWEEP_EVERY_MS = 10 * 60_000;

/**
 * Brings the hub's Google Calendar in line with the database. With an `id`
 * (just saved or deleted), that event straight away. Then, at most every few
 * minutes, everything: upcoming events not yet in Google (saved while it was
 * unlinked, or when Google was down), events marked deleted, and the replies.
 * `force` checks everything now, whenever the last check was (just linked).
 */
export async function syncCalendar(id?: string, { force = false } = {}): Promise<{ linked: boolean }> {
  const store = db();
  if (!store) return { linked: false };
  let token: string | null = null;
  try {
    token = googleConfigured() ? await accessToken(store) : null;
  } catch (e) {
    if (!(e instanceof Unlinked)) throw e;
  }
  const events = store.collection('calendar_events');
  if (id) {
    const snap = await events.doc(id).get();
    if (snap.exists) await syncEvent(token, snap, await bookFor(store, snap.data() as EventData));
  }

  // One sweep per few minutes across all servers: claim it in the database.
  const claimed = await store.runTransaction(async tx => {
    const ref = store.doc('server_secrets/google_calendar_sweep');
    const last = Number((await tx.get(ref)).get('at') ?? 0);
    if (!force && Date.now() - last < SWEEP_EVERY_MS) return false;
    tx.set(ref, { at: Date.now() });
    return true;
  }).catch(() => false);
  if (!claimed) return { linked: !!token };

  const today = new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10); // Jeddah's date
  const [upcoming, removed] = await Promise.all([
    events.where('endDate', '>=', addDay(today, -1)).get(),
    events.where('deleted', '==', true).limit(25).get(),
  ]);
  // A weekly series keeps going after its first date, so include those too.
  const weekly = (await events.where('weekly', '==', true).get()).docs.filter(s => !upcoming.docs.some(u => u.id === s.id));
  const all = [...upcoming.docs, ...weekly].filter(s => !s.get('deleted'));
  const book = await emailBook(store);
  let done = 0;
  for (const snap of [...removed.docs, ...all]) {
    if (done >= 25) break; // keep one request short; the next sweep carries on
    if (snap.get('source') === 'invite') continue; // from Google already
    // Unchanged events are skipped by comparing fingerprints, without asking Google.
    if (!snap.get('deleted') && (!token || (snap.get('google') as { hash?: string } | undefined)?.hash === planned(snap, book).hash)) continue;
    await syncEvent(token, snap, book).catch(err => console.error('[calendar] sync failed', snap.id, err));
    done++;
  }
  if (token) {
    await pullReplies(token, all, book).catch(err => console.error('[calendar] replies failed', err));
    await pullGoogleEvents(token, store, book).catch(err => console.error('[calendar] import failed', err));
  }
  return { linked: !!token };
}

/* ── Events already on the hub's Google Calendar ─────────────────────────
 * Everything the hub had in its Google Calendar before the site was linked,
 * and anything added there since (the hub's own events and invites it was
 * sent), is copied onto the site's calendar so members see what's next.
 * These copies are read-only on the site (source 'invite', see
 * firestore.rules): Google stays the place they're edited, they are never
 * sent back to it, and a curator can hide one that isn't for members
 * (`hidden`), which this keeps. Left out: the site's own events, cancelled
 * and private ones, ones the hub declined, and Google's special kinds
 * (focus time, out of office, birthdays). */

const IMPORT_BACK_DAYS = 30;
const IMPORT_AHEAD_DAYS = 180;

interface GoogleTime { date?: string; dateTime?: string }
export interface GoogleItem {
  id: string;
  status?: string;
  visibility?: string;
  eventType?: string;
  summary?: string;
  description?: string;
  location?: string;
  created?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: { email?: string; responseStatus?: string; self?: boolean }[];
  extendedProperties?: { private?: Record<string, string> };
}

/** A stable document id for a Google event (each week of a series has its own). */
const importedId = (googleId: string) => `g${createHash('sha256').update(googleId).digest('hex').slice(0, 30)}`;

/** Google's start or end as a date, and a time unless it's all day, in Jeddah. */
function jeddahTime(t?: GoogleTime): { date: string; time?: string } | null {
  if (t?.date) return /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? { date: t.date } : null;
  const ms = t?.dateTime ? Date.parse(t.dateTime) : NaN;
  if (Number.isNaN(ms)) return null;
  const iso = new Date(ms + 3 * 3_600_000).toISOString(); // Jeddah is UTC+3 all year
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Google's description as plain text (it may hold simple HTML). The site
 *  shows it as text, never as markup; still, it is read one character at a
 *  time and everything from `<` to `>` is dropped, so no angle bracket ever
 *  survives and nothing in it can read as a tag (nested ones like
 *  `<scr<b>ipt>` included). Line breaks and block ends become new lines.
 *  Entities are decoded only to quotes, spaces and `&`. */
export function plainText(html: string): string {
  let out = '';
  let tag: string | null = null;
  for (const ch of html) {
    if (tag !== null) {
      if (ch !== '>') { tag += ch; continue; }
      if (/^(br|\/p|\/div|\/li|\/h\d)\b/i.test(tag.trim())) out += '\n';
      tag = null;
    } else if (ch === '<') {
      tag = '';
    } else if (ch !== '>') {
      out += ch;
    }
  }
  return out
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The site's copy of one Google event, or null to leave it out. */
export function importedEvent(item: GoogleItem, emails: Map<string, string>) {
  if (item.status === 'cancelled' || item.visibility === 'private' || item.visibility === 'confidential') return null;
  if (item.extendedProperties?.private?.jeddahHubId) return null; // the site's own
  if (item.eventType && item.eventType !== 'default') return null;
  if (item.attendees?.some(a => a.self && a.responseStatus === 'declined')) return null;
  const start = jeddahTime(item.start);
  const end = jeddahTime(item.end);
  if (!start || !end) return null;
  // Google's all-day end is the day after; a timed event ending at midnight ends the day before.
  const endDate = !start.time ? addDay(end.date, -1) : end.time === '00:00' && end.date > start.date ? addDay(end.date, -1) : end.date;
  if (endDate < start.date) return null;
  const sameDay = endDate === start.date;

  const uidOf = new Map([...emails].map(([uid, email]) => [email, uid]));
  const people: { userId: string; role: 'guest' }[] = [];
  const replies: Record<string, string> = {};
  let outsideGuests = 0;
  for (const a of item.attendees ?? []) {
    if (a.self) continue;
    const uid = uidOf.get(String(a.email ?? '').toLowerCase());
    if (!uid) { outsideGuests++; continue; }
    if (people.some(p => p.userId === uid)) continue;
    people.push({ userId: uid, role: 'guest' });
    if (a.responseStatus && REPLY[a.responseStatus]) replies[uid] = REPLY[a.responseStatus];
  }
  const ours = item.organizer?.self === true || String(item.organizer?.email ?? '').toLowerCase() === HUB_ACCOUNT;
  return {
    title: (item.summary ?? '').trim().slice(0, 140) || '(No title)',
    kind: ours ? 'hub' : 'external',
    initiativeId: '',
    startDate: start.date,
    endDate,
    // Several days: shown as whole days, like the site's own multi-day events.
    ...(start.time && sameDay ? { startTime: start.time, endTime: end.time } : {}),
    ...(item.location ? { location: item.location.trim().slice(0, 200) } : {}),
    ...(item.description ? { notes: plainText(item.description).slice(0, 2000) } : {}),
    people,
    replies,
    ...(outsideGuests ? { outsideGuests } : {}),
    createdBy: 'google',
    source: 'invite',
    organizerName: ours ? '' : (item.organizer?.displayName || item.organizer?.email || '').trim().slice(0, 120),
  };
}

/** Copies the hub's Google Calendar events onto the site's calendar, keeps
 *  them up to date, and removes ones that are gone from Google. */
async function pullGoogleEvents(token: string, store: Firestore, book: Book) {
  const now = Date.now();
  const timeMin = new Date(now - IMPORT_BACK_DAYS * 86_400_000).toISOString();
  const timeMax = new Date(now + IMPORT_AHEAD_DAYS * 86_400_000).toISOString();
  const items: GoogleItem[] = [];
  let page = '';
  let complete = false;
  for (let i = 0; i < 8; i++) {
    const res = await google(token, 'GET', `?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    if (!res.ok) return; // try again at the next check
    const list = await res.json();
    items.push(...((list.items ?? []) as GoogleItem[]));
    page = list.nextPageToken ?? '';
    if (!page) { complete = true; break; }
  }

  const col = store.collection('calendar_events');
  const existing = new Map((await col.where('source', '==', 'invite').get()).docs.map(s => [s.id, s]));
  const seen = new Set<string>();
  const writes: { id: string; data: Record<string, unknown> | null }[] = [];
  for (const item of items) {
    if (typeof item.id !== 'string' || !item.id) continue;
    const data = importedEvent(item, book.emails);
    if (!data) continue;
    const id = importedId(item.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const hash = hashOf(data);
    const before = existing.get(id);
    if (before?.get('imported.hash') === hash) continue;
    const created = item.created ? Date.parse(item.created) : NaN;
    writes.push({ id, data: {
      ...data,
      imported: { googleId: item.id, hash },
      // Kept as they were: a curator hiding it, and when it first appeared.
      ...(before?.get('hidden') === true ? { hidden: true } : {}),
      createdAt: before?.get('createdAt') ?? (Number.isNaN(created) ? FieldValue.serverTimestamp() : Timestamp.fromMillis(created)),
      updatedAt: FieldValue.serverTimestamp(),
    } });
  }
  // Gone from Google (deleted, cancelled, declined or made private), within
  // the dates just read. Only when the whole list was read.
  if (complete) {
    const fromDate = timeMin.slice(0, 10);
    for (const [id, snap] of existing) {
      if (!seen.has(id) && String(snap.get('endDate') ?? '') >= fromDate) writes.push({ id, data: null });
    }
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = store.batch();
    for (const w of writes.slice(i, i + 400)) {
      if (w.data) batch.set(col.doc(w.id), w.data);
      else batch.delete(col.doc(w.id));
    }
    await batch.commit();
  }
}
