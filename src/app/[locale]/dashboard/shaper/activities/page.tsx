'use client';

/* Dashboard > My Activities: any member proposes an activity or workshop
 * with the full form, follows what happened to it, and asks for changes to
 * the ones they proposed or that belong to an initiative they lead. Nothing
 * here touches the live site directly: a reviewer approves each request.
 * The member who proposed an activity, and the leads of its initiative,
 * also read its registration and after-event responses here
 * (firestore.rules: activity_responses), to log its impact. */
import { useState, useEffect, useCallback, useId } from 'react';
import {
  collection, getCountFromServer, getDocs, addDoc, deleteDoc, doc, query, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useLocale, useTranslations } from 'next-intl';
import {
  activityToForm, emptyActivityForm,
  type ActivityChangeRequest, type ActivityFormData, type HubActivity,
} from '@/lib/activityTypes';
import { normalizeRole } from '@/lib/role';
import ActivityCard from '@/components/dashboard/ActivityCard';
import ActivityEditorModal from '@/components/dashboard/ActivityEditorModal';
import DashSkeleton from '@/components/dashboard/DashSkeleton';
import LoadFailed from '@/components/dashboard/LoadFailed';
import { useBusy } from '@/components/dashboard/useBusy';
import { useSaveFailed } from '@/components/dashboard/useSaveFailed';
// Same page structure and classes as the curators' Hub Activities page.
import styles from '../../curator/activities/Activities.module.css';
import ActivityResponsesModal from '../../curator/activities/ActivityResponsesModal';
import { intlLocale } from '@/lib/dates';
import { errorCode } from '@/lib/types';

interface LedInitiative { id: string; title: string; }

/** Its responses are this member's to read: they created it, or lead the
 *  initiative it belongs to, and it has a form (firestore.rules). */
const canSeeResponses = (a: HubActivity, uid: string, ledIds: ReadonlySet<string>) =>
  (a.proposedBy === uid || (!!a.initiativeId && ledIds.has(a.initiativeId)))
  && !!(a.customForm?.enabled || a.feedbackForm?.enabled);

/** What the editor is doing: a new proposal, a change to a live activity,
 *  correcting a request still waiting, or sending a declined one again. */
type EditorTarget =
  | { mode: 'new' }
  | { mode: 'change'; activity: HubActivity }
  | { mode: 'correct' | 'resend'; request: ActivityChangeRequest };

/** How many past decisions stay listed. */
const REVIEWED_SHOWN = 8;

/** A one-click request (hide, archive…) carries only that field, so only a
 *  request with the whole form can be reopened in the editor. */
const hasFullForm = (r: ActivityChangeRequest) => typeof r.payload?.title === 'string';

export default function MyHubActivitiesPage() {
  const formId = useId();
  const { user } = useAuth();
  const t = useTranslations('Dashboard');
  const locale = useLocale();
  const { run, isBusy } = useBusy();
  const saveFailed = useSaveFailed();

  const [ledInitiatives, setLedInitiatives] = useState<LedInitiative[]>([]);
  const [activities, setActivities] = useState<HubActivity[]>([]);
  const [requests, setRequests] = useState<ActivityChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  /** '' means the whole hub rather than one initiative. */
  const [formInitiativeId, setFormInitiativeId] = useState('');
  const [justSent, setJustSent] = useState(false);
  /** New responses waiting, by activity (the ones this member created). */
  const [responseCounts, setResponseCounts] = useState<Record<string, number>>({});
  const [responsesFor, setResponsesFor] = useState<HubActivity | null>(null);

  const uid = user?.uid;
  const ledIdSet = new Set(ledInitiatives.map(l => l.id));

  /** Loads the page. `quiet` (after sending a request) keeps the page on
   *  screen instead of going back to the skeleton. */
  const fetchAll = useCallback(async (quiet = false) => {
    if (!uid) { setLoading(false); return; }
    if (!quiet) { setLoading(true); setLoadFailed(false); }
    try {
      const [ledSnap, activitySnap, requestSnap] = await Promise.all([
        getDocs(query(collection(db, 'initiatives'), where('leads', 'array-contains', uid))),
        getDocs(query(collection(db, 'initiatives'), where('type', '==', 'hub_activity'))),
        getDocs(query(collection(db, 'activity_change_requests'), where('proposedBy', '==', uid))),
      ]);
      const led = ledSnap.docs
        .filter(d => !d.data().type) // real initiatives only
        .map(d => ({ id: d.id, title: d.data().title as string }));
      const ledIds = new Set(led.map(l => l.id));
      setLedInitiatives(led);
      const mine = activitySnap.docs
        .map(d => ({ id: d.id, ...(d.data() as Omit<HubActivity, 'id'>) }))
        .filter(a => a.proposedBy === uid || (a.initiativeId && ledIds.has(a.initiativeId)))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      setActivities(mine);
      // New responses on the ones this member created or leads, without opening each.
      const counts = await Promise.all(mine.filter(a => canSeeResponses(a, uid, ledIds)).map(a =>
        getCountFromServer(query(collection(db, 'activity_responses'), where('activityId', '==', a.id), where('read', '==', false)))
          .then(c => [a.id, c.data().count] as const)
          .catch(() => [a.id, 0] as const)));
      setResponseCounts(Object.fromEntries(counts));
      setRequests(requestSnap.docs
        .map(d => ({ id: d.id, ...(d.data() as Omit<ActivityChangeRequest, 'id'>) }))
        .sort((a, b) => (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '')));
      setLoadFailed(false);
    } catch (err) {
      console.error('Failed to load activities:', errorCode(err));
      if (!quiet) setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [uid]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- load data once on mount
  useEffect(() => { fetchAll(); }, [fetchAll]);

  const pending = requests.filter(r => r.status === 'pending');
  const reviewed = requests.filter(r => r.status !== 'pending').slice(0, REVIEWED_SHOWN);
  const pendingForActivity = (id: string) => pending.find(r => r.activityId === id);

  const newRequest = (changeType: 'create' | 'update', activityId: string | null, initiativeId: string, activityTitle: string, payload: Record<string, unknown>) => ({
    changeType, activityId, initiativeId, activityTitle, payload,
    proposedBy: uid,
    proposedByName: user?.displayName || user?.email || '',
    status: 'pending',
    requestedAt: new Date().toISOString(),
  });

  function openNew() {
    setFormInitiativeId(ledInitiatives[0]?.id ?? '');
    setJustSent(false);
    setEditor({ mode: 'new' });
  }

  async function handleSubmit(form: ActivityFormData) {
    if (!editor) return;
    const payload: Record<string, unknown> = { ...form };
    // Only sent when there is one, or one to clear.
    const before = editor?.mode === 'change' ? editor.activity.startsAt : editor?.mode === 'new' ? '' : editor?.request.payload.startsAt;
    if (!form.startsAt && !before) delete payload.startsAt;
    if (editor.mode === 'new') {
      await addDoc(collection(db, 'activity_change_requests'), newRequest('create', null, formInitiativeId, form.title, payload));
    } else if (editor.mode === 'change') {
      const a = editor.activity;
      await addDoc(collection(db, 'activity_change_requests'), newRequest('update', a.id, a.initiativeId ?? '', form.title, payload));
    } else if (editor.mode === 'correct') {
      await updateDoc(doc(db, 'activity_change_requests', editor.request.id), {
        payload, activityTitle: form.title, requestedAt: new Date().toISOString(),
      });
    } else {
      const old = editor.request;
      const batch = writeBatch(db);
      batch.set(doc(collection(db, 'activity_change_requests')), newRequest(old.changeType, old.activityId, old.initiativeId, form.title, payload));
      batch.delete(doc(db, 'activity_change_requests', old.id));
      await batch.commit();
    }
    setEditor(null);
    setJustSent(true);
    void fetchAll(true);
  }

  /** A one-click request on a live activity (hide, archive, open a form…),
   *  one at a time per activity so a double click can't send it twice. */
  function requestChange(a: HubActivity, payload: Record<string, unknown>) {
    return run(`activity:${a.id}`, async () => {
      try {
        await addDoc(collection(db, 'activity_change_requests'), newRequest('update', a.id, a.initiativeId ?? '', a.title, payload));
        setJustSent(true);
        await fetchAll(true);
      } catch (err) {
        console.error('Failed to send the request:', errorCode(err));
        alert(saveFailed(err));
      }
    });
  }

  function removeRequest(id: string) {
    return run(`request:${id}`, async () => {
      try {
        await deleteDoc(doc(db, 'activity_change_requests', id));
        setRequests(prev => prev.filter(r => r.id !== id));
      } catch (err) {
        console.error('Failed to remove the request:', errorCode(err));
        alert(saveFailed(err));
      }
    });
  }

  if (loading) return <DashSkeleton rows={3} label={t('loading')} />;
  if (!normalizeRole(user?.role)) return <p className={styles.empty}>{t('accessRestricted')}</p>;

  const dateOf = (iso?: string) => (iso && !isNaN(Date.parse(iso))
    ? new Date(iso).toLocaleDateString(intlLocale(locale), { month: 'short', day: 'numeric', year: 'numeric' })
    : '');
  const typeLabel = (r: ActivityChangeRequest) => (r.changeType === 'create' ? t('changeTypeCreate') : t('changeTypeUpdate'));

  const editorProps = !editor ? null
    : editor.mode === 'new' ? { heading: t('proposeActivityBtn'), initial: emptyActivityForm(), draftKey: `activity-proposal:${uid}` }
    : editor.mode === 'change' ? { heading: t('editActivity'), initial: activityToForm(editor.activity) }
    : { heading: editor.request.activityTitle, initial: activityToForm(editor.request.payload as Partial<ActivityFormData>) };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>{t('myActivitiesTitle')}</h1>
          <p className={styles.subtitle}>{t('myActivitiesSubtitle')}</p>
        </div>
        <button type="button" className={styles.newBtn} onClick={openNew}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          {t('proposeActivityBtn')}
        </button>
      </div>

      {justSent && <p className={styles.successNote} role="status">{t('proposalSent')}</p>}
      {loadFailed && <LoadFailed onRetry={() => void fetchAll()} />}

      {pending.length > 0 && (
        <section className={styles.proposalsSection} aria-labelledby="my-pending-title">
          <h2 className={styles.proposalsTitle} id="my-pending-title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
            </svg>
            {t('pendingActivityProposals')}
            <span className={styles.proposalsBadge}>{pending.length}</span>
          </h2>
          <div className={styles.proposalsList}>
            {pending.map(r => (
              <div key={r.id} className={styles.proposalRow}>
                <div className={styles.proposalInfo}>
                  <span className={styles.proposalName}>{r.activityTitle}</span>
                  <span className={styles.proposalMeta}>{[typeLabel(r), dateOf(r.requestedAt)].filter(Boolean).join(' · ')}</span>
                </div>
                <div className={styles.proposalActions}>
                  {hasFullForm(r) && (
                    <button type="button" className={styles.viewProposalBtn} onClick={() => { setJustSent(false); setEditor({ mode: 'correct', request: r }); }}>{t('editProposal')}</button>
                  )}
                  <button type="button" className={styles.declineProposalBtn} disabled={isBusy(`request:${r.id}`)} onClick={() => removeRequest(r.id)}>{t('cancelChangeRequest')}</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activities.length > 0 ? (
        <section aria-labelledby="my-activities-title">
          <h2 className={styles.sectionHeading} id="my-activities-title">{t('yourActivities')}</h2>
          <div className={styles.list}>
            {activities.map(a => {
              const f = a.customForm, fb = a.feedbackForm;
              // While one of this activity's requests is on its way.
              const busy = isBusy(`activity:${a.id}`);
              return (
                <ActivityCard key={a.id} activity={a}>
                  {uid && canSeeResponses(a, uid, ledIdSet) && (
                    <button type="button"
                      className={styles.responsesBtn + (responseCounts[a.id] > 0 ? ' ' + styles.responsesBtnHasNew : '')}
                      onClick={() => setResponsesFor(a)}>
                      {responseCounts[a.id] > 0 ? t('viewResponsesCount', { n: responseCounts[a.id] }) : t('viewResponses')}
                    </button>
                  )}
                  {pendingForActivity(a.id) ? (
                    <p className={styles.proposalMeta}>{t('changeRequestPendingNotice')}</p>
                  ) : (
                    <>
                      <button type="button" className={styles.editBtn} onClick={() => { setJustSent(false); setEditor({ mode: 'change', activity: a }); }}>{t('editActivity')}</button>
                      {f?.enabled && (
                        <button type="button" className={styles.toggleBtn + ' ' + (f.closed ? styles.toggleOn : styles.toggleOff)} disabled={busy}
                          onClick={() => requestChange(a, { customForm: { ...f, closed: !f.closed } })}>
                          {f.closed ? t('regOpenAction') : t('regCloseAction')}
                        </button>
                      )}
                      {fb?.enabled && (
                        <button type="button" className={styles.toggleBtn + ' ' + (fb.closed ? styles.toggleOn : styles.toggleOff)} disabled={busy}
                          onClick={() => requestChange(a, { feedbackForm: { ...fb, closed: !fb.closed } })}>
                          {fb.closed ? t('fbOpenAction') : t('fbCloseAction')}
                        </button>
                      )}
                      <button type="button" className={styles.toggleBtn + ' ' + (a.active ? styles.toggleOff : styles.toggleOn)} disabled={busy}
                        onClick={() => requestChange(a, { active: !a.active })}>
                        {a.active ? t('setHidden') : t('setActive')}
                      </button>
                      {/* Archiving something still live also asks to hide it, as on the curators' page. */}
                      <button type="button" className={styles.toggleBtn + ' ' + styles.toggleOff} disabled={busy}
                        onClick={() => requestChange(a, { archived: !a.archived, ...(!a.archived && a.active ? { active: false } : {}) })}>
                        {a.archived ? t('unarchiveActivity') : t('archiveActivity')}
                      </button>
                    </>
                  )}
                </ActivityCard>
              );
            })}
          </div>
        </section>
      ) : pending.length === 0 && reviewed.length === 0 && !loadFailed && (
        <div className={styles.emptyState}>
          <p className={styles.emptyTitle}>{t('noMyActivitiesTitle')}</p>
          <p className={styles.emptyDesc}>{t('noMyActivitiesDesc')}</p>
        </div>
      )}

      {reviewed.length > 0 && (
        <section aria-labelledby="my-reviewed-title">
          <h2 className={styles.sectionHeading} id="my-reviewed-title">{t('reviewedRequests')}</h2>
          <div className={styles.proposalsList}>
            {reviewed.map(r => (
              <div key={r.id} className={styles.proposalRow}>
                <div className={styles.proposalInfo}>
                  <span className={styles.proposalName}>
                    {r.activityTitle}
                    <span className={styles.badge + ' ' + (r.status === 'approved' ? styles.badgeActive : styles.badgeRegClosed)}>
                      {r.status === 'approved' ? t('proposalApproved') : t('proposalDeclined')}
                    </span>
                  </span>
                  <span className={styles.proposalMeta}>{[typeLabel(r), dateOf(r.reviewedAt)].filter(Boolean).join(' · ')}</span>
                  {r.reviewNote && <span className={styles.reviewNote}>{t('reviewNoteFrom')} {r.reviewNote}</span>}
                </div>
                {r.status === 'declined' && (
                  <div className={styles.proposalActions}>
                    {hasFullForm(r) && (
                      <button type="button" className={styles.viewProposalBtn} onClick={() => { setJustSent(false); setEditor({ mode: 'resend', request: r }); }}>{t('editAndResend')}</button>
                    )}
                    <button type="button" className={styles.declineProposalBtn} disabled={isBusy(`request:${r.id}`)} onClick={() => removeRequest(r.id)}>{t('dismissRequest')}</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {editor && editorProps && (
        <ActivityEditorModal
          heading={editorProps.heading}
          submitLabel={t('sendForApproval')}
          initial={editorProps.initial}
          draftKey={editorProps.draftKey}
          onClose={() => setEditor(null)}
          onSubmit={handleSubmit}
        >
          {editor.mode === 'new' && ledInitiatives.length > 0 && (
            <div className={styles.field}>
              <label htmlFor={`${formId}-initiative`} className={styles.label}>{t('selectInitiativeLabel')}</label>
              <select id={`${formId}-initiative`} className={styles.input} value={formInitiativeId} onChange={e => setFormInitiativeId(e.target.value)}>
                {ledInitiatives.map(init => <option key={init.id} value={init.id}>{init.title}</option>)}
                <option value="">{t('forWholeHub')}</option>
              </select>
            </div>
          )}
        </ActivityEditorModal>
      )}

      {responsesFor && (
        <ActivityResponsesModal
          activity={responsesFor}
          onClose={() => setResponsesFor(null)}
          onRead={() => setResponseCounts(c => ({ ...c, [responsesFor.id]: 0 }))}
        />
      )}
    </div>
  );
}
