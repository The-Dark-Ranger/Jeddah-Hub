'use client';

/* Overview: what this member has asked for and where it stands (joining or
 * leaving an initiative, proposals, activities, posts sent for review), so
 * nobody has to open four pages to find out. Waiting ones always show;
 * decided ones for a month. Nothing sent: no panel. */
import { useEffect, useState } from 'react';
import { collection, getDocs, query, where, type DocumentData } from 'firebase/firestore';
import { useLocale, useTranslations } from 'next-intl';
import { db } from '@/lib/firebase';
import { Link } from '@/i18n/routing';
import { intlLocale } from '@/lib/dates';
import DashIcon, { type DashIconName } from '@/components/dashboard/DashIcon';
import styles from './DashboardHome.module.css';

type State = 'pending' | 'approved' | 'declined';
interface Row { key: string; kind: string; title: string; state: State; at: string; href: string; icon: DashIconName }

const MONTH_MS = 30 * 86_400_000;
const MAX_ROWS = 6;

const stateOf = (status: unknown): State | null =>
  status === 'pending' || status === 'pending_review' ? 'pending'
    : status === 'approved' ? 'approved'
    : status === 'declined' || status === 'rejected' ? 'declined' : null;

export default function MyRequestsPanel({ uid, titleOf }: { uid: string; titleOf: (initiativeId: string) => string }) {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const [docs, setDocs] = useState<{ source: Source; id: string; data: DocumentData }[]>([]);
  const [now] = useState(() => Date.now());

  useEffect(() => {
    let live = true;
    // Each on its own: one that can't be read leaves the others standing.
    void Promise.all(SOURCES.map(source =>
      getDocs(query(collection(db, source.collection), where(source.owner, '==', uid)))
        .then(s => s.docs.map(d => ({ source, id: d.id, data: d.data() })))
        .catch(err => { console.error('[overview] could not load', source.collection, err); return []; }),
    )).then(all => { if (live) setDocs(all.flat()); });
    return () => { live = false; };
  }, [uid]);

  const rows = docs.flatMap(({ source, id, data }): Row[] => {
    // A post a reviewer sent back is a draft again, with the day it came back.
    const returned = data.status === 'draft' && typeof data.returnedAt === 'string';
    const state = returned ? 'declined' : stateOf(data.status);
    const at = String((returned && data.returnedAt) || data.reviewedAt || data.requestedAt || data.updatedAt || data.createdAt || '');
    if (!state || (state !== 'pending' && now - (Date.parse(at) || 0) > MONTH_MS)) return [];
    // A published post is news, not a request; only its review shows here.
    const title = String(data.title || data.activityTitle || data.payload?.title || '')
      || titleOf(String(data.initiativeId ?? '')) || String(data.initiativeTitle ?? '');
    return title ? [{ key: source.collection + id, kind: t(source.label), title, state, at, href: source.href, icon: source.icon }] : [];
  }).sort((a, b) => Number(b.state === 'pending') - Number(a.state === 'pending') || b.at.localeCompare(a.at)).slice(0, MAX_ROWS);

  if (rows.length === 0) return null;
  const labels: Record<State, string> = { pending: t('proposalPending'), approved: t('proposalApproved'), declined: t('proposalDeclined') };
  return (
    <section className={styles.panel} aria-labelledby="my-requests">
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle} id="my-requests">{t('myRequestsTitle')}</h2>
      </div>
      <ul className={styles.waitList}>
        {rows.map(r => (
          <li key={r.key}>
            <Link href={r.href} className={styles.waitItem}>
              <span className={styles.waitIcon}><DashIcon name={r.icon} /></span>
              <span className={styles.liveText}>
                <span className={styles.liveTitle}><bdi>{r.title}</bdi></span>
                <span className={styles.liveMeta}>
                  {r.kind}{Date.parse(r.at) ? ` · ${new Date(r.at).toLocaleDateString(intlLocale(locale), { month: 'short', day: 'numeric' })}` : ''}
                </span>
              </span>
              <span className={styles.requestState} data-state={r.state}>{r.icon === 'pen' && r.state === 'declined' ? t('requestReturned') : labels[r.state]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Source { collection: string; owner: string; label: string; href: string; icon: DashIconName }
const SOURCES: Source[] = [
  { collection: 'join_requests', owner: 'userId', label: 'requestJoin', href: '/dashboard/shaper/initiatives', icon: 'people' },
  { collection: 'leave_requests', owner: 'userId', label: 'requestLeave', href: '/dashboard/shaper/initiatives', icon: 'people' },
  { collection: 'initiative_requests', owner: 'proposedBy', label: 'requestInitiative', href: '/dashboard/shaper/initiatives', icon: 'folder' },
  { collection: 'activity_change_requests', owner: 'proposedBy', label: 'requestActivity', href: '/dashboard/shaper/activities', icon: 'ticket' },
  { collection: 'blogs', owner: 'authorId', label: 'requestPost', href: '/dashboard/shaper/blogs', icon: 'pen' },
];
