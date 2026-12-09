'use client';

/* Dashboard shell: sign-in guard, the role-based sidebar, the one-time
 * password redirect and the charter banner. On phones and tablets the
 * sidebar is hidden and its pages are in the navbar's menu instead. Rendered by ./layout.tsx,
 * which hands it the dashboard's own messages. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useRouter, Link, usePathname } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { normalizeRole } from '@/lib/role';
import PageTransition from '@/components/PageTransition';
import DefaultPasswordBanner from '@/components/dashboard/DefaultPasswordBanner';
import CharterSignBanner from '@/components/dashboard/CharterSignBanner';
import { SIGNING_ROLES, useCharterStatus } from '@/lib/charterSignature';
import { MUST_CHANGE_PASSWORD_FLAG } from '@/lib/memberAccounts';
import { PASSWORD_FORM_HREF } from '@/lib/passwordForm';
import ThemeLogo from '@/components/ThemeLogo';
import styles from './DashboardLayout.module.css';
import { roleStyle } from '@/lib/roleColors';
import { RoleLabel } from '@/lib/roleLabel';
import DashIcon, { type DashIconName } from '@/components/dashboard/DashIcon';
import { isDashboardPage, publishDashboardMenu } from '@/lib/dashboardMenu';

/** A menu entry: where it goes, its label (Dashboard messages) and icon. */
interface NavItem { href: string; label: string; icon: DashIconName }

/** Each role's menu, in order. Every list starts with the Overview (what is
 * waiting for them) and their own pages, and ends with the Community
 * Charter, which every member should be able to find; Sign Out follows as
 * the last item. Initiative leads who aren't curators also get the Roster. */
function menuFor(role: string, leadsATeam: boolean): { title: string; items: NavItem[] } {
  const isCurator = role === 'curator' || role === 'vice_curator';
  const isImpact  = role === 'impact_officer';
  const isShaper  = role === 'shaper' || role === 'alumni';
  const ownPages: NavItem[] = [
    { href: '/dashboard', label: 'overview', icon: 'grid' },
    { href: '/dashboard/shaper/profile', label: 'myProfile', icon: 'profile' },
    { href: '/dashboard/shaper/my-projects', label: 'profileActiveProjects', icon: 'folder' },
    { href: '/dashboard/shaper/calendar', label: 'calendar', icon: 'calendar' },
    ...(!isCurator && leadsATeam ? [{ href: '/dashboard/curator/roster', label: 'roster', icon: 'people' } as NavItem] : []),
  ];
  const charter: NavItem = { href: '/dashboard/shaper/charter', label: 'communityCharter', icon: 'book' };
  if (isCurator) return { title: 'management', items: [
    ...ownPages,
    { href: '/dashboard/curator/members', label: 'roleAssignments', icon: 'person' },
    { href: '/dashboard/curator/initiatives', label: 'initiatives', icon: 'folder' },
    { href: '/dashboard/curator/roster', label: 'roster', icon: 'people' },
    { href: '/dashboard/curator/blogs', label: 'blogs', icon: 'pen' },
    { href: '/dashboard/curator/messages', label: 'messages', icon: 'mail' },
    { href: '/dashboard/curator/activities', label: 'activitiesTitle', icon: 'calendar' },
    { href: '/dashboard/curator/exports', label: 'exportEmails', icon: 'download' },
    charter,
  ] };
  if (isImpact) return { title: 'impact', items: [
    ...ownPages,
    { href: '/dashboard/curator/initiatives', label: 'initiatives', icon: 'folder' },
    { href: '/dashboard/impact/blogs', label: 'blogs', icon: 'pen' },
    { href: '/dashboard/curator/activities', label: 'activitiesTitle', icon: 'calendar' },
    charter,
  ] };
  if (isShaper) return { title: 'myHub', items: [
    ...ownPages,
    { href: '/dashboard/shaper/activities', label: 'myActivitiesTitle', icon: 'calendar' },
    { href: '/dashboard/shaper/initiatives', label: 'joinInitiatives', icon: 'folder' },
    { href: '/dashboard/shaper/blogs', label: 'writeBlog', icon: 'pen' },
    charter,
  ] };
  // No role yet: their own pages and a blog post.
  return { title: 'myHub', items: [...ownPages, { href: '/dashboard/shaper/blogs', label: 'writeBlog', icon: 'pen' }, charter] };
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router   = useRouter();
  const pathname = usePathname();
  const t        = useTranslations('Dashboard');

  // The Charter reminder sits above every page. Until we know whether it's
  // needed, the page loads invisibly (at most 2.5s), so the banner can't
  // appear later and push everything down.
  const charterStatus = useCharterStatus(user?.uid);
  const [charterWaitOver, setCharterWaitOver] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setCharterWaitOver(true), 2500);
    return () => clearTimeout(id);
  }, []);
  const holdPage = charterStatus.loading && !charterWaitOver
    && SIGNING_ROLES.includes(normalizeRole(user?.role)) && !pathname.startsWith('/dashboard/shaper/charter');

  // Signing out from here goes home, not to the sign-in page the guard
  // below would otherwise send a signed-out visitor to.
  const leavingRef = useRef(false);
  useEffect(() => {
    if (!loading && !user && !leavingRef.current) router.replace('/login');
  }, [loading, user, router]);

  // Signed in with a one-time password: nothing else in the dashboard until
  // they've chosen their own (My Profile → Change password clears the flag).
  useEffect(() => {
    if (loading || !user) return;
    let mustChange = false;
    try { mustChange = sessionStorage.getItem(MUST_CHANGE_PASSWORD_FLAG) === '1'; } catch { /* storage blocked */ }
    if (mustChange && !pathname.startsWith('/dashboard/shaper/profile')) {
      router.replace(PASSWORD_FORM_HREF);
    }
  }, [loading, user, pathname, router]);

  // Initiative leads (Lead or Co-Lead) who aren't curators also get the
  // Roster, scoped there to their own teams.
  const [leadsATeam, setLeadsATeam] = useState(false);
  const uid = user?.uid;
  const curatorRole = ['curator', 'vice_curator'].includes(normalizeRole(user?.role));
  useEffect(() => {
    if (!uid || curatorRole) return;
    let live = true;
    getDocs(query(collection(db, 'initiatives'), where('leads', 'array-contains', uid), limit(1)))
      .then(s => { if (live) setLeadsATeam(!s.empty); })
      .catch(() => {});
    return () => { live = false; };
  }, [uid, curatorRole]);

  const handleLogout = useCallback(async () => {
    leavingRef.current = true;
    await logout();
    router.replace('/');
  }, [logout, router]);

  // The navbar's menu drawer shows these same pages on phones and tablets
  // (the sidebar is hidden there), so hand them over while we're mounted.
  const menuRole = normalizeRole(user?.role);
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return;
    const menu = menuFor(menuRole, leadsATeam);
    publishDashboardMenu({
      title: t(menu.title),
      items: menu.items.map(i => ({ ...i, label: t(i.label) })),
      signOut: () => { void handleLogout(); },
    });
    return () => publishDashboardMenu(null);
  }, [signedIn, menuRole, leadsATeam, t, handleLogout]);

  if (loading) {
    return (
      <div className={styles.loadingScreen} role="status" aria-busy="true">
        <div className={styles.loadingMark}>
          <svg className={styles.loadingArc} viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="29" pathLength="100" />
          </svg>
          <ThemeLogo className={styles.loadingLogoImg} priority />
        </div>
        <p className={styles.loadingText}>{t('loadingDashboard')}</p>
      </div>
    );
  }

  if (!user) return null;

  const role = normalizeRole(user.role);
  const nav  = menuFor(role, leadsATeam);

  return (
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        {/* User card */}
        <div className={styles.userCard} style={roleStyle(user.role)}>
          {user.photoURL
            ? <img src={user.photoURL} alt="" className={styles.avatarImg} />
            : <div className={styles.avatar}>{(user.displayName || user.email || '?')[0].toUpperCase()}</div>
          }
          <div className={styles.userInfo}>
            <p className={styles.userName}>{user.displayName || t('member')}</p>
            <span className={styles.roleBadge}>{role ? <RoleLabel role={role} /> : t('pending')}</span>
          </div>
        </div>

        <nav className={styles.nav} aria-label={t('dashboardNav')}>
          <div className={styles.navGroup}>
            <span className={styles.navGroupTitle}>{t(nav.title)}</span>
            <ul className={styles.navList}>
              {nav.items.map(item => (
                <li key={item.href + item.label}>
                  <Link
                    href={item.href}
                    className={styles.navLink + (isDashboardPage(item.href, pathname) ? ' ' + styles.navLinkActive : '')}
                    aria-current={isDashboardPage(item.href, pathname) ? 'page' : undefined}
                  >
                    <DashIcon name={item.icon} />
                    {t(item.label)}
                  </Link>
                </li>
              ))}
              {/* Sign Out sits with the rest of the menu, last for every role. */}
              <li>
                <button onClick={handleLogout} className={styles.navLink + ' ' + styles.signOutLink}>
                  <DashIcon name="signOut" />
                  {t('signOut')}
                </button>
              </li>
            </ul>
          </div>
        </nav>
      </aside>

      <main className={styles.mainContent} aria-busy={holdPage || undefined}>
        <DefaultPasswordBanner />
        <CharterSignBanner status={charterStatus} />
        <div className={holdPage ? styles.holding : undefined}>
          <PageTransition scope="section">{children}</PageTransition>
        </div>
      </main>
    </div>
  );
}
