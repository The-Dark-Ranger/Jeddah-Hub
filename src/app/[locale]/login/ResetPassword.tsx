'use client';

/* Choosing a new password from the emailed link. The link's one-time code is
 * checked first; once the password is saved, the member is signed in with it
 * and every other device is signed out (reportPasswordChange). */
import { useEffect, useState } from 'react';
import { confirmPasswordReset, signInWithEmailAndPassword, verifyPasswordResetCode } from 'firebase/auth';
import { useLocale, useTranslations } from 'next-intl';
import { auth } from '@/lib/firebase';
import PasswordInput from '@/components/PasswordInput';
import { isEasyToGuess, isTemporaryPassword, PASSWORD_MIN } from '@/lib/memberAccounts';
import { reportPasswordChange, setMustChangePassword } from '@/lib/passwordForm';
import { markActive, readKeep } from '@/lib/sessionPolicy';
import { errorCodeOf, keepSession, sendConfirmLink } from './signIn';
import styles from './Login.module.css';

export default function ResetPassword({ code, onSignedIn, onAskAgain, onSignIn }: {
  code: string;
  /** Signed in with the new password. */
  onSignedIn: () => void;
  /** The link no longer works: ask for another. */
  onAskAgain: () => void;
  /** Saved, but signing in has to be done by hand. */
  onSignIn: (email: string) => void;
}) {
  const t = useTranslations('LoginPage');
  const locale = useLocale();
  const [email, setEmail] = useState<string | null>(null);
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'network'>('checking');
  const [attempt, setAttempt] = useState(0);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    verifyPasswordResetCode(auth, code)
      .then(address => { if (live) { setEmail(address); setState('ready'); } })
      .catch(err => { if (live) setState(errorCodeOf(err) === 'auth/network-request-failed' ? 'network' : 'invalid'); });
    return () => { live = false; };
  }, [code, attempt]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email) return;
    if (next.length < PASSWORD_MIN) { setError(t('resetTooShort', { n: PASSWORD_MIN })); return; }
    if (isTemporaryPassword(next)) { setError(t('resetNotTemporary')); return; }
    if (isEasyToGuess(next, email)) { setError(t('resetEasy')); return; }
    if (next !== again) { setError(t('resetMismatch')); return; }
    setBusy(true);
    try {
      await confirmPasswordReset(auth, code, next);
    } catch (err) {
      const why = errorCodeOf(err);
      if (why === 'auth/expired-action-code' || why === 'auth/invalid-action-code') setState('invalid');
      else setError(why === 'auth/weak-password' || why === 'auth/password-does-not-meet-requirements' ? t('resetTooShort', { n: PASSWORD_MIN })
        : why === 'auth/network-request-failed' ? t('errorNetwork') : t('resetFailed'));
      setBusy(false);
      return;
    }
    // Saved. From here on nothing may suggest otherwise.
    try {
      await keepSession(readKeep());
      const { user } = await signInWithEmailAndPassword(auth, email, next);
      setMustChangePassword(false);
      markActive();
      if (user.emailVerified) await reportPasswordChange(user, locale);
      else await sendConfirmLink(user, locale).catch(() => {});
      onSignedIn();
    } catch {
      onSignIn(email);
    }
  };

  if (state === 'checking') return <p className={styles.notice} role="status">{t('resetChecking')}</p>;
  if (state !== 'ready') return (
    <div className={styles.confirm}>
      <h2 className={styles.confirmTitle}>{t('resetTitle')}</h2>
      <p className={styles.notice} role="alert">{state === 'network' ? t('errorNetwork') : t('resetInvalid')}</p>
      <button type="button" className={'btn-primary ' + styles.submitBtn}
        onClick={state === 'network' ? () => { setState('checking'); setAttempt(a => a + 1); } : onAskAgain}>
        {state === 'network' ? t('resetRetry') : t('resetAskAgain')}
      </button>
    </div>
  );

  return (
    <form onSubmit={submit} className={styles.form} noValidate>
      <div>
        <h2 className={styles.confirmTitle}>{t('resetTitle')}</h2>
        <p className={styles.confirmText}>{t.rich('resetText', { email: () => <bdi className={styles.address}>{email}</bdi> })}</p>
      </div>
      {error && <p className={styles.errorBox} role="alert">{error}</p>}
      {/* For password managers: which account the new password belongs to. */}
      <input type="email" value={email ?? ''} readOnly autoComplete="username" hidden />
      <div className={styles.field}>
        <label className="form-label" htmlFor="reset-new">{t('resetNew')}</label>
        <PasswordInput id="reset-new" className="form-input" value={next} onChange={e => setNext(e.target.value)} required
          minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" aria-describedby="reset-hint" />
        <p id="reset-hint" className={styles.fieldHint}>{t('resetHint', { n: PASSWORD_MIN })}</p>
      </div>
      <div className={styles.field}>
        <label className="form-label" htmlFor="reset-again">{t('resetAgain')}</label>
        <PasswordInput id="reset-again" className="form-input" value={again} onChange={e => setAgain(e.target.value)} required
          minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" />
      </div>
      <button type="submit" className={'btn-primary ' + styles.submitBtn} disabled={busy}>
        {busy ? <span className={styles.spinner} /> : t('resetSubmit')}
      </button>
    </form>
  );
}
