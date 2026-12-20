/* Tells a member what was decided about something they sent: joining or
 * leaving an initiative, proposing one, an activity, or a news post. Sent by
 * /api/requests/decided. In English and Arabic together, since the site
 * doesn't store which of the two a member reads. */
import { escapeHtml } from '@/lib/escapeHtml';
import { sender } from '@/lib/email';
import { type Lang, type Mark, plain, emailLayout, heading, paragraph, button, quote, siteUrl } from './layout';
import { CONTACT_INBOX } from './contact';
import { LOGO_ATTACHMENTS } from './logos';

const ADDRESS = process.env.MEMBERS_EMAIL || 'members@jeddahhub.org';

export type Decision =
  | 'on-team' | 'join-declined' | 'left-team' | 'leave-declined'
  | 'initiative-approved' | 'initiative-declined'
  | 'activity-approved' | 'activity-declined'
  | 'post-published' | 'post-returned';

/** Heading, message (with the item's title) and button, in one language. */
type Copy = { heading: string; body: (title: string) => string; cta: string };

const COPY: Record<Decision, { path: string; en: Copy; ar: Copy }> = {
  'on-team': {
    path: '/dashboard/shaper/my-projects',
    en: { heading: "You're on the team", body: t => `You are now a member of the initiative ${t}. Its page, team and calendar are in your dashboard.`, cta: 'Open my initiatives' },
    ar: { heading: 'أصبحت في الفريق', body: t => `أصبحت الآن عضواً في مبادرة ${t}. ستجد صفحتها وفريقها ومواعيدها في لوحة التحكم.`, cta: 'عرض مبادراتي' },
  },
  'join-declined': {
    path: '/dashboard/shaper/initiatives',
    en: { heading: 'About your request to join', body: t => `The team of ${t} couldn't accept your request this time. Other initiatives are open to join, and you can ask again later.`, cta: 'Browse initiatives' },
    ar: { heading: 'بخصوص طلب انضمامك', body: t => `لم يتمكن فريق ${t} من قبول طلبك هذه المرة. يمكنك الانضمام إلى مبادرات أخرى، أو إعادة الطلب لاحقاً.`, cta: 'تصفّح المبادرات' },
  },
  'left-team': {
    path: '/dashboard/shaper/initiatives',
    en: { heading: "You've left the team", body: t => `Your request to leave ${t} was approved. Thank you for everything you gave it.`, cta: 'Browse initiatives' },
    ar: { heading: 'غادرت الفريق', body: t => `تمت الموافقة على طلب مغادرتك ${t}. شكراً لك على كل ما قدّمته.`, cta: 'تصفّح المبادرات' },
  },
  'leave-declined': {
    path: '/dashboard/shaper/my-projects',
    en: { heading: 'About your request to leave', body: t => `Your request to leave ${t} wasn't approved, so you're still on the team. Please talk to its lead, or reply to this email.`, cta: 'Open my initiatives' },
    ar: { heading: 'بخصوص طلب مغادرتك', body: t => `لم تتم الموافقة على طلب مغادرتك ${t}، وما زلت في الفريق. تواصل مع قائد المبادرة أو ردّ على هذه الرسالة.`, cta: 'عرض مبادراتي' },
  },
  'initiative-approved': {
    path: '/dashboard/shaper/my-projects',
    en: { heading: 'Your initiative is approved', body: t => `${t} is live on the site, and you are its lead. You can edit its page and manage its team from your dashboard.`, cta: 'Open my initiatives' },
    ar: { heading: 'تمت الموافقة على مبادرتك', body: t => `نُشرت ${t} في الموقع، وأنت قائدها. يمكنك تعديل صفحتها وإدارة فريقها من لوحة التحكم.`, cta: 'عرض مبادراتي' },
  },
  'initiative-declined': {
    path: '/dashboard/shaper/initiatives',
    en: { heading: 'About your proposed initiative', body: t => `The curatorship didn't approve ${t} this time. Reply to this email to talk it over, or send a new proposal.`, cta: 'Open initiatives' },
    ar: { heading: 'بخصوص مبادرتك المقترحة', body: t => `لم يوافق فريق الإشراف على ${t} هذه المرة. ردّ على هذه الرسالة لمناقشتها، أو أرسل اقتراحاً جديداً.`, cta: 'عرض المبادرات' },
  },
  'activity-approved': {
    path: '/dashboard/shaper/activities',
    en: { heading: 'Your activity is approved', body: t => `What you sent for ${t} was approved and is now on the site.`, cta: 'Open my activities' },
    ar: { heading: 'تمت الموافقة على نشاطك', body: t => `تمت الموافقة على ما أرسلته بخصوص ${t}، وأصبح منشوراً في الموقع.`, cta: 'عرض أنشطتي' },
  },
  'activity-declined': {
    path: '/dashboard/shaper/activities',
    en: { heading: 'About your activity', body: t => `What you sent for ${t} wasn't approved this time. You can edit it and send it again.`, cta: 'Edit and send again' },
    ar: { heading: 'بخصوص نشاطك', body: t => `لم تتم الموافقة هذه المرة على ما أرسلته بخصوص ${t}. يمكنك تعديله وإرساله مرة أخرى.`, cta: 'تعديل وإعادة إرسال' },
  },
  'post-published': {
    path: '/news',
    en: { heading: 'Your post is published', body: t => `${t} is now on the News page. Share it with your network.`, cta: 'Read it on the site' },
    ar: { heading: 'نُشر مقالك', body: t => `أصبح ${t} منشوراً في صفحة الأخبار. شاركه مع معارفك.`, cta: 'اقرأه في الموقع' },
  },
  'post-returned': {
    path: '/dashboard/shaper/blogs',
    en: { heading: 'Your post needs another look', body: t => `${t} wasn't published yet and is back in your drafts. Edit it and send it for review again, or reply to this email to ask why.`, cta: 'Open my posts' },
    ar: { heading: 'مقالك بحاجة إلى مراجعة', body: t => `لم يُنشر ${t} بعد، وقد عاد إلى مسوداتك. عدّله وأرسله للمراجعة مرة أخرى، أو ردّ على هذه الرسالة لمعرفة السبب.`, cta: 'عرض مقالاتي' },
  },
};

const NOTE = { en: 'Note from the reviewer:', ar: 'ملاحظة المراجع:' } as const;
const FOOTER = {
  en: 'You received this because you are a member of Jeddah Hub and this concerns you.',
  ar: 'وصلتك هذه الرسالة لأنك عضو في مركز جدة، وهي تخصّك.',
} as const;

export function decisionEmail(m: { decision: Decision; email: string; title: string; note?: string | null; path?: string }) {
  const c = COPY[m.decision];
  const path = m.path ?? c.path;
  const quoted: Record<Lang, Mark> = { en: s => `“${s}”`, ar: s => `«${s}»` };
  // <bdi>: a title in the other language keeps its place in the sentence.
  const block = (lang: Lang) =>
    heading(c[lang].heading) +
    paragraph(c[lang].body(`<strong>${quoted[lang](`<bdi>${escapeHtml(m.title)}</bdi>`)}</strong>`)) +
    (m.note ? paragraph(NOTE[lang]) + quote(lang, m.note) : '') +
    button(siteUrl(lang, path), c[lang].cta);
  const textBlock = (lang: Lang) => [
    c[lang].heading, '', c[lang].body(plain(quoted[lang](m.title))),
    ...(m.note ? ['', `${NOTE[lang]} ${m.note}`] : []), '', `${c[lang].cta}: ${siteUrl(lang, path)}`,
  ].join('\n');

  return {
    from: sender('Jeddah Hub', ADDRESS),
    to: m.email,
    replyTo: CONTACT_INBOX,
    subject: `${c.en.heading}: ${m.title} · ${c.ar.heading}`,
    html: emailLayout({
      lang: 'en',
      title: c.en.heading,
      preheader: `${c.en.body(m.title)}`,
      footerNote: `${FOOTER.en}<br><span dir="rtl">${FOOTER.ar}</span>`,
      body:
        block('en') +
        '<div style="height:1px;background:#e2e8f0;margin:28px 0;font-size:0;line-height:0;">&nbsp;</div>' +
        `<div dir="rtl" lang="ar" style="text-align:right;font-family:Tahoma,'Segoe UI',Arial,sans-serif;">${block('ar')}</div>`,
    }),
    attachments: LOGO_ATTACHMENTS,
    text: [textBlock('en'), '', '—', '', textBlock('ar'), '', '—', '', FOOTER.en, FOOTER.ar].join('\n'),
  };
}
