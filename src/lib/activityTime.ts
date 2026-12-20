/* When a Hub Activity starts. `startsAt` is the clock time in Jeddah, as the
 * editor's date field gives it ("2027-01-15T18:30"); `date` is the optional
 * wording shown instead ("April 23–25, 2026"). Saudi Arabia keeps one time
 * all year (UTC+3), so the two convert with a fixed offset. */
import { formatDate } from './dates';

const STARTS_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** The end isn't asked for; calendar entries need one. */
const USUAL_LENGTH_MS = 2 * 60 * 60_000;

export interface Timed { title: string; date?: string; startsAt?: string; location?: string }

export function startOf(startsAt: unknown): Date | null {
  if (typeof startsAt !== 'string' || !STARTS_AT.test(startsAt)) return null;
  const at = new Date(`${startsAt}:00+03:00`);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** When it is, for people: the organiser's own wording, else the start. */
export function activityWhen(a: { date?: string; startsAt?: string }, locale: string): string {
  if (a.date?.trim()) return a.date;
  const at = startOf(a.startsAt);
  return at ? formatDate(at, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

/** A day in Jeddah ("2027-01-15"), `plusDays` from now. */
export const jeddahDay = (now: Date, plusDays = 0) => new Date(now.getTime() + (3 * 60 + plusDays * 24 * 60) * 60_000).toISOString().slice(0, 10);

const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');

/** A link that fills in the event in Google Calendar; '' without a start. */
export function googleCalendarLink(a: Timed, url: string): string {
  const at = startOf(a.startsAt);
  if (!at) return '';
  const p = new URLSearchParams({ action: 'TEMPLATE', text: a.title, dates: `${stamp(at)}/${stamp(new Date(at.getTime() + USUAL_LENGTH_MS))}`, ctz: 'Asia/Riyadh', details: url });
  if (a.location) p.set('location', a.location);
  return `https://calendar.google.com/calendar/render?${p}`;
}

/** The same as an .ics file, which every calendar app opens; null without a start. */
export function calendarFile(a: Timed & { id: string }, url: string): string | null {
  const at = startOf(a.startsAt);
  if (!at) return null;
  const text = (s: string) => s.replace(/[\\;,]/g, c => `\\${c}`).replace(/\r?\n|\r/g, '\\n');
  // Lines longer than 75 bytes must be folded.
  const fold = (line: string) => {
    const out: string[] = [];
    let part = '';
    for (const ch of line) {
      if (Buffer.byteLength(part + ch) > (out.length ? 74 : 75)) { out.push(part); part = ''; }
      part += ch;
    }
    return [...out, part].join('\r\n ');
  };
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jeddah Hub//Activities//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:activity-${a.id}@jeddahhub.org`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(new Date(at.getTime() + USUAL_LENGTH_MS))}`,
    `SUMMARY:${text(a.title)}`, ...(a.location ? [`LOCATION:${text(a.location)}`] : []), `URL:${url}`, `DESCRIPTION:${text(url)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
