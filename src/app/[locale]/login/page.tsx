'use client';

/* Member login: email/password with bot checks (honeypot, minimum fill time,
 * reCAPTCHA, BotID), a growing wait after each failure, a lockout in the
 * browser and a limit on the server, and a choice not to stay signed in on
 * a shared device. Someone whose email address isn't confirmed yet gets the
 * link to confirm it here, and nothing else until they do. A forgotten
 * password is replaced here too, through an emailed link. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { applyActionCode, signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { Link, useRouter } from '@/i18n/routing';
import PasswordInput from '@/components/PasswordInput';
import { useLocale, useTranslations } from 'next-intl';
import { getRecaptchaToken, recaptchaConfigured, preloadRecaptcha } from '@/lib/recaptcha';
import { PASSWORD_FORM_HREF, setMustChangePassword } from '@/lib/passwordForm';
import ThemeLogo from '@/components/ThemeLogo';
import { isTemporaryPassword } from '@/lib/memberAccounts';
import Honeypot from '@/components/Honeypot';
import { markActive, readKeep, takeSignOutReason, type SignOutReason } from '@/lib/sessionPolicy';
import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';
import { EMAIL_RE, errorCodeOf, keepSession, sendConfirmLink } from './signIn';
import styles from './Login.module.css';

/* Bot/brute-force deterrents on top of reCAPTCHA and Firebase's own
 * per-account/IP throttling:
 *  - a hidden "website" field people never see; anything that fills it is a bot
 *  - a submission faster than a person can type is refused
 *  - email/password are validated (format, length) before anything is sent
 *  - each failed attempt makes the next one wait: 1, 2, 4, then 8 seconds
 *  - after 5 failed attempts the form locks, 30s doubling up to 15 min
 *    (kept in localStorage so a reload doesn't reset it)
 *  - the server checks the hidden field, the fill time and reCAPTCHA, then
 *    slows down repeated attempts and allows 10 per account and network every 15
 *    minutes and 60 per network an hour (api/verify-recaptcha), which
 *    clearing storage can't reset. Firebase throttles the password check
 *    itself. */
const MAX_FAILS = 5;
const LOCK_BASE_MS = 30_000;
const LOCK_MAX_MS = 15 * 60_000;
const MIN_FILL_MS = 1500;
const LOCK_KEY = 'jh-login-lock';
/** Seconds between "Send the link again" presses. */
const RESEND_WAIT_S = 60;

type LockState = { fails: number; until: number };
function readLock(): LockState {
  try {
    const v = JSON.parse(localStorage.getItem(LOCK_KEY) || '{}');
    return { fails: Number(v.fails) || 0, until: Number(v.until) || 0 };
  } catch { return { fails: 0, until: 0 }; }
}
function writeLock(s: LockState) {
  try { localStorage.setItem(LOCK_KEY, JSON.stringify(s)); } catch { /* storage blocked */ }
}

/** When the next attempt may be made after `fails` failures in a row. */
function nextAllowed(fails: number): number {
  if (fails <= 0) return 0;
  if (fails < MAX_FAILS) return Date.now() + 1000 * 2 ** (fails - 1);
  return Date.now() + Math.min(LOCK_BASE_MS * 2 ** (fails - MAX_FAILS), LOCK_MAX_MS);
}

/** The device's remembered choice never changes behind the page's back. */
const noSubscribe = () => () => {};

/** What happened to a confirmation link opened on this page. */
type LinkState = 'checking' | 'confirmed' | 'invalid' | 'network';

export default function LoginPage() {
  const { user, pendingEmail, loading: authLoading, logout } = useAuth();
  const locale = useLocale();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  // Counted from when the page started opening: on a slow phone the form can
  // be filled long before it becomes interactive, and that isn't a bot.
  const [openedAt] = useState(() => performance.timeOrigin);
  // "Keep me signed in": what this device chose last time, read in the
  // browser only (the server renders it ticked and can't see storage),
  // until the member changes it here.
  const storedKeep = useSyncExternalStore(noSubscribe, readKeep, () => true);
  const [keepChoice, setKeepChoice] = useState<boolean | null>(null);
  const keepSignedIn = keepChoice ?? storedKeep;
  const [capsLock, setCapsLock] = useState(false);
  // Seconds left before the next attempt is allowed (after a failure).
  const [waitLeft, setWaitLeft] = useState(0);
  const [endedReason, setEndedReason] = useState<SignOutReason | null>(null);
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  // The card's content: signing in, asking for a reset link, or (from that
  // link's one-time code) choosing a new password.
  const [forgot, setForgot] = useState(false);
  const [resetCode, setResetCode] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const router = useRouter();
  const t = useTranslations('LoginPage');
  const tCommon = useTranslations('Common');

  // Already signed in: straight to the dashboard instead of a second sign-in.
  // Not while this page is signing someone in: it sends them on itself.
  const signingIn = useRef(false);
  useEffect(() => {
    if (!authLoading && user && !signingIn.current) router.replace('/dashboard');
  }, [authLoading, user, router]);

  // Why the last session ended (idle, too old, ended elsewhere), shown once.
  // Looked at again shortly after: when a session is ended elsewhere,
  // Firebase signs out a moment before the reason is noted.
  useEffect(() => {
    const read = () => { const r = takeSignOutReason(); if (r) setEndedReason(r); };
    read();
    const id = setTimeout(read, 1500);
    return () => clearTimeout(id);
  }, []);

  // A confirmation link from the email opens this page with Firebase's
  // one-time code. Signed in on this browser: straight on to the dashboard.
  // Opened elsewhere (say, on a phone): confirmed, and asked to sign in.
  const [linkState, setLinkState] = useState<LinkState | null>(null);
  useEffect(() => {
    // A reset link has them after the # (never sent to a server).
    const params = new URLSearchParams(window.location.hash.includes('oobCode=') ? window.location.hash.slice(1) : window.location.search);
    const code = params.get('oobCode');
    const mode = params.get('mode');
    if ((mode !== 'verifyEmail' && mode !== 'resetPassword') || !code) return;
    // The code works once: keep it out of the address bar and the history.
    const linkUrl = window.location.href;
    window.history.replaceState(null, '', window.location.pathname);
    if (mode === 'resetPassword') {
      // Whoever is signed in here stays put until the password is saved.
      signingIn.current = true;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to the link in the address
      setResetCode(code);
      return;
    }
    setLinkState('checking');
    applyActionCode(auth, code)
      .then(async () => {
        await auth.authStateReady();
        const current = auth.currentUser;
        if (!current) { setLinkState('confirmed'); return; }
        await current.reload().catch(() => {});
        await current.getIdToken(true).catch(() => {});
        window.location.reload();
      })
      .catch(err => {
        // No connection is not a used link: put the link back, so reloading
        // the page tries it again.
        if ((err as { code?: string } | null)?.code === 'auth/network-request-failed') {
          window.history.replaceState(null, '', linkUrl);
          setLinkState('network');
        } else {
          setLinkState('invalid');
        }
      });
  }, []);

  // A reset link pasted into a tab already on this page only changes what
  // follows the #, which doesn't reload it: do so, to read the link.
  useEffect(() => {
    const onHash = () => { if (window.location.hash.includes('oobCode=')) window.location.reload(); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Counts down the wait after a failed attempt (and a lockout left from before).
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      setWaitLeft(Math.max(0, Math.ceil((readLock().until - Date.now()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, []);

  /** Opened the link? Then straight in; the token is refreshed so the
   *  database sees the confirmed address. */
  const confirmDone = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setConfirmBusy(true);
    setConfirmNote('');
    try {
      await current.reload();
      if (current.emailVerified) {
        await current.getIdToken(true);
        window.location.reload(); // signed in afresh, confirmed: on to the dashboard
        return;
      }
      setConfirmNote(t('confirmNotYet'));
    } catch {
      setConfirmNote(t('errorNetwork'));
    }
    setConfirmBusy(false);
  };

  const resendLink = async () => {
    const current = auth.currentUser;
    if (!current || Date.now() < resendAt) return;
    setResendAt(Date.now() + RESEND_WAIT_S * 1000);
    setConfirmNote('');
    try {
      await sendConfirmLink(current, locale);
      setConfirmNote(t('confirmSent'));
    } catch (err) {
      setConfirmNote(errorCodeOf(err) === 'auth/too-many-requests' ? t('errorTooMany') : t('errorGeneral'));
    }
  };

  const onPasswordKey = (e: React.KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const lock = readLock();
    if (lock.until > Date.now()) {
      const seconds = Math.ceil((lock.until - Date.now()) / 1000);
      setError(lock.fails >= MAX_FAILS ? t('errorLocked', { seconds }) : t('errorWait', { seconds }));
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    // A filled honeypot or an instant submit: fail quietly, like a wrong password.
    if (honeypot || Date.now() - openedAt < MIN_FILL_MS) {
      setError(t('errorInvalid'));
      return;
    }
    if (cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) {
      setError(t('errorEmailFormat'));
      return;
    }
    if (password.length < 6 || password.length > 128) {
      setError(t('errorInvalid'));
      return;
    }

    setLoading(true);
    const recordFailure = () => {
      const fails = readLock().fails + 1;
      writeLock({ fails, until: nextAllowed(fails) });
    };

    try {
      const token = await getRecaptchaToken('login');
      if (!token && recaptchaConfigured()) {
        setError(tCommon('checkBlocked'));
        setLoading(false);
        return;
      }
      const verify = await fetch('/api/verify-recaptcha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The hidden field and the fill time go too: the server checks them again.
        body: JSON.stringify({ token, action: 'login', email: cleanEmail, website: honeypot, elapsedMs: Date.now() - openedAt }),
      });
      if (!verify.ok) {
        setError(verify.status === 429 ? t('errorTooMany') : t('errorGeneral'));
        setLoading(false);
        return;
      }

      // On a shared computer the session ends when the browser closes.
      await keepSession(keepSignedIn);
      signingIn.current = true;
      const cred    = await signInWithEmailAndPassword(auth, cleanEmail, password);
      writeLock({ fails: 0, until: 0 });
      markActive();
      // Not confirmed yet: send the link and stay here (the panel below).
      if (!cred.user.emailVerified) {
        signingIn.current = false;
        setPassword('');
        setResendAt(Date.now() + RESEND_WAIT_S * 1000);
        await sendConfirmLink(cred.user, locale).catch(err => {
          // Say so, rather than leave them waiting for an email that isn't coming.
          setResendAt(0);
          setConfirmNote(errorCodeOf(err) === 'auth/too-many-requests' ? t('errorTooMany') : t('errorGeneral'));
        });
        setLoading(false);
        return;
      }
      // Remember on this device that the temporary password was used, so
      // the dashboard asks the member to change it until they have.
      setMustChangePassword(isTemporaryPassword(password));
      // Everyone starts on the Overview, which lists what is waiting for
      // them; a one-time password must be replaced first.
      router.push(isTemporaryPassword(password) ? PASSWORD_FORM_HREF : '/dashboard');
    } catch (err) {
      signingIn.current = false;
      // A failed password doesn't stay on screen.
      setPassword('');
      const code = errorCodeOf(err);
      // A disabled account answers like a wrong password, so the page never
      // tells anyone which addresses have an account.
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential' || code === 'auth/wrong-password'
          || code === 'auth/invalid-email' || code === 'auth/user-disabled') {
        recordFailure();
        setError(t('errorInvalid'));
      } else if (code === 'auth/password-does-not-meet-requirements') {
        // An older, too-short password: the reset link replaces it.
        setError(t('errorPasswordRenew'));
      } else if (code === 'auth/too-many-requests') {
        setError(t('errorTooMany'));
      } else if (code === 'auth/network-request-failed') {
        setError(t('errorNetwork'));
      } else {
        setError(t('errorGeneral'));
      }
    }
    setLoading(false);
  };

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.header}>
          <ThemeLogo className={styles.logo} priority />
          <h1 className={styles.title}>{t('title')}</h1>
          <p className={styles.subtitle}>{t('subtitle')}</p>
        </div>

        {endedReason && !pendingEmail && !linkState && !forgot && !resetCode && (
          <p className={styles.notice} role="status">{t(`ended_${endedReason}`)}</p>
        )}
        {linkState && <p className={styles.notice} role="status">{t(`link_${linkState}`)}</p>}

        {resetCode ? (
          <ResetPassword
            code={resetCode}
            onSignedIn={() => { window.location.reload(); }}
            onAskAgain={() => { signingIn.current = false; setResetCode(null); setForgot(true); }}
            onSignIn={address => { signingIn.current = false; setResetCode(null); setEmail(address); setResetDone(true); }}
          />
        ) : pendingEmail ? (
          <div className={styles.confirm} role="region" aria-labelledby="confirm-title">
            <h2 id="confirm-title" className={styles.confirmTitle}>{t('confirmTitle')}</h2>
            <p className={styles.confirmText}>{t('confirmText', { email: pendingEmail })}</p>
            {confirmNote && <p className={styles.notice} role="status">{confirmNote}</p>}
            <button type="button" className={'btn-primary ' + styles.submitBtn} onClick={confirmDone} disabled={confirmBusy}>
              {confirmBusy ? <span className={styles.spinner} /> : t('confirmDone')}
            </button>
            <button type="button" className={'btn-ghost ' + styles.confirmBtn} onClick={resendLink} disabled={now < resendAt}>
              {now < resendAt ? t('confirmResendIn', { seconds: Math.ceil((resendAt - now) / 1000) }) : t('confirmResend')}
            </button>
            <button type="button" className={styles.linkBtn} onClick={() => void logout()}>{t('confirmSignOut')}</button>
          </div>
        ) : forgot ? (
          <ForgotPassword initialEmail={email} onBack={() => setForgot(false)} />
        ) : (<>
        {resetDone && <p className={styles.notice} role="status">{t('resetDone')}</p>}
        {error && (
          <div className={styles.errorBox} role="alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10"/>
              <line x1="15" y1="9" x2="9" y2="15"/>
              <line x1="9" y1="9" x2="15" y2="15"/>
            </svg>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} onFocus={preloadRecaptcha} className={styles.form}>
          <Honeypot id="login-website" value={honeypot} onChange={setHoneypot} />
          <div className={styles.field}>
            <label className="form-label" htmlFor="login-email">{t('email')}</label>
            <input
              id="login-email"
              type="email"
              className="form-input"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder={t('emailPlaceholder')}
              required
              maxLength={254}
              autoComplete="email"
            />
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className="form-label" htmlFor="login-password">{t('password')}</label>
              <button type="button" className={styles.forgotLink} onClick={() => { setError(''); setForgot(true); }}>{t('forgotLink')}</button>
            </div>
            <PasswordInput
              id="login-password"
              className="form-input"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              required
              minLength={6}
              maxLength={128}
              autoComplete="current-password"
              onKeyDown={onPasswordKey}
              onKeyUp={onPasswordKey}
              aria-describedby={capsLock ? 'login-caps' : undefined}
            />
            {capsLock && <p id="login-caps" className={styles.capsNote} role="status">{t('capsLockOn')}</p>}
          </div>

          <label className={styles.keepRow}>
            <input type="checkbox" checked={keepSignedIn} onChange={e => setKeepChoice(e.target.checked)} />
            <span>
              {t('keepSignedIn')}
              <span className={styles.keepHint}>{t('keepSignedInHint')}</span>
            </span>
          </label>

          <button type="submit" className={'btn-primary ' + styles.submitBtn} disabled={loading || waitLeft > 0}>
            {loading ? <span className={styles.spinner} /> : waitLeft > 0 ? t('waitButton', { seconds: waitLeft }) : t('signIn')}
          </button>
        </form>
        <p className={styles.notMember}>{t('notMember')} <Link href="/become-a-shaper">{t('notMemberLink')}</Link></p>
        </>)}
      </div>
    </main>
  );
}
