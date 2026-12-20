'use client';

/* Dashboard Overview, where every member starts: a greeting, what is
 * waiting for them (each queue their role works on), role-specific stats,
 * quick links, and what the public sees right now. */
import { useAuth } from '@/context/AuthContext';
import { Link } from '@/i18n/routing';
import { useCallback, useEffect, useState } from 'react';
import {
  collection, getDocs, getCountFromServer, query, where,
  updateDoc, doc, orderBy, limit,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useLocale, useTranslations } from 'next-intl';
import { normalizeRole } from '@/lib/role';
import { safeColor } from '@/lib/activityTypes';
import { activityWhen } from '@/lib/activityTime';
import { newsPath, slugify } from '@/lib/slug';
import { useCategoryLabel } from '@/lib/categoryLabel';
import type { UserProfile } from '@/lib/auth';
import styles from './DashboardHome.module.css';
import RoleHero, { HeroBadge, HeroLine } from '@/components/dashboard/RoleHero';
import { memberId, type MemberEntry } from '@/lib/types';
import { intlLocale } from '@/lib/dates';
import LoadFailed from '@/components/dashboard/LoadFailed';
import UpcomingPanel from './UpcomingPanel';
import MyRequestsPanel from './MyRequestsPanel';
import GettingStarted, { gettingStartedDone } from './GettingStarted';
import { teamRoleLabel } from '@/components/dashboard/TeamRoleSelect';
import DashIcon, { type DashIconName } from '@/components/dashboard/DashIcon';

interface Stats {
  initiatives: number; activeInitiatives: number; members: number;
  blogs: number; subscribers: number;
  myProjects: number; unreadMessages: number;
  activityResponses: number; pendingActivityRequests: number;
  pendingRoleChanges: number; pendingPosts: number; pendingProposals: number;
  pendingJoin: number; pendingLeave: number; pendingAdd: number; pendingRemoval: number;
  /** Initiatives this member leads, and their teams' open join and leave requests. */
  ledTeams: number; teamRequests: number;
}

const NO_STATS: Stats = {
  initiatives: 0, activeInitiatives: 0, members: 0, blogs: 0, subscribers: 0, myProjects: 0,
  unreadMessages: 0, activityResponses: 0, pendingActivityRequests: 0, pendingRoleChanges: 0,
  pendingPosts: 0, pendingProposals: 0, pendingJoin: 0, pendingLeave: 0, pendingAdd: 0, pendingRemoval: 0,
  ledTeams: 0, teamRequests: 0,
};

/** How many documents in `name` are still pending (one cheap count read). */
const countPending = async (name: string, ...filters: ReturnType<typeof where>[]) =>
  (await getCountFromServer(query(collection(db, name), where('status', '==', 'pending'), ...filters))).data().count;

interface LiveActivity {
  id: string; title: string; slug?: string; date?: string; startsAt?: string; location?: string;
  imageUrl?: string; color?: string; kind?: string; active?: boolean;
  createdAt?: { toMillis?: () => number };
}

interface InitiativeLite {
  id: string; title: string; titleAr?: string; slug?: string; category?: string; status?: string;
  imageUrl?: string; problem?: string; objective?: string; impact?: string;
  members?: { userId: string; role?: string }[];
}

interface MessageLite { id: string; name: string; subject: string; message: string; submittedAt: string; read?: boolean; }

interface LatestPost { id: string; title: string; authorName?: string; createdAt?: string; }

interface Notification {
  id: string; type: string; message: string;
  initiativeTitle?: string; fromUserName?: string;
  read: boolean; createdAt: string;
}

export default function DashboardHome() {
  const { user, loading } = useAuth();
  const t = useTranslations('Dashboard');
  const tcat = useCategoryLabel();
  const locale = useLocale();
  const [statsLoading, setStatsLoading] = useState(true);
  const [liveActivities, setLiveActivities] = useState<LiveActivity[]>([]);
  const [latestPosts, setLatestPosts] = useState<LatestPost[]>([]);
  const [initiatives, setInitiatives] = useState<InitiativeLite[]>([]);
  const [recentMessages, setRecentMessages] = useState<MessageLite[]>([]);
  const [stats, setStats] = useState<Stats>(NO_STATS);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  // Counts that couldn't be read (shown as "couldn't check", never as 0).
  // New Shapers see the first steps instead of the profile nudge.
  const [startedNow, setStartedNow] = useState(false);
  const onStarted = useCallback(() => setStartedNow(true), []);
  const [failedStats, setFailedStats] = useState<Set<keyof Stats>>(new Set());

  const fetchStats = async () => {
    const role      = normalizeRole(user?.role);
    const isCurator = role === 'curator' || role === 'vice_curator';
    const isImpact  = role === 'impact_officer';

    const next: Stats = { ...NO_STATS };
    const failed = new Set<keyof Stats>();

    /* Each stat is isolated, so one failed read leaves the others standing.
     * A failure is remembered under `keys`, so "Waiting for you" can say it
     * couldn't check rather than "nothing is waiting". */
    const safe = async (keys: (keyof Stats)[], fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        console.error('[overview] could not load', keys.join(', ') || 'a panel', err);
        keys.forEach(k => failed.add(k));
      }
    };

    await Promise.all([
      // One read of the collection feeds every initiative count and list on
      // this page. Hub Activities are stored here too, as docs tagged
      // type:'hub_activity', and are kept apart from real initiatives.
      safe(['initiatives', 'activeInitiatives', 'myProjects', 'ledTeams', 'teamRequests'], async () => {
        const docs = (await getDocs(collection(db, 'initiatives'))).docs;
        const real = docs.filter(d => !d.data().type);
        const active = real.filter(d => d.data().status === 'active');
        next.initiatives       = real.length;
        next.activeInitiatives = active.length;
        next.myProjects        = active.filter(d =>
          d.data().members?.some((m: MemberEntry) => memberId(m) === user?.uid)).length;
        setInitiatives(real.map(d => ({ id: d.id, ...(d.data() as Omit<InitiativeLite, 'id'>) })));
        // What visitors see right now, shown to every role.
        setLiveActivities(docs
          .filter(d => d.data().type === 'hub_activity')
          .map(d => ({ id: d.id, ...(d.data() as Omit<LiveActivity, 'id'>) }))
          .filter(a => a.active === true)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
          .slice(0, 3));
        // A lead's teams: their open join and leave requests ('in' takes up to 30).
        const led = real.filter(d => (d.data().leads as string[] | undefined)?.includes(user?.uid ?? '')).map(d => d.id);
        next.ledTeams = led.length;
        if (led.length && !isCurator && !isImpact) {
          await safe(['teamRequests'], async () => {
            const teams = where('initiativeId', 'in', led.slice(0, 30));
            const [join, leave] = await Promise.all([countPending('join_requests', teams), countPending('leave_requests', teams)]);
            next.teamRequests = join + leave;
          });
        }
      }),

      safe(['blogs'], async () => {
        // Non-curators may only read published posts, so the query has to say
        // so for the security rules to permit it at all.
        const target = isCurator
          ? collection(db, 'blogs')
          : query(collection(db, 'blogs'), where('status', '==', 'published'));
        next.blogs = (await getCountFromServer(target)).data().count;
      }),

      safe([], async () => {
        let docs;
        try {
          docs = (await getDocs(query(collection(db, 'blogs'), where('status', '==', 'published'), orderBy('createdAt', 'desc'), limit(3)))).docs;
        } catch {
          // Composite index missing, sort client-side instead.
          docs = (await getDocs(query(collection(db, 'blogs'), where('status', '==', 'published')))).docs
            .sort((a, b) => String(b.data().createdAt ?? '').localeCompare(String(a.data().createdAt ?? '')))
            .slice(0, 3);
        }
        setLatestPosts(docs.map(d => ({ id: d.id, ...(d.data() as Omit<LatestPost, 'id'>) })));
      }),

      // Curator-only collections, never queried by other roles, so they no
      // longer fail the whole dashboard with a permission error.
      ...(isCurator ? [
        safe(['subscribers'], async () => {
          next.subscribers = (await getCountFromServer(collection(db, 'newsletter_subscribers'))).data().count;
        }),
        safe(['unreadMessages'], async () => {
          next.unreadMessages = (await getCountFromServer(
            query(collection(db, 'contact_messages'), where('read', '==', false)),
          )).data().count;
        }),
        safe(['pendingRoleChanges'], async () => { next.pendingRoleChanges = await countPending('role_change_requests'); }),
        safe(['pendingJoin'], async () => { next.pendingJoin = await countPending('join_requests'); }),
        safe(['activityResponses'], async () => {
          next.activityResponses = (await getCountFromServer(
            query(collection(db, 'activity_responses'), where('read', '==', false)),
          )).data().count;
        }),
        safe([], async () => {
          const snap = await getDocs(query(collection(db, 'contact_messages'), orderBy('submittedAt', 'desc'), limit(3)));
          setRecentMessages(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<MessageLite, 'id'>) })));
        }),
        safe([], async () => {
          // The panel renders at most 10, so only fetch 10.
          const notifSnap = await getDocs(
            query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(10)),
          );
          setNotifications(notifSnap.docs.map(d => ({ id: d.id, ...d.data() } as Notification)));
        }),
      ] : []),

      // Curatorship-team collection (curator/vice_curator/impact_officer):
      // Hub Activity proposals and edits awaiting a decision. Counted across
      // activity_change_requests (what members send now) and the retired
      // activity_requests, so anything sent before that form was retired
      // still surfaces here.
      ...(isCurator || isImpact ? [
        safe(['pendingActivityRequests'], async () => {
          // Impact officers decide only requests tied to an initiative (the
          // hub-wide ones are the Curator's), so only those count for them.
          const changes = isImpact
            ? (await getDocs(query(collection(db, 'activity_change_requests'), where('status', '==', 'pending'))))
                .docs.filter(d => !!d.get('initiativeId')).length
            : await countPending('activity_change_requests');
          next.pendingActivityRequests = changes + await countPending('activity_requests');
        }),
        safe(['pendingPosts'], async () => {
          next.pendingPosts = (await getCountFromServer(
            query(collection(db, 'blogs'), where('status', '==', 'pending_review')),
          )).data().count;
        }),
        safe(['members'], async () => { next.members = (await getCountFromServer(collection(db, 'users'))).data().count; }),
        // Initiative proposals and team changes: curators and impact
        // officers both decide them (on the Initiatives page).
        safe(['pendingProposals'], async () => { next.pendingProposals = await countPending('initiative_requests'); }),
        safe(['pendingLeave'], async () => { next.pendingLeave = await countPending('leave_requests'); }),
        safe(['pendingAdd'], async () => { next.pendingAdd = await countPending('member_add_requests'); }),
        safe(['pendingRemoval'], async () => { next.pendingRemoval = await countPending('removal_requests'); }),
      ] : []),
    ]);

    setStats(next);
    setFailedStats(failed);
    setStatsLoading(false);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load stats once the user is known
    if (!loading && user?.role) fetchStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when who is signed in, or their role, changes (not on every profile edit)
  }, [loading, user?.uid, user?.role]);

  if (loading) return null;

  if (user?.profileError) {
    return <LoadFailed message={t('profileLoadFailed')} onRetry={() => window.location.reload()} />;
  }

  if (!user?.role) {
    return (
      <div className={styles.pending}>
        <div className={styles.pendingIcon}>
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4">
            <circle cx="12" cy="12" r="10"/>
            <polyline points="12 6 12 12 16 14"/>
          </svg>
        </div>
        <h2>{t('pendingTitle')}</h2>
        <p>{t('pendingBody')}</p>
        <p className={styles.pendingEmail}>{t('signedInAs')} <strong>{user?.email}</strong></p>
      </div>
    );
  }

  const role      = normalizeRole(user.role);
  const isCurator = role === 'curator' || role === 'vice_curator';
  const isImpact  = role === 'impact_officer';
  const isShaper  = role === 'shaper' || role === 'alumni';

  const roleLabels: Record<string, string> = {
    curator: t('roleLabelCurator'), vice_curator: t('roleLabelViceCurator'),
    impact_officer: t('roleLabelImpactOfficer'), shaper: t('roleLabelShaper'), alumni: t('roleLabelAlumni'),
  };
  const roleLabel = roleLabels[role ?? ''] ?? String(user.role).replace(/_/g, ' ');
  const name = (locale === 'ar' && user.displayNameAr) || user.displayName || user.email?.split('@')[0] || '';
  const dateLocale = intlLocale(locale);
  const today = new Date().toLocaleDateString(dateLocale, { weekday: 'long', month: 'long', day: 'numeric' });

  const initTitle = (i: InitiativeLite) => (locale === 'ar' && i.titleAr) || i.title;
  /** Lead, Co-Lead or Member, in the page's language. */
  const myTeamRole = (i: InitiativeLite) => {
    const me = i.members?.find(m => memberId(m) === user.uid);
    return teamRoleLabel(t, typeof me === 'object' ? me.role : undefined);
  };

  // Initiatives per category, largest first.
  const byCategory = Object.entries(initiatives.reduce<Record<string, number>>((acc, i) => {
    const c = i.category?.trim() || t('uncategorised');
    acc[c] = (acc[c] || 0) + 1;
    return acc;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxCat = Math.max(1, ...byCategory.map(([, n]) => n));

  const myInitiatives = initiatives.filter(i => i.members?.some(m => memberId(m) === user.uid));
  // Active initiatives whose public page is missing something visible.
  const needsAttention = initiatives
    .filter(i => i.status !== 'archived')
    .map(i => ({ i, missing: [
      !i.imageUrl && t('missingCover'),
      !i.problem && t('missingProblem'),
      !i.objective && t('missingObjective'),
      !i.impact && t('missingImpact'),
    ].filter(Boolean) as string[] }))
    .filter(x => x.missing.length > 0)
    .slice(0, 4);

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return t('goodMorning');
    if (h < 18) return t('goodAfternoon');
    return t('goodEvening');
  };

  const markNotifRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    } catch { /* ignore */ }
  };

  const unreadNotifs = notifications.filter(n => !n.read);
  // In the reader's language when the notification says what happened (the
  // stored message is in its sender's); otherwise the stored message.
  const notifText = (n: Notification) =>
    (n.type === 'archive_request' || n.type === 'restore_request') && n.initiativeTitle && n.fromUserName
      ? t(n.type === 'archive_request' ? 'notifyInitiativeArchived' : 'notifyInitiativeRestored', { name: n.fromUserName, title: n.initiativeTitle })
      : n.message;

  // Each queue this role works on, linking to where it's handled; only
  // those with something in them are listed.
  type WaitItem = { label: string; stat: keyof Stats; href: string; icon: DashIconName };
  const teamQueues: WaitItem[] = [
    { label: t('waitProposals'), stat: 'pendingProposals', href: '/dashboard/curator/initiatives', icon: 'folder' },
    { label: t('waitLeave'), stat: 'pendingLeave', href: '/dashboard/curator/initiatives', icon: 'people' },
    { label: t('waitAdd'), stat: 'pendingAdd', href: '/dashboard/curator/initiatives', icon: 'person' },
    { label: t('waitRemoval'), stat: 'pendingRemoval', href: '/dashboard/curator/initiatives', icon: 'person' },
  ];
  const waiting: WaitItem[] = isCurator ? [
    { label: t('waitMessages'), stat: 'unreadMessages', href: '/dashboard/curator/messages', icon: 'message' },
    { label: t('waitPosts'), stat: 'pendingPosts', href: '/dashboard/curator/blogs', icon: 'pen' },
    { label: t('waitJoin'), stat: 'pendingJoin', href: '/dashboard/curator/roster', icon: 'people' },
    ...teamQueues,
    { label: t('waitRoleChanges'), stat: 'pendingRoleChanges', href: '/dashboard/curator/roster', icon: 'people' },
    { label: t('waitActivities'), stat: 'pendingActivityRequests', href: '/dashboard/curator/activities', icon: 'ticket' },
    { label: t('waitResponses'), stat: 'activityResponses', href: '/dashboard/curator/activities', icon: 'check' },
  ] : isImpact ? [
    { label: t('waitPosts'), stat: 'pendingPosts', href: '/dashboard/impact/blogs', icon: 'pen' },
    ...teamQueues,
    { label: t('waitActivities'), stat: 'pendingActivityRequests', href: '/dashboard/curator/activities', icon: 'ticket' },
  ] : stats.ledTeams > 0 || failedStats.has('ledTeams') ? [
    { label: t('waitTeamRequests'), stat: 'teamRequests', href: '/dashboard/shaper/my-projects', icon: 'people' },
  ] : [];
  const waitingNow = waiting.filter(w => stats[w.stat] > 0);
  const waitingUnchecked = waiting.filter(w => failedStats.has(w.stat));

  const statCards: { label: string; value: number; colorVar: string; icon: DashIconName }[] = isCurator ? [
    { label: t('statActiveInitiatives'), value: stats.activeInitiatives, colorVar: 'blue', icon: 'folder' },
    { label: t('statMembers'), value: stats.members, colorVar: 'green', icon: 'people' },
    { label: t('statBlogPosts'), value: stats.blogs, colorVar: 'purple', icon: 'pen' },
    { label: t('statSubscribers'), value: stats.subscribers, colorVar: 'blue', icon: 'mail' },
  ] : isImpact ? [
    { label: t('statTotalInitiatives'), value: stats.initiatives, colorVar: 'blue', icon: 'folder' },
    { label: t('statMembers'), value: stats.members, colorVar: 'green', icon: 'people' },
    { label: t('statBlogPosts'), value: stats.blogs, colorVar: 'purple', icon: 'pen' },
  ] : isShaper ? [
    { label: t('statMyProjects'), value: stats.myProjects, colorVar: 'blue', icon: 'star' },
    { label: t('statTotalInitiatives'), value: stats.initiatives, colorVar: 'purple', icon: 'folder' },
    { label: t('statBlogPosts'), value: stats.blogs, colorVar: 'green', icon: 'pen' },
  ] : [];

  const actions: { title: string; desc: string; href: string; icon: DashIconName }[] = isCurator ? [
    { title: t('dashInitiativesCardTitle'), desc: t('dashInitiativesCardDesc'), href: '/dashboard/curator/initiatives', icon: 'folder' },
    { title: t('roster'), desc: t('dashRosterCardDesc'), href: '/dashboard/curator/roster', icon: 'people' },
    { title: t('dashMessagesCardTitle'), desc: t('dashMessagesCardDesc'), href: '/dashboard/curator/messages', icon: 'message' },
    { title: t('actionWriteBlog'), desc: t('actionWriteBlogDesc'), href: '/dashboard/curator/blogs', icon: 'pen' },
    { title: t('roleAssignments'), desc: t('dashRoleAssignmentsCardDesc'), href: '/dashboard/curator/members', icon: 'person' },
    { title: t('exportEmails'), desc: t('actionExportEmailsDesc'), href: '/dashboard/curator/exports', icon: 'download' },
    { title: t('dashActivitiesCardTitle'), desc: t('dashActivitiesCardDesc'), href: '/dashboard/curator/activities', icon: 'ticket' },
  ] : isImpact ? [
    { title: t('dashInitiativesCardTitle'), desc: t('dashInitiativesCardDesc'), href: '/dashboard/curator/initiatives', icon: 'folder' },
    { title: t('actionWriteBlog'), desc: t('dashImpactWriteBlogDesc'), href: '/dashboard/impact/blogs', icon: 'pen' },
    { title: t('dashActivitiesCardTitle'), desc: t('dashActivitiesCardDesc'), href: '/dashboard/curator/activities', icon: 'ticket' },
  ] : isShaper ? [
    { title: t('profileActiveProjects'), desc: t('dashMyProjectsCardDesc'), href: '/dashboard/shaper/my-projects', icon: 'star' },
    { title: t('myActivitiesTitle'), desc: t('dashMyActivitiesCardDesc'), href: '/dashboard/shaper/activities', icon: 'ticket' },
    { title: t('actionBrowseInitiatives'), desc: t('actionBrowseInitiativesDesc'), href: '/dashboard/shaper/initiatives', icon: 'search' },
    { title: t('actionPostBlog'), desc: t('actionPostBlogDesc'), href: '/dashboard/shaper/blogs', icon: 'pen' },
    { title: t('communityCharter'), desc: t('dashCharterCardDesc'), href: '/dashboard/shaper/charter', icon: 'file' },
  ] : [];

  return (
    <div className={styles.page}>

      {/* Welcome banner, in the member's role colour */}
      <RoleHero
        as="h1" role={role} photoURL={user.photoURL} name={name}
        eyebrow={today}
        // <bdi> keeps a Latin name from pulling the "!" to the wrong side in Arabic.
        title={<>{greeting()}{name ? <>{locale === 'ar' ? '، ' : ', '}<bdi>{name}</bdi></> : null}!</>}
      >
        <HeroLine>{t('loggedInAs')} <HeroBadge>{roleLabel}</HeroBadge></HeroLine>
      </RoleHero>

      {role === 'shaper' && !startedNow && !gettingStartedDone(user.uid)
        ? <GettingStarted user={user} onDone={onStarted}
            onInitiative={statsLoading ? null : failedStats.has('myProjects') || myInitiatives.length > 0} />
        : <ProfileCompleteness user={user} t={t} />}

      {/* What is waiting for this member, queue by queue */}
      {waiting.length > 0 && (
        <section className={styles.panel + ' ' + styles.waitPanel} aria-busy={statsLoading}>
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>{t('waitingTitle')}</h2>
            {!statsLoading && waitingNow.length > 0 && (
              <span className={styles.countBadge}>{waitingNow.reduce((n, w) => n + stats[w.stat], 0)}</span>
            )}
          </div>
          {!statsLoading && waitingUnchecked.length > 0 && (
            <p className={styles.panelEmpty} role="status">
              {t('waitingUnchecked', { list: waitingUnchecked.map(w => w.label).join(locale === 'ar' ? '، ' : ', ') })}
            </p>
          )}
          {statsLoading ? (
            <div className={styles.panelSkeleton}><span /><span /></div>
          ) : waitingNow.length === 0 ? (
            waitingUnchecked.length === 0 && <p className={styles.panelEmpty}>{t('waitingNone')}</p>
          ) : (
            <ul className={styles.waitList}>
              {waitingNow.map(w => (
                <li key={w.label}>
                  <Link href={w.href} className={styles.waitItem}>
                    <span className={styles.waitIcon}><DashIcon name={w.icon} /></span>
                    <span className={styles.waitLabel}>{w.label}</span>
                    <span className={styles.waitCount}>{stats[w.stat]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* What this member asked for, and where it stands */}
      <MyRequestsPanel uid={user.uid} titleOf={id => { const i = initiatives.find(x => x.id === id); return i ? initTitle(i) : ''; }} />

      {/* What's next on the hub calendar */}
      <UpcomingPanel />

      {/* Stats */}
      <div className={styles.statsGrid} aria-busy={statsLoading}>
        {statCards.map(c => <StatCard key={c.label} loading={statsLoading} {...c} />)}
      </div>

      {/* Quick Actions */}
      <div className={styles.quickActions}>
        <h3 className={styles.sectionTitle}>{t('quickActions')}</h3>
        <div className={styles.actionGrid}>
          {actions.map(a => <ActionCard key={a.href + a.title} {...a} />)}
        </div>
      </div>

      {/* What the public sees right now */}
      <div className={styles.liveGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <h3 className={styles.panelTitle}>{t('liveActivitiesTitle')}</h3>
            {(isCurator || isImpact) && <Link href="/dashboard/curator/activities" className={styles.panelLink}>{t('manage')}</Link>}
          </div>
          {statsLoading ? (
            <div className={styles.panelSkeleton}><span /><span /></div>
          ) : liveActivities.length === 0 ? (
            <p className={styles.panelEmpty}>{t('noLiveActivities')}</p>
          ) : (
            <ul className={styles.liveList}>
              {liveActivities.map(a => (
                <li key={a.id}>
                  <Link
                    href={`/activities/${a.slug || slugify(a.title)}`}
                    className={styles.liveItem}
                    style={safeColor(a.color) ? { '--item-accent': a.color } as React.CSSProperties : undefined}
                  >
                    {a.imageUrl
                      ? <img src={a.imageUrl} alt="" className={styles.liveThumb} loading="lazy" />
                      : <span className={styles.liveThumb + ' ' + styles.liveThumbEmpty} aria-hidden="true" />}
                    <span className={styles.liveText}>
                      <span className={styles.liveTitle}>{a.title}</span>
                      <span className={styles.liveMeta}>{[activityWhen(a, locale), a.location].filter(Boolean).join(' · ') || (a.kind === 'workshop' ? t('kindWorkshop') : t('kindActivity'))}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <h3 className={styles.panelTitle}>{t('latestNewsTitle')}</h3>
            <Link href="/news" className={styles.panelLink}>{t('viewAll')}</Link>
          </div>
          {statsLoading ? (
            <div className={styles.panelSkeleton}><span /><span /></div>
          ) : latestPosts.length === 0 ? (
            <p className={styles.panelEmpty}>{t('noLatestNews')}</p>
          ) : (
            <ul className={styles.liveList}>
              {latestPosts.map(p => (
                <li key={p.id}>
                  <Link href={newsPath(p)} className={styles.liveItem}>
                    <span className={styles.newsDot} aria-hidden="true" />
                    <span className={styles.liveText}>
                      <span className={styles.liveTitle}>{p.title}</span>
                      <span className={styles.liveMeta}>
                        {[p.authorName, p.createdAt && new Date(p.createdAt).toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' })].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {/* Hub insights */}
      <div className={styles.liveGrid}>
        <section className={styles.panel}>
          <div className={styles.panelHeader}>
            <h3 className={styles.panelTitle}>{t('byCategoryTitle')}</h3>
            <span className={styles.panelMeta}>{t('initiativesTotal', { count: initiatives.length })}</span>
          </div>
          {statsLoading ? (
            <div className={styles.panelSkeleton}><span /><span /></div>
          ) : byCategory.length === 0 ? (
            <p className={styles.panelEmpty}>{t('noInitiativesYet')}</p>
          ) : (
            <ul className={styles.bars}>
              {byCategory.map(([cat, n]) => (
                <li key={cat} className={styles.barRow}>
                  <span className={styles.barLabel}>{tcat(cat)}</span>
                  <span className={styles.barTrack}><span className={styles.barFill} style={{ width: `${(n / maxCat) * 100}%` }} /></span>
                  <span className={styles.barValue}>{n}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {isShaper && (
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <h3 className={styles.panelTitle}>{t('yourInitiatives')}</h3>
              <Link href="/dashboard/shaper/initiatives" className={styles.panelLink}>{t('browse')}</Link>
            </div>
            {statsLoading ? (
              <div className={styles.panelSkeleton}><span /><span /></div>
            ) : myInitiatives.length === 0 ? (
              <p className={styles.panelEmpty}>{t('noInitiativesJoined')}</p>
            ) : (
              <ul className={styles.liveList}>
                {myInitiatives.slice(0, 4).map(i => (
                  <li key={i.id}>
                    <Link href={`/projects/${i.slug || slugify(i.title)}`} className={styles.liveItem}>
                      {i.imageUrl
                        ? <img src={i.imageUrl} alt="" className={styles.liveThumb} loading="lazy" />
                        : <span className={styles.liveThumb + ' ' + styles.liveThumbEmpty} aria-hidden="true" />}
                      <span className={styles.liveText}>
                        <span className={styles.liveTitle}>{initTitle(i)}</span>
                        <span className={styles.liveMeta}>
                          {[myTeamRole(i), i.category && tcat(i.category)].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {isCurator && (
          <section className={styles.panel}>
            <div className={styles.panelHeader}>
              <h3 className={styles.panelTitle}>{t('recentMessages')}</h3>
              <Link href="/dashboard/curator/messages" className={styles.panelLink}>{t('viewAll')}</Link>
            </div>
            {statsLoading ? (
              <div className={styles.panelSkeleton}><span /><span /></div>
            ) : recentMessages.length === 0 ? (
              <p className={styles.panelEmpty}>{t('noMessages')}</p>
            ) : (
              <ul className={styles.liveList}>
                {recentMessages.map(m => (
                  <li key={m.id}>
                    <Link href="/dashboard/curator/messages" className={styles.liveItem}>
                      <span className={styles.msgAvatar + (m.read ? '' : ' ' + styles.msgAvatarUnread)} aria-hidden="true">
                        {(m.name || '?').charAt(0).toUpperCase()}
                      </span>
                      <span className={styles.liveText}>
                        <span className={styles.liveTitle}>{m.name}</span>
                        <span className={styles.liveMeta}>{m.message}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {isImpact && (
          <NeedsAttention items={needsAttention} statsLoading={statsLoading} t={t} initTitle={initTitle} href="/dashboard/curator/initiatives" />
        )}
      </div>

      {isCurator && (
        <div className={styles.liveGrid}>
          <NeedsAttention items={needsAttention} statsLoading={statsLoading} t={t} initTitle={initTitle} href="/dashboard/curator/initiatives" />
        </div>
      )}

      {/* Curator notifications panel */}
      {isCurator && notifications.length > 0 && (
        <div className={styles.notifSection}>
          <h3 className={styles.sectionTitle}>
            {t('notificationsLabel')}
            {unreadNotifs.length > 0 && (
              <span className={styles.countBadge}>{unreadNotifs.length}</span>
            )}
          </h3>
          <div className={styles.notifList}>
            {notifications.slice(0, 10).map(n => (
              <div key={n.id} className={styles.notifCard + (!n.read ? ' ' + styles.unread : '')}>
                <div className={styles.notifIcon}><DashIcon name="refresh" /></div>
                <div className={styles.notifBody}>
                  <p className={styles.notifMsg}>{notifText(n)}</p>
                  <p className={styles.notifTime}>
                    {new Date(n.createdAt).toLocaleString(dateLocale)}
                  </p>
                  {!n.read && (
                    <div className={styles.notifActions}>
                      <button className={styles.notifMarkRead} onClick={() => markNotifRead(n.id)}>
                        {t('markAsRead')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, icon, colorVar, loading }: { label: string; value: number; icon: DashIconName; colorVar?: string; loading?: boolean }) {
  return (
    <div className={styles.statCard} data-accent={colorVar}>
      <div className={styles.statIcon}><DashIcon name={icon} size={20} /></div>
      <div className={styles.statValue}>
        {loading ? <span className={styles.statSkeleton} aria-hidden="true" /> : value.toLocaleString()}
      </div>
      <div className={styles.statLabel}>{label}</div>
    </div>
  );
}

/** Active initiatives whose public page is missing a cover or story section. */
function NeedsAttention({ items, statsLoading, t, initTitle, href }: {
  items: { i: InitiativeLite; missing: string[] }[];
  statsLoading: boolean;
  t: ReturnType<typeof useTranslations>;
  initTitle: (i: InitiativeLite) => string;
  href: string;
}) {
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <h3 className={styles.panelTitle}>{t('needsAttention')}</h3>
        <Link href={href} className={styles.panelLink}>{t('manage')}</Link>
      </div>
      {statsLoading ? (
        <div className={styles.panelSkeleton}><span /><span /></div>
      ) : items.length === 0 ? (
        <p className={styles.panelEmpty}>{t('allComplete')}</p>
      ) : (
        <ul className={styles.liveList}>
          {items.map(({ i, missing }) => (
            <li key={i.id}>
              <Link href={href} className={styles.liveItem}>
                <span className={styles.attentionDot} aria-hidden="true" />
                <span className={styles.liveText}>
                  <span className={styles.liveTitle}>{initTitle(i)}</span>
                  <span className={styles.liveMeta}>{t('missingLabel')}: {missing.join(' · ')}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Nudges every member toward a complete public profile, the fields the
 *  Who We Are page and initiative member lists actually show. */
function ProfileCompleteness({ user, t }: { user: UserProfile; t: ReturnType<typeof useTranslations> }) {
  const checks = [
    { done: !!user.photoURL, label: t('profileCheckPhoto') },
    { done: !!user.displayName, label: t('profileCheckName') },
    { done: !!user.displayNameAr, label: t('profileCheckNameAr') },
    { done: !!user.bio, label: t('profileCheckBio') },
    { done: !!user.bioAr, label: t('profileCheckBioAr') },
    { done: !!(user.linkedin || user.twitter || user.instagram), label: t('profileCheckSocial') },
  ];
  const done = checks.filter(c => c.done).length;
  const pct = Math.round((done / checks.length) * 100);
  if (pct === 100) return null;
  const missing = checks.filter(c => !c.done).slice(0, 3);

  return (
    <Link href="/dashboard/shaper/profile" className={styles.profileCard}>
      <span className={styles.profileRing} style={{ '--pct': pct } as React.CSSProperties} aria-hidden="true">
        <span>{pct}%</span>
      </span>
      <span className={styles.profileText}>
        <span className={styles.profileTitle}>{t('profileCompleteTitle', { pct })}</span>
        <span className={styles.profileMissing}>{t('profileMissing')}: {missing.map(m => m.label).join(' · ')}</span>
      </span>
      <span className={styles.profileCta}>{t('editProfile')}</span>
    </Link>
  );
}

function ActionCard({ title, desc, href, icon }: { title: string; desc: string; href: string; icon: DashIconName }) {
  return (
    <Link href={href} className={styles.actionCard}>
      <div className={styles.actionIcon}><DashIcon name={icon} size={18} /></div>
      <div className={styles.actionText}>
        <div className={styles.actionTitle}>{title}</div>
        <div className={styles.actionDesc}>{desc}</div>
      </div>
      <DashIcon name="chevron" className={styles.actionArrow} />
    </Link>
  );
}
