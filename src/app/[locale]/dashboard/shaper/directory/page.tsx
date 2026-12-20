'use client';

/* Dashboard > Member Directory: who is in the hub, what they work on and how
 * to reach them. Reads only the public profiles (never an email address) and
 * the initiatives' teams, so it shows nothing Who We Are and the initiative
 * pages don't, but searchable by name, role, initiative and bio.
 *
 * A banner counts the hub at a glance; each member is a card in their role's
 * colour, and opens into a profile window with their whole bio, teams and
 * links. */
import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { useLocale, useTranslations } from 'next-intl';
import { db } from '@/lib/firebase';
import { Link } from '@/i18n/routing';
import ModalPortal from '@/components/ModalPortal';
import DashSearch, { matchesQuery } from '@/components/dashboard/DashSearch';
import DashSkeleton from '@/components/dashboard/DashSkeleton';
import LoadFailed from '@/components/dashboard/LoadFailed';
import { teamRoleLabel } from '@/components/dashboard/TeamRoleSelect';
import { useDialog } from '@/components/dashboard/useDialog';
import { normalizeRole } from '@/lib/role';
import { roleStyle } from '@/lib/roleColors';
import { useRoleLabel } from '@/lib/roleLabel';
import { safeExternalUrl, safePhotoUrl, sizedPhoto } from '@/lib/sanitize';
import { initiativePath } from '@/lib/slug';
import { errorCode, isLeadRole, memberId, type MemberEntry } from '@/lib/types';
import styles from './Directory.module.css';

interface Profile {
  id: string; displayName?: string; displayNameAr?: string; photoURL?: string; role?: string; hidden?: boolean;
  bio?: string; bioAr?: string; linkedin?: string; twitter?: string; instagram?: string;
}
interface Team { id: string; title: string; titleAr?: string; slug?: string; type?: string; status?: string; members?: MemberEntry[] }
type OnTeam = { team: Team; role?: string };

const CURATORSHIP = ['curator', 'vice_curator', 'impact_officer'];
/** Curatorship first, then Shapers, then alumni; by name within each. */
const RANK = [...CURATORSHIP, 'shaper', 'alumni'];
const FILTERS = ['all', 'curatorship', 'shaper', 'alumni'] as const;
type Filter = typeof FILTERS[number];
type Sort = 'role' | 'name' | 'teams';

const SOCIAL_ICONS = {
  LinkedIn: 'M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45z',
  X: 'M18.24 2.25h3.31l-7.23 8.26 8.5 11.24H16.17l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25H8.08l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z',
  Instagram: 'M12 7.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6zm0 7.9a3.1 3.1 0 1 1 0-6.2 3.1 3.1 0 0 1 0 6.2zM17.3 5.6a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM12 3.6c2.7 0 3.1 0 4.1.06 2.8.13 4.1 1.45 4.2 4.2.05 1.07.06 1.4.06 4.14s0 3.07-.06 4.14c-.13 2.74-1.43 4.07-4.2 4.2-1.07.05-1.4.06-4.1.06s-3.07 0-4.14-.06c-2.78-.13-4.07-1.47-4.2-4.2C3.6 15.07 3.6 14.74 3.6 12s0-3.07.06-4.14c.13-2.75 1.43-4.07 4.2-4.2C8.93 3.6 9.27 3.6 12 3.6z',
} as const;
type SocialLabel = keyof typeof SOCIAL_ICONS;

function SocialLinks({ p, name, large }: { p: Profile; name: string; large?: boolean }) {
  const links = ([['LinkedIn', p.linkedin], ['X', p.twitter], ['Instagram', p.instagram]] as [SocialLabel, string | undefined][])
    .flatMap(([label, url]) => { const href = safeExternalUrl(url); return href ? [{ label, href }] : []; });
  if (!links.length) return null;
  return (
    <div className={large ? styles.socialLarge : styles.social}>
      {links.map(l => (
        <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer" aria-label={`${l.label}: ${name}`} title={l.label}>
          <svg width={large ? 18 : 16} height={large ? 18 : 16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={SOCIAL_ICONS[l.label]} /></svg>
          {large && <span>{l.label}</span>}
        </a>
      ))}
    </div>
  );
}

function Avatar({ p, name, size }: { p: Profile; name: string; size: 'card' | 'large' }) {
  const photo = safePhotoUrl(p.photoURL ?? '');
  const cls = size === 'large' ? styles.avatarLarge : styles.avatar;
  return photo
    ? <img src={sizedPhoto(photo, size === 'large' ? 384 : 192)} alt="" className={cls} loading="lazy" decoding="async" />
    : <span className={cls} aria-hidden="true">{name.charAt(0).toUpperCase()}</span>;
}

export default function Directory() {
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const roleLabel = useRoleLabel();
  const [people, setPeople] = useState<Profile[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('role');
  const [open, setOpen] = useState<Profile | null>(null);
  const closeProfile = useCallback(() => setOpen(null), []);
  const dialogRef = useDialog(open !== null, closeProfile);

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
  const teamsOf = (p: Profile): OnTeam[] => teams.flatMap(team => {
    const me = team.members?.find(m => memberId(m) === p.id);
    return me ? [{ team, role: typeof me === 'object' ? me.role : undefined }] : [];
  });
  const inFilter = (p: Profile, f: Filter) => {
    const role = normalizeRole(p.role);
    return f === 'all' || (f === 'curatorship' ? CURATORSHIP.includes(role) : role === f);
  };
  const labels: Record<Filter, string> = { all: t('filterAll'), curatorship: t('filterTeam'), shaper: t('directoryShapers'), alumni: t('directoryAlumni') };
  const byName = (a: Profile, b: Profile) => nameOf(a).localeCompare(nameOf(b), locale);
  const sorters: Record<Sort, (a: Profile, b: Profile) => number> = {
    role: (a, b) => RANK.indexOf(normalizeRole(a.role)) - RANK.indexOf(normalizeRole(b.role)) || byName(a, b),
    name: byName,
    teams: (a, b) => teamsOf(b).length - teamsOf(a).length || byName(a, b),
  };

  const found = people
    .filter(p => matchesQuery(search, p.displayName, p.displayNameAr, roleLabel(p.role), p.bio, p.bioAr,
      ...teamsOf(p).flatMap(({ team }) => [team.title, team.titleAr])));
  const shown = found.filter(p => inFilter(p, filter)).sort(sorters[sort]);
  const count = (f: Filter) => people.filter(p => inFilter(p, f)).length;
  const onTeams = new Set(teams.flatMap(team => (team.members ?? []).map(memberId))).size;

  const teamChips = (on: OnTeam[], limit?: number) => (
    <ul className={styles.teams} aria-label={t('initiatives')}>
      {on.slice(0, limit).map(({ team, role }) => (
        <li key={team.id}>
          <Link href={initiativePath(team)} className={isLeadRole(role) ? styles.teamLead : undefined}>
            {isLeadRole(role) && <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></svg>}
            <bdi>{(ar && team.titleAr) || team.title}</bdi>{isLeadRole(role) ? `\u00a0· ${teamRoleLabel(t, role)}` : ''}
          </Link>
        </li>
      ))}
      {limit !== undefined && on.length > limit && <li className={styles.more}>+{on.length - limit}</li>}
    </ul>
  );

  const openName = open ? nameOf(open) : '';
  const openTeams = open ? teamsOf(open) : [];

  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <span className={styles.heroRing1} aria-hidden="true" />
        <span className={styles.heroRing2} aria-hidden="true" />
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>{t('directoryEyebrow')}</p>
          <h1 className={styles.title}>{t('directoryTitle')}</h1>
          <p className={styles.subtitle}>{t('directorySubtitle')}</p>
        </div>
        <dl className={styles.stats}>
          <div><dt>{t('directoryStatMembers')}</dt><dd>{people.length}</dd></div>
          <div><dt>{t('filterTeam')}</dt><dd>{count('curatorship')}</dd></div>
          <div><dt>{t('directoryShapers')}</dt><dd>{count('shaper')}</dd></div>
          <div><dt>{t('directoryStatOnTeams')}</dt><dd>{onTeams}</dd></div>
        </dl>
        <div className={styles.faces} aria-hidden="true">
          {people.filter(p => safePhotoUrl(p.photoURL ?? '')).slice(0, 6).map(p => (
            <img key={p.id} src={sizedPhoto(safePhotoUrl(p.photoURL ?? ''), 96)} alt="" loading="lazy" decoding="async" />
          ))}
        </div>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.searchWrap}>
          <DashSearch value={search} onChange={setSearch} placeholder={t('directorySearchPh')} resultLabel={t('resultsCount', { count: shown.length })} />
        </div>
        <label className={styles.sort}>
          <span>{t('directorySortBy')}</span>
          <select value={sort} onChange={e => setSort(e.target.value as Sort)}>
            <option value="role">{t('directorySortRole')}</option>
            <option value="name">{t('directorySortName')}</option>
            <option value="teams">{t('directorySortTeams')}</option>
          </select>
        </label>
      </div>
      <div className={styles.filters}>
        {FILTERS.map(f => (
          <button key={f} type="button" className={styles.filter} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {labels[f]} <span>{found.filter(p => inFilter(p, f)).length}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className={styles.empty}>
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
          <p>{t('noMatches')}</p>
          {(search || filter !== 'all') && <button type="button" className={styles.reset} onClick={() => { setSearch(''); setFilter('all'); }}>{t('directoryReset')}</button>}
        </div>
      ) : (
        <ul className={styles.grid}>
          {shown.map((p, i) => {
            const name = nameOf(p);
            const on = teamsOf(p);
            return (
              <li key={p.id} className={styles.card} style={{ ...roleStyle(p.role), '--i': Math.min(i, 12) } as React.CSSProperties}>
                <div className={styles.band} aria-hidden="true" />
                <div className={styles.head}>
                  <Avatar p={p} name={name} size="card" />
                  <span className={styles.role}>{roleLabel(p.role)}</span>
                </div>
                <h2 className={styles.name}><bdi>{name}</bdi></h2>
                {bioOf(p) ? <p className={styles.bio} dir="auto">{bioOf(p)}</p> : <p className={styles.bioEmpty}>{t('directoryNoBio')}</p>}
                {on.length > 0 && teamChips(on, 3)}
                <div className={styles.foot}>
                  <SocialLinks p={p} name={name} />
                  <button type="button" className={styles.viewBtn} onClick={() => setOpen(p)} aria-haspopup="dialog"
                    aria-label={`${t('directoryViewProfile')}: ${name}`}>
                    {t('directoryViewProfile')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <ModalPortal>
          <div className={styles.overlay} onClick={closeProfile}>
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="directory-profile-name" tabIndex={-1}
              className={styles.profile} style={roleStyle(open.role)} onClick={e => e.stopPropagation()}>
              <div className={styles.profileBand} aria-hidden="true" />
              <button type="button" className={styles.profileClose} onClick={closeProfile} aria-label={t('closeModal')}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
              </button>
              <div className={styles.profileHead}>
                <Avatar p={open} name={openName} size="large" />
                <div>
                  <h2 id="directory-profile-name" className={styles.profileName}><bdi>{openName}</bdi></h2>
                  {ar ? open.displayName && open.displayName !== openName && <p className={styles.altName}>{open.displayName}</p>
                    : open.displayNameAr && <p className={styles.altName} dir="rtl" lang="ar">{open.displayNameAr}</p>}
                  <span className={styles.role}>{roleLabel(open.role)}</span>
                </div>
              </div>
              <div className={styles.profileBody}>
                {bioOf(open) && <p className={styles.profileBio} dir="auto">{bioOf(open)}</p>}
                {openTeams.length > 0 && (
                  <section>
                    <h3 className={styles.profileLabel}>{t('initiatives')} · {openTeams.length}</h3>
                    {teamChips(openTeams)}
                  </section>
                )}
                <SocialLinks p={open} name={openName} large />
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
