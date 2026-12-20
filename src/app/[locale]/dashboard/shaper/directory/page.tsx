'use client';

/* Dashboard > Member Directory: who is in the hub, what they work on and how
 * to reach them. Reads only the public profiles (never an email address) and
 * the initiatives' teams, so it shows nothing Who We Are and the initiative
 * pages don't, but searchable by name, role, initiative and bio. */
import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { useLocale, useTranslations } from 'next-intl';
import { db } from '@/lib/firebase';
import { Link } from '@/i18n/routing';
import DashSearch, { matchesQuery } from '@/components/dashboard/DashSearch';
import DashSkeleton from '@/components/dashboard/DashSkeleton';
import LoadFailed from '@/components/dashboard/LoadFailed';
import { teamRoleLabel } from '@/components/dashboard/TeamRoleSelect';
import { normalizeRole } from '@/lib/role';
import { roleStyle } from '@/lib/roleColors';
import { useRoleLabel } from '@/lib/roleLabel';
import { safeExternalUrl, safePhotoUrl } from '@/lib/sanitize';
import { initiativePath } from '@/lib/slug';
import { errorCode, isLeadRole, memberId, type MemberEntry } from '@/lib/types';
import styles from './Directory.module.css';

interface Profile {
  id: string; displayName?: string; displayNameAr?: string; photoURL?: string; role?: string; hidden?: boolean;
  bio?: string; bioAr?: string; linkedin?: string; twitter?: string; instagram?: string;
}
interface Team { id: string; title: string; titleAr?: string; slug?: string; type?: string; status?: string; members?: MemberEntry[] }

const CURATORSHIP = ['curator', 'vice_curator', 'impact_officer'];
/** Curatorship first, then Shapers, then alumni; by name within each. */
const RANK = [...CURATORSHIP, 'shaper', 'alumni'];
const FILTERS = ['all', 'curatorship', 'shaper', 'alumni'] as const;
type Filter = typeof FILTERS[number];

export default function Directory() {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const roleLabel = useRoleLabel();
  const [people, setPeople] = useState<Profile[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const load = useCallback(() => {
    Promise.all([getDocs(collection(db, 'public_profiles')), getDocs(collection(db, 'initiatives'))])
      .then(([profiles, initiatives]) => {
        setPeople(profiles.docs.map(d => ({ ...d.data(), id: d.id }) as Profile)
          .filter(p => p.displayName && p.hidden !== true && RANK.includes(normalizeRole(p.role))));
        setTeams(initiatives.docs.map(d => ({ ...d.data(), id: d.id }) as Team).filter(i => !i.type && (!i.status || i.status === 'active')));
        setState('ready');
      })
      .catch(err => { console.error('[directory] load failed:', errorCode(err)); setState('failed'); });
  }, []);
  useEffect(load, [load]);

  if (state === 'loading') return <DashSkeleton rows={3} label={t('loading')} />;
  if (state === 'failed') return <LoadFailed onRetry={() => { setState('loading'); load(); }} />;

  const ar = locale === 'ar';
  const nameOf = (p: Profile) => (ar && p.displayNameAr) || p.displayName || '';
  const bioOf = (p: Profile) => (ar && p.bioAr) || p.bio || '';
  const teamsOf = (p: Profile) => teams.flatMap(team => {
    const me = team.members?.find(m => memberId(m) === p.id);
    return me ? [{ team, role: typeof me === 'object' ? me.role : undefined }] : [];
  });
  const inFilter = (p: Profile, f: Filter) => {
    const role = normalizeRole(p.role);
    return f === 'all' || (f === 'curatorship' ? CURATORSHIP.includes(role) : role === f);
  };
  const labels: Record<Filter, string> = { all: t('filterAll'), curatorship: t('filterTeam'), shaper: t('directoryShapers'), alumni: t('directoryAlumni') };

  const found = people
    .filter(p => matchesQuery(search, p.displayName, p.displayNameAr, roleLabel(p.role), p.bio, p.bioAr,
      ...teamsOf(p).flatMap(({ team }) => [team.title, team.titleAr])));
  const shown = found.filter(p => inFilter(p, filter)).sort((a, b) =>
    RANK.indexOf(normalizeRole(a.role)) - RANK.indexOf(normalizeRole(b.role)) || nameOf(a).localeCompare(nameOf(b), locale));

  return (
    <div className={styles.page}>
      <header>
        <h1 className={styles.title}>{t('directoryTitle')}</h1>
        <p className={styles.subtitle}>{t('directorySubtitle')}</p>
      </header>
      <DashSearch value={search} onChange={setSearch} placeholder={t('directorySearchPh')} resultLabel={t('resultsCount', { count: shown.length })} />
      <div className={styles.filters}>
        {FILTERS.map(f => (
          <button key={f} type="button" className={styles.filter} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {labels[f]} <span>{found.filter(p => inFilter(p, f)).length}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className={styles.empty}>{t('noMatches')}</p> : (
        <ul className={styles.grid}>
          {shown.map(p => {
            const links = ([['LinkedIn', p.linkedin], ['X', p.twitter], ['Instagram', p.instagram]] as const)
              .flatMap(([label, url]) => { const href = safeExternalUrl(url); return href ? [{ label, href }] : []; });
            const photo = safePhotoUrl(p.photoURL ?? '');
            const on = teamsOf(p);
            return (
              <li key={p.id} className={styles.card} style={roleStyle(p.role)}>
                <div className={styles.head}>
                  {photo
                    ? <img src={photo} alt="" className={styles.avatar} loading="lazy" />
                    : <span className={styles.avatar} aria-hidden="true">{nameOf(p).charAt(0).toUpperCase()}</span>}
                  <div className={styles.who}>
                    <h2><bdi>{nameOf(p)}</bdi></h2>
                    <span className={styles.role}>{roleLabel(p.role)}</span>
                  </div>
                </div>
                {bioOf(p) && <p className={styles.bio} dir="auto">{bioOf(p)}</p>}
                {on.length > 0 && (
                  <ul className={styles.teams} aria-label={t('initiatives')}>
                    {on.map(({ team, role }) => (
                      <li key={team.id}>
                        <Link href={initiativePath(team)}>
                          <bdi>{(ar && team.titleAr) || team.title}</bdi>{isLeadRole(role) ? `\u00a0· ${teamRoleLabel(t, role)}` : ''}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {links.length > 0 && (
                  <div className={styles.links}>
                    {links.map(l => (
                      <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={`${l.label}: ${nameOf(p)}`}>{l.label}</a>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
