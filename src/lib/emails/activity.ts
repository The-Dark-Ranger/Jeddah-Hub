/* Emails to someone who registered for a Hub Activity, in the language of
 * the page they registered on: the confirmation, straight away
 * (api/activities/respond), and a reminder the day before
 * (api/jobs/activity-reminders). With the date as a calendar file. */
import { escapeHtml } from '@/lib/escapeHtml';
import { sender } from '@/lib/email';
import { activityWhen, calendarFile, googleCalendarLink } from '@/lib/activityTime';
import { activityPath } from '@/lib/slug';
import { type Lang, emailLayout, heading, paragraph, button, infoTable, quote, siteUrl } from './layout';
import { CONTACT_INBOX } from './contact';
import { LOGO_ATTACHMENTS } from './logos';

const ADDRESS = process.env.ACTIVITIES_EMAIL || 'activities@jeddahhub.org';

export interface EmailedActivity { id: string; title: string; slug?: string; date?: string; startsAt?: string; location?: string }

const COPY = {
  en: {
    from: 'Jeddah Hub', when: 'When', where: 'Where', cta: 'Open the activity page', calendar: 'Add to Google Calendar',
    confirmation: {
      subject: (t: string) => `You're registered: ${t}`, heading: (n: string) => `You're registered${n ? `, ${n}` : ''}!`,
      intro: (t: string) => `We've saved your place at ${t}.`, reminder: "We'll send you a reminder the day before.",
    },
    reminder: {
      subject: (t: string) => `Tomorrow: ${t}`, heading: (n: string) => `See you tomorrow${n ? `, ${n}` : ''}`,
      intro: (t: string) => `A reminder that ${t} is tomorrow.`, reminder: '',
    },
    cancel: "Can't make it? Reply to this email and we'll give your place to someone else.",
    footer: 'You received this because this address was used to register for a Jeddah Hub activity. If it wasn’t you, reply and we’ll remove it.',
  },
  ar: {
    from: 'مركز جدة', when: 'الموعد', where: 'المكان', cta: 'فتح صفحة النشاط', calendar: 'إضافة إلى تقويم Google',
    confirmation: {
      subject: (t: string) => `تم تسجيلك: ${t}`, heading: (n: string) => `تم تسجيلك${n ? ` يا ${n}` : ''}!`,
      intro: (t: string) => `حجزنا مكانك في ${t}.`, reminder: 'سنرسل إليك تذكيراً قبل الموعد بيوم.',
    },
    reminder: {
      subject: (t: string) => `غداً: ${t}`, heading: (n: string) => `نراك غداً${n ? ` يا ${n}` : ''}`,
      intro: (t: string) => `نذكّرك بأن ${t} غداً.`, reminder: '',
    },
    cancel: 'لن تتمكن من الحضور؟ ردّ على هذه الرسالة لنمنح مكانك لشخص آخر.',
    footer: 'وصلتك هذه الرسالة لأن هذا البريد استُخدم للتسجيل في أحد أنشطة مركز جدة. إن لم تكن أنت، فردّ علينا وسنحذفه.',
  },
} as const;

export function activityEmail(m: {
  kind: 'confirmation' | 'reminder'; lang: Lang; email: string; name?: string; activity: EmailedActivity;
  /** The organiser's own thank-you text. */
  message?: string;
}) {
  const c = COPY[m.lang];
  const k = c[m.kind];
  const a = m.activity;
  const firstName = (m.name || '').trim().split(/\s+/)[0] || '';
  const url = siteUrl(m.lang, activityPath(a));
  const when = activityWhen(a, m.lang);
  const google = googleCalendarLink(a, url);
  const file = calendarFile(a, url);
  // Only promised when it can be kept: reminders go by the start date.
  const reminder = a.startsAt ? k.reminder : '';
  const rows: [string, string][] = [...(when ? [[c.when, when] as [string, string]] : []), ...(a.location ? [[c.where, a.location] as [string, string]] : [])];

  return {
    from: sender(c.from, ADDRESS),
    to: m.email,
    replyTo: CONTACT_INBOX,
    subject: k.subject(a.title),
    html: emailLayout({
      lang: m.lang, title: k.subject(a.title), preheader: [when, a.location].filter(Boolean).join(' · ') || k.intro(a.title), footerNote: c.footer,
      body:
        heading(k.heading(escapeHtml(firstName))) +
        paragraph(k.intro(`<strong><bdi>${escapeHtml(a.title)}</bdi></strong>`)) +
        (rows.length ? infoTable(m.lang, rows.map(([label, v]) => [label, `<bdi>${escapeHtml(v)}</bdi>`])) : '') +
        (m.message ? quote(m.lang, m.message) : '') +
        button(escapeHtml(url), c.cta) +
        (google ? paragraph(`<a href="${escapeHtml(google)}" style="color:#0f5a9f;font-weight:600;">${c.calendar}</a>`) : '') +
        paragraph([reminder, c.cancel].filter(Boolean).join(' ')),
    }),
    attachments: [
      ...LOGO_ATTACHMENTS,
      ...(file ? [{ filename: 'activity.ics', content: Buffer.from(file).toString('base64'), content_type: 'text/calendar; charset=utf-8' }] : []),
    ],
    text: [
      k.heading(firstName), '', k.intro(a.title), '', ...rows.map(([label, v]) => `${label}: ${v}`), ...(m.message ? ['', m.message] : []), '',
      `${c.cta}: ${url}`, '', [reminder, c.cancel].filter(Boolean).join(' '), '', c.footer,
    ].join('\n'),
  };
}
