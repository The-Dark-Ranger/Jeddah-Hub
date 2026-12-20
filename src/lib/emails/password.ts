/* The two password emails, from the members address in the reader's
 * language: the link to choose a new password (/api/members/forgot-password)
 * and the notice that it was changed (/api/members/password-changed). */
import { escapeHtml } from '@/lib/escapeHtml';
import { sender } from '@/lib/email';
import { type Lang, type Mark, bold, plain, emailLayout, heading, paragraph, button, jeddahTime, siteUrl } from './layout';
import { CONTACT_INBOX } from './contact';
import { LOGO_ATTACHMENTS } from './logos';

const ADDRESS = process.env.MEMBERS_EMAIL || 'members@jeddahhub.org';

const COPY = {
  en: {
    from: 'Jeddah Hub',
    reset: {
      subject: 'Choose a new password for Jeddah Hub',
      preheader: 'Open the link to choose a new password. It works once, for an hour.',
      heading: (n: string) => `Choose a new password${n ? `, ${n}` : ''}`,
      intro: (e: string, b: Mark = bold) => `We received a request for a new password for the Jeddah Hub account ${b(e)}. Open the link below to choose one.`,
      cta: 'Choose a new password',
      fallback: "If the button doesn't work, copy and paste this link into your browser:",
      expiry: 'The link works once and expires after an hour. Choosing a new password signs you out on every other device.',
      footer: "If you didn't ask for this, ignore this email: your password stays the same.",
    },
    changed: {
      subject: 'Your Jeddah Hub password was changed',
      preheader: "If this was you, there's nothing to do.",
      heading: (n: string) => `Your password was changed${n ? `, ${n}` : ''}`,
      intro: (e: string, when: string, b: Mark = bold) => `The password for the Jeddah Hub account ${b(e)} was changed on ${b(when)} (Jeddah time). Every other device was signed out.`,
      ok: "If this was you, there's nothing else to do.",
      notYou: "If it wasn't you, choose a new password now, then reply to this email so we can help.",
      cta: 'Go to the sign-in page',
      footer: 'You received this because the password of your Jeddah Hub account changed.',
    },
  },
  ar: {
    from: 'مركز جدة',
    reset: {
      subject: 'اختر كلمة مرور جديدة لحسابك في مركز جدة',
      preheader: 'افتح الرابط لتختار كلمة مرور جديدة. يعمل مرة واحدة وخلال ساعة.',
      heading: (n: string) => `اختر كلمة مرور جديدة${n ? ` يا ${n}` : ''}`,
      intro: (e: string, b: Mark = bold) => `وصلنا طلب لتغيير كلمة مرور الحساب ${b(e)} في مركز جدة. افتح الرابط أدناه لتختار كلمة مرور جديدة.`,
      cta: 'اختيار كلمة مرور جديدة',
      fallback: 'إن لم يعمل الزر، فانسخ هذا الرابط والصقه في متصفحك:',
      expiry: 'يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد ساعة. وعند اختيار كلمة مرور جديدة، يُسجَّل خروجك من جميع أجهزتك الأخرى.',
      footer: 'إن لم تطلب ذلك، فتجاهل هذه الرسالة؛ ستبقى كلمة مرورك كما هي.',
    },
    changed: {
      subject: 'تغيّرت كلمة مرور حسابك في مركز جدة',
      preheader: 'إن كنت أنت من غيّرها، فلا حاجة إلى أي إجراء.',
      heading: (n: string) => `تغيّرت كلمة مرورك${n ? ` يا ${n}` : ''}`,
      intro: (e: string, when: string, b: Mark = bold) => `تغيّرت كلمة مرور الحساب ${b(e)} في مركز جدة يوم ${b(when)} (بتوقيت جدة)، وسُجّل الخروج من جميع الأجهزة الأخرى.`,
      ok: 'إن كنت أنت من غيّرها، فلا حاجة إلى أي إجراء.',
      notYou: 'إن لم تكن أنت، فاختر كلمة مرور جديدة الآن، ثم ردّ على هذه الرسالة لنساعدك.',
      cta: 'الذهاب إلى صفحة الدخول',
      footer: 'وصلتك هذه الرسالة لأن كلمة مرور حسابك في مركز جدة تغيّرت.',
    },
  },
} as const;

const firstNameOf = (name?: string | null) => (name || '').trim().split(/\s+/)[0] || '';
const small = (html: string) => paragraph(`<span style="font-size:13px;color:#64748b;">${html}</span>`);
const ltr = (email: string) => `<span dir="ltr">${escapeHtml(email)}</span>`;

export function passwordReset(m: { lang: Lang; email: string; name?: string | null; url: string }) {
  const { from, reset: c } = COPY[m.lang];
  const firstName = firstNameOf(m.name);
  const url = escapeHtml(m.url);
  return {
    from: sender(from, ADDRESS),
    to: m.email,
    replyTo: CONTACT_INBOX,
    subject: c.subject,
    html: emailLayout({
      lang: m.lang, title: c.subject, preheader: c.preheader, footerNote: c.footer,
      body:
        heading(c.heading(escapeHtml(firstName))) +
        paragraph(c.intro(ltr(m.email))) +
        button(url, c.cta) +
        small(`${c.fallback}<br><a href="${url}" style="color:#0f5a9f;word-break:break-all;" dir="ltr">${url}</a>`) +
        small(c.expiry),
    }),
    attachments: LOGO_ATTACHMENTS,
    text: [c.heading(firstName), '', c.intro(m.email, plain), '', `${c.cta}: ${m.url}`, '', c.expiry, '', c.footer].join('\n'),
  };
}

export function passwordChanged(m: { lang: Lang; email: string; name?: string | null; at?: Date }) {
  const { from, changed: c } = COPY[m.lang];
  const firstName = firstNameOf(m.name);
  const when = jeddahTime(m.lang, m.at);
  const url = siteUrl(m.lang, '/login');
  return {
    from: sender(from, ADDRESS),
    to: m.email,
    replyTo: CONTACT_INBOX,
    subject: c.subject,
    html: emailLayout({
      lang: m.lang, title: c.subject, preheader: c.preheader, footerNote: c.footer,
      body:
        heading(c.heading(escapeHtml(firstName))) +
        paragraph(c.intro(ltr(m.email), when)) +
        paragraph(c.ok) +
        paragraph(c.notYou) +
        button(url, c.cta),
    }),
    attachments: LOGO_ATTACHMENTS,
    text: [c.heading(firstName), '', c.intro(m.email, when, plain), '', c.ok, '', c.notYou, '', `${c.cta}: ${url}`, '', c.footer].join('\n'),
  };
}

/** To the hub inbox: someone tried many addresses that aren't members'. */
export function resetGuessingAlert(m: { attempts: number; at?: Date }) {
  const subject = 'Someone is guessing member emails on the sign-in page';
  const lines = [
    `"Forgot password?" was used with ${m.attempts} addresses that aren't members', from one network, on ${jeddahTime('en', m.at)} (Jeddah time).`,
    'No email was sent to any of them, the page gave nothing away, and requests from that network are now ignored for a day.',
    "There is nothing you need to do. If a member says their reset link isn't arriving, send them a new password from Role Assignments > Members.",
  ];
  return {
    from: sender('Jeddah Hub Security', ADDRESS),
    to: CONTACT_INBOX,
    subject,
    html: emailLayout({
      lang: 'en', title: subject, preheader: 'Nothing was sent, and the network is being ignored.', footerNote: 'Sent automatically by jeddahhub.org.',
      body: heading(subject) + lines.map(l => paragraph(escapeHtml(l))).join(''),
    }),
    attachments: LOGO_ATTACHMENTS,
    text: [subject, '', ...lines].join('\n'),
  };
}
