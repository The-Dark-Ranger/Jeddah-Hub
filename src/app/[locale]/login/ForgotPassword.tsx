'use client';

/* "Forgot your password?" on the sign-in page: asks for the address and
 * emails a link to choose a new one (api/members/forgot-password), or has
 * Firebase send its plainer email when the hub's can't go out. The page says
 * the same whether or not the address has an account. */
import { useEffect, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { useLocale, useTranslations } from 'next-intl';
import { auth } from '@/lib/firebase';
import { getRecaptchaToken, preloadRecaptcha, recaptchaConfigured } from '@/lib/recaptcha';
import Honeypot from '@/components/Honeypot';
import { EMAIL_RE, errorCodeOf } from './signIn';
import styles from './Login.module.css';

export default function ForgotPassword({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const t = useTranslations('LoginPage');
  const tCommon = useTranslations('Common');
  const locale = useLocale();
  const [email, setEmail] = useState(initialEmail);
  const [honeypot, setHoneypot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [openedAt] = useState(() => Date.now());
  const titleRef = useRef<HTMLHeadingElement>(null);
  // The heading changes in place: say so to screen readers.
  useEffect(() => { titleRef.current?.focus(); }, [sentTo]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const address = email.trim().toLowerCase();
    if (address.length > 254 || !EMAIL_RE.test(address)) { setError(t('errorEmailFormat')); return; }
    setBusy(true);
    try {
      const token = await getRecaptchaToken('forgot');
      if (!token && recaptchaConfigured()) { setError(tCommon('checkBlocked')); return; }
      const res = await fetch('/api/members/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address, locale, token, website: honeypot, elapsedMs: Date.now() - openedAt }),
      });
      if (res.status === 503) {
        auth.languageCode = locale;
        await sendPasswordResetEmail(auth, address, { url: `${window.location.origin}/${locale}/login` })
          .catch(err => { if (errorCodeOf(err) !== 'auth/user-not-found') throw err; });
      } else if (!res.ok) {
        setError(res.status === 429 ? t('errorTooMany') : res.status === 400 ? t('errorCheck') : t('errorSend'));
        return;
      }
      setSentTo(address);
    } catch (err) {
      const code = errorCodeOf(err);
      setError(code === 'auth/too-many-requests' ? t('errorTooMany') : code === 'auth/network-request-failed' || err instanceof TypeError ? t('errorNetwork') : t('errorSend'));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) return (
    <div className={styles.confirm}>
      <h2 ref={titleRef} tabIndex={-1} className={styles.confirmTitle}>{t('forgotSentTitle')}</h2>
      <p className={styles.confirmText}>{t.rich('forgotSentText', { email: () => <bdi className={styles.address}>{sentTo}</bdi> })}</p>
      <p className={styles.confirmText}>{t('forgotSentHelp')}</p>
      <button type="button" className={'btn-primary ' + styles.submitBtn} onClick={onBack}>{t('backToSignIn')}</button>
      <button type="button" className={styles.linkBtn} onClick={() => setSentTo('')}>{t('forgotTryAnother')}</button>
    </div>
  );

  return (
    <form onSubmit={submit} onFocus={preloadRecaptcha} className={styles.form} noValidate>
      <div>
        <h2 ref={titleRef} tabIndex={-1} className={styles.confirmTitle}>{t('forgotTitle')}</h2>
        <p className={styles.confirmText}>{t('forgotText')}</p>
      </div>
      {error && <p className={styles.errorBox} role="alert">{error}</p>}
      <Honeypot id="forgot-website" value={honeypot} onChange={setHoneypot} />
      <div className={styles.field}>
        <label className="form-label" htmlFor="forgot-email">{t('email')}</label>
        <input id="forgot-email" type="email" className="form-input" value={email} onChange={e => setEmail(e.target.value)}
          placeholder={t('emailPlaceholder')} required maxLength={254} autoComplete="email" />
      </div>
      <button type="submit" className={'btn-primary ' + styles.submitBtn} disabled={busy}>
        {busy ? <span className={styles.spinner} /> : t('forgotSubmit')}
      </button>
      <button type="button" className={styles.linkBtn} onClick={onBack}>{t('backToSignIn')}</button>
    </form>
  );
}
