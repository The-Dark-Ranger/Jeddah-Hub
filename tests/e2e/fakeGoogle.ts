/* A stand-in for Google, for the calendar tests: its sign-in page, its token
 * exchange and the hub's Google Calendar. The test server is pointed at it
 * (GOOGLE_* in playwright.config.ts), so linking, invites, replies and
 * cancellations run for real against it, and no email is ever sent. The tests
 * read what it holds, and steer it, through the /__ addresses. */
import { createServer, type IncomingMessage, type Server } from 'node:http';

export const FAKE_GOOGLE_PORT = 3199;
export const FAKE_GOOGLE = `http://127.0.0.1:${FAKE_GOOGLE_PORT}`;
export const CLIENT_ID = 'test-client-id';
export const CLIENT_SECRET = 'test-client-secret';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const EVENTS = '/calendar/v3/calendars/primary/events';

export interface FakeAttendee { email: string; responseStatus: string; self?: boolean }
export interface FakeEvent {
  id: string; summary: string; start: Record<string, string>; end: Record<string, string>;
  recurrence?: string[]; attendees: FakeAttendee[]; extendedProperties?: { private?: Record<string, string> };
  // Events made in Google itself also carry these.
  status?: string; visibility?: string; eventType?: string; description?: string; location?: string; created?: string;
  organizer?: { email: string; displayName?: string; self?: boolean };
}
/** One call to the calendar, as the tests check it. */
export interface FakeCall { method: string; id: string; sendUpdates: string | null }

interface Control {
  /** Who signs in on the next linking: the hub account, or someone else. */
  account: string;
  /** Leaves out the calendar box on the next linking. */
  noCalendar: boolean;
  /** Turns down every key, as Google does once the hub removes the site's access. */
  revoked: boolean;
}

const fresh = () => ({
  control: { account: 'jeddahglobalshapers@gmail.com', noCalendar: false, revoked: false } as Control,
  events: new Map<string, FakeEvent>(),
  calls: [] as FakeCall[],
  tokens: new Set<string>(),
});
let state = fresh();

export interface FakeMail { to: string[]; subject: string; text: string; html: string; attachments?: { filename: string; content: string }[] }
const mails: FakeMail[] = [];
/** The mail service can't deliver here, to test what happens then. */
export const REFUSED_ADDRESS = 'unconfirmed@example.org';

const b64 = (x: unknown) => Buffer.from(JSON.stringify(x)).toString('base64url');
/** Google's ID token names the account; the site only reads the email from it. */
const idToken = (email: string) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ email, iss: 'https://accounts.google.com' })}.sig`;

async function body(req: IncomingMessage): Promise<string> {
  let text = '';
  for await (const chunk of req) text += chunk;
  return text;
}

export function startFakeGoogle(): Promise<Server> {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', FAKE_GOOGLE);
    const json = (status: number, data?: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(data === undefined ? '' : JSON.stringify(data));
    };

    // ── Resend, the mail service: keeps every email for the tests ──
    if (url.pathname === '/emails' && req.method === 'POST') {
      const mail = JSON.parse(await body(req)) as FakeMail;
      if (mail.to.includes(REFUSED_ADDRESS)) return json(500, { message: 'refused' });
      mails.push({ to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, attachments: mail.attachments });
      return json(200, { id: String(mails.length) });
    }
    if (url.pathname === '/__mails') return json(200, mails);

    // ── For the tests ──
    if (url.pathname === '/__state') return json(200, { events: [...state.events.values()], calls: state.calls, control: state.control });
    if (url.pathname === '/__reset') { state = fresh(); return json(200, {}); }
    // An event made in Google itself (not by the site), as Google would list it.
    if (url.pathname === '/__add') { const e = JSON.parse(await body(req)) as FakeEvent; state.events.set(e.id, e); return json(200, e); }
    if (url.pathname === '/__remove') { state.events.delete(JSON.parse(await body(req)).id); return json(200, {}); }
    if (url.pathname === '/__control') { Object.assign(state.control, JSON.parse(await body(req) || '{}')); return json(200, state.control); }
    if (url.pathname === '/__reply') {
      // A member answers the invite in their own calendar app.
      const { email, status } = JSON.parse(await body(req));
      for (const e of state.events.values()) for (const a of e.attendees) if (a.email === email) a.responseStatus = status;
      return json(200, {});
    }

    // ── Google's sign-in page: the curator signs in and allows access straight away ──
    if (url.pathname === '/o/oauth2/v2/auth') {
      const back = new URL(url.searchParams.get('redirect_uri') ?? '');
      back.searchParams.set('state', url.searchParams.get('state') ?? '');
      if (url.searchParams.get('client_id') !== CLIENT_ID) back.searchParams.set('error', 'invalid_client');
      else back.searchParams.set('code', `code:${state.control.account}:${state.control.noCalendar ? 'no' : 'yes'}`);
      res.writeHead(302, { Location: back.toString() });
      return res.end();
    }

    // ── Token exchange ──
    if (url.pathname === '/token' && req.method === 'POST') {
      const form = new URLSearchParams(await body(req));
      if (form.get('client_id') !== CLIENT_ID || form.get('client_secret') !== CLIENT_SECRET) return json(401, { error: 'invalid_client' });
      if (form.get('grant_type') === 'authorization_code') {
        const [, email, calendar] = (form.get('code') ?? '').split(':');
        if (!email || !form.get('redirect_uri')) return json(400, { error: 'invalid_grant' });
        return json(200, {
          access_token: 'unused', expires_in: 3599, id_token: idToken(email), refresh_token: `refresh-${email}`,
          scope: calendar === 'yes' ? `openid https://www.googleapis.com/auth/userinfo.email ${SCOPE}` : 'openid https://www.googleapis.com/auth/userinfo.email',
        });
      }
      if (form.get('grant_type') === 'refresh_token') {
        if (state.control.revoked) return json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
        const token = `access-${state.tokens.size + 1}`;
        state.tokens.add(token);
        // Short-lived, so the site asks again each time and notices a removed access at once.
        return json(200, { access_token: token, expires_in: 30, scope: SCOPE, token_type: 'Bearer' });
      }
      return json(400, { error: 'unsupported_grant_type' });
    }

    // ── The hub's Google Calendar ──
    if (url.pathname.startsWith(EVENTS)) {
      const auth = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
      if (!state.tokens.has(auth)) return json(401, { error: { code: 401, message: 'Invalid Credentials' } });
      const id = decodeURIComponent(url.pathname.slice(EVENTS.length + 1));
      if (req.method !== 'GET') state.calls.push({ method: req.method ?? '', id, sendUpdates: url.searchParams.get('sendUpdates') });
      const replies = (e?: FakeEvent) => new Map((e?.attendees ?? []).map(a => [a.email, a.responseStatus]));
      const stored = (data: FakeEvent, before?: FakeEvent): FakeEvent => ({
        ...data,
        // Google keeps a guest's reply when the event is updated.
        attendees: (data.attendees ?? []).map(a => ({ email: a.email, responseStatus: replies(before).get(a.email) ?? 'needsAction' })),
      });
      if (req.method === 'GET' && !id) return json(200, { kind: 'calendar#events', items: [...state.events.values()] });
      if (req.method === 'POST' && !id) {
        const data = JSON.parse(await body(req)) as FakeEvent;
        if (!/^[a-v0-9]{5,1024}$/.test(data.id)) return json(400, { error: { code: 400, message: 'Invalid resource id value.' } });
        if (state.events.has(data.id)) return json(409, { error: { code: 409, message: 'The requested identifier already exists.' } });
        if (!data.start || !data.end) return json(400, { error: { code: 400, message: 'Missing time.' } });
        state.events.set(data.id, stored(data));
        return json(200, state.events.get(data.id));
      }
      if (req.method === 'PUT' && id) {
        const before = state.events.get(id);
        if (!before) return json(404, { error: { code: 404, message: 'Not Found' } });
        state.events.set(id, stored(JSON.parse(await body(req)) as FakeEvent, before));
        return json(200, state.events.get(id));
      }
      if (req.method === 'DELETE' && id) {
        if (!state.events.delete(id)) return json(410, { error: { code: 410, message: 'Resource has been deleted' } });
        return json(204);
      }
    }
    json(404, { error: 'not found' });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(FAKE_GOOGLE_PORT, '127.0.0.1', () => resolve(server));
  });
}

/* ── Used by the tests ── */
/** Emails sent so far to an address. */
export async function mailsTo(email: string): Promise<FakeMail[]> {
  return ((await (await fetch(`${FAKE_GOOGLE}/__mails`)).json()) as FakeMail[]).filter(m => m.to.includes(email));
}
export async function googleState(): Promise<{ events: FakeEvent[]; calls: FakeCall[]; control: Control }> {
  return (await fetch(`${FAKE_GOOGLE}/__state`)).json();
}
export async function googleControl(c: Partial<Control>) {
  await fetch(`${FAKE_GOOGLE}/__control`, { method: 'POST', body: JSON.stringify(c) });
}
export async function googleReply(email: string, status: 'accepted' | 'declined' | 'tentative') {
  await fetch(`${FAKE_GOOGLE}/__reply`, { method: 'POST', body: JSON.stringify({ email, status }) });
}

/** Puts an event straight into the hub's Google Calendar, as if made in Google. */
export async function googleAdd(e: FakeEvent) {
  await fetch(`${FAKE_GOOGLE}/__add`, { method: 'POST', body: JSON.stringify(e) });
}
export async function googleRemove(id: string) {
  await fetch(`${FAKE_GOOGLE}/__remove`, { method: 'POST', body: JSON.stringify({ id }) });
}
