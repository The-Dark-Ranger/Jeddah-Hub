'use client';

/* Overview, for Shapers who are new: the three things that make someone part
 * of the hub (a profile, the Charter, an initiative), each linking to where
 * it's done and ticked once it is. Gone when all three are done, or when the
 * member closes it; remembered on the device. */
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { useCharterStatus } from '@/lib/charterSignature';
import type { UserProfile } from '@/lib/auth';
import styles from './GettingStarted.module.css';

const key = (uid: string) => `jh-started:${uid}`;
export function gettingStartedDone(uid: string): boolean {
  try { return localStorage.getItem(key(uid)) === '1'; } catch { return false; }
}
function remember(uid: string) {
  try { localStorage.setItem(key(uid), '1'); } catch { /* storage blocked */ }
}

/** `onInitiative`: whether they're on a team; null while that's loading. */
export default function GettingStarted({ user, onInitiative, onDone }: { user: UserProfile; onInitiative: boolean | null; onDone: () => void }) {
  const t = useTranslations('Dashboard');
  const charter = useCharterStatus(user.uid);
  const [closed, setClosed] = useState(false);
  const loading = charter.loading || onInitiative === null;

  const steps = [
    { done: !!(user.displayName && user.photoURL && (user.bio || user.bioAr)), title: t('startProfile'), text: t('startProfileText'), href: '/dashboard/shaper/profile' },
    // Couldn't check: never ask someone to sign what they may have signed.
    { done: !!charter.signature || charter.failed, title: t('startCharter'), text: t('startCharterText'), href: '/dashboard/shaper/charter' },
    { done: !!onInitiative, title: t('startInitiative'), text: t('startInitiativeText'), href: '/dashboard/shaper/initiatives' },
  ];
  const done = steps.filter(s => s.done).length;
  const finished = !loading && done === steps.length;
  useEffect(() => {
    if (!finished || charter.failed) return;
    remember(user.uid);
    onDone();
  }, [finished, charter.failed, user.uid, onDone]);

  if (closed || finished) return null;
  return (
    <section className={styles.panel} aria-labelledby="getting-started" aria-busy={loading}>
      <div className={styles.head}>
        <div>
          <h2 id="getting-started">{t('startTitle')}</h2>
          <p>{loading ? '\u00a0' : t('startProgress', { done, total: steps.length })}</p>
        </div>
        <button type="button" onClick={() => { remember(user.uid); setClosed(true); onDone(); }}>{t('startHide')}</button>
      </div>
      <ol>
        {steps.map(s => (
          <li key={s.href} data-done={!loading && s.done}>
            <Link href={s.href}>
              <span className={styles.mark} aria-hidden="true">
                {!loading && s.done && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
              </span>
              <span className={styles.text}>
                <strong>{s.title}{!loading && s.done && <span className="sr-only"> ({t('startStepDone')})</span>}</strong>
                <span>{s.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
