/* POST /api/requests/decided: emails a member what was decided about
 * something they sent (src/lib/emails/decision.ts). The reviewer's browser
 * calls it right after saving the decision (src/lib/notifyDecision.ts).
 *
 * The browser only says which request: who gets the email, what it says and
 * whether it was decided at all are read from the database here, and only
 * someone who may decide that kind of request can ask. Each decision is
 * emailed once. */
import type { NextRequest } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { requireRole } from '@/lib/serverAuth';
import { readJsonBody } from '@/lib/http';
import { json } from '@/lib/formGuard';
import { isRateLimited } from '@/lib/rateLimit';
import { withinLimit, DAY, HOUR } from '@/lib/persistentLimit';
import { adminApp } from '@/lib/firebaseAdmin';
import { emailConfigured, sendEmail } from '@/lib/email';
import { decisionEmail, type Decision } from '@/lib/emails/decision';
import { newsPath } from '@/lib/slug';
import { MEMBER_ROLES } from '@/lib/memberAccounts';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const REVIEWERS = ['curator', 'vice_curator', 'impact_officer'];

type Outcome = { decision: Decision; to: string; title: string; note?: string; path?: string };
type Caller = { uid: string; role?: string };

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** What was decided, or null: not decided, not found, or not theirs to decide. */
async function outcomeOf(db: Firestore, kind: string, id: string, userId: string, caller: Caller): Promise<Outcome | null> {
  const reviewer = REVIEWERS.includes(caller.role ?? '');
  const initiative = async (initiativeId: unknown) => {
    if (!ID.test(text(initiativeId))) return null;
    const snap = await db.doc(`initiatives/${initiativeId}`).get();
    if (!snap.exists) return null;
    const leads = snap.get('leads');
    const mayDecide = reviewer || (Array.isArray(leads) && leads.includes(caller.uid));
    return mayDecide ? { title: text(snap.get('title')), members: snap.get('members') } : null;
  };

  // Accepting deletes the join request, so the team itself is the record.
  if (kind === 'team') {
    const team = await initiative(id);
    const onTeam = Array.isArray(team?.members) && team.members.some((m: { userId?: string } | string) => (typeof m === 'string' ? m : m?.userId) === userId);
    return team && onTeam ? { decision: 'on-team', to: userId, title: team.title } : null;
  }

  const read = async (collection: string) => {
    const snap = await db.doc(`${collection}/${id}`).get();
    return snap.exists ? snap.data()! : null;
  };
  if (kind === 'join' || kind === 'leave') {
    const r = await read(kind === 'join' ? 'join_requests' : 'leave_requests');
    const team = r && await initiative(r.initiativeId);
    if (!r || !team) return null;
    const decision: Decision | null = kind === 'join'
      ? (['rejected', 'declined'].includes(r.status) ? 'join-declined' : null)
      : r.status === 'approved' ? 'left-team' : r.status === 'declined' ? 'leave-declined' : null;
    return decision && { decision, to: text(r.userId), title: team.title };
  }

  if (!reviewer) return null;
  // 'old-activity': proposals still waiting from the retired form.
  const REQUESTS = { initiative: 'initiative_requests', activity: 'activity_change_requests', 'old-activity': 'activity_requests' } as const;
  if (kind === 'initiative' || kind === 'activity' || kind === 'old-activity') {
    const r = await read(REQUESTS[kind]);
    if (!r || (r.status !== 'approved' && r.status !== 'declined')) return null;
    return {
      decision: `${kind === 'initiative' ? 'initiative' : 'activity'}-${r.status as 'approved' | 'declined'}`, to: text(r.proposedBy),
      title: text(r.title) || text(r.activityTitle) || text(r.payload?.title), note: text(r.reviewNote).slice(0, 1000) || undefined,
    };
  }
  if (kind === 'post') {
    const r = await read('blogs');
    if (r?.status === 'published') return { decision: 'post-published', to: text(r.authorId), title: text(r.title), path: newsPath({ id, title: text(r.title), slug: text(r.slug) }) };
    if (r?.status === 'draft') return { decision: 'post-returned', to: text(r.authorId), title: text(r.title) };
  }
  return null;
}

export async function POST(req: NextRequest) {
  const caller = await requireRole(req, [...MEMBER_ROLES]);
  if (!caller) return json({ error: 'unauthorized' }, 401);
  if (isRateLimited(`decided:${caller.uid}`, 40, 60_000)) return json({ error: 'too_many' }, 429);

  const body = await readJsonBody(req);
  const kind = text(body?.kind), id = text(body?.id), userId = text(body?.userId);
  if (!ID.test(id) || (kind === 'team' && !ID.test(userId))) return json({ error: 'invalid' }, 400);
  const app = adminApp();
  if (!app) return json({ error: 'unavailable' }, 503);

  try {
    const outcome = await outcomeOf(getFirestore(app), kind, id, userId, caller);
    if (!outcome || !outcome.title || !ID.test(outcome.to)) return json({ error: 'not_decided' }, 409);
    // Deciding your own request needs no email about it.
    if (outcome.to === caller.uid) return json({ ok: true, sent: false });

    const account = await getAuth(app).getUser(outcome.to).catch(() => null);
    // Only to an address its owner has confirmed.
    if (!account?.email || !account.emailVerified || account.disabled || !emailConfigured()) return json({ ok: true, sent: false });
    // Once per decision. A post can come back several times, a person can
    // rejoin a team: those may be emailed again later.
    const again = kind === 'post' ? HOUR : kind === 'team' ? DAY : 365 * DAY;
    if (!(await withinLimit(`decided:${kind}:${id}:${outcome.to}:${outcome.decision}`, 1, again))
        || !(await withinLimit(`decided-by:${caller.uid}`, 150, DAY))) return json({ ok: true, sent: false });

    const { decision, title, note, path } = outcome;
    const sent = await sendEmail(decisionEmail({ decision, email: account.email, title, note, path }));
    return json({ ok: true, sent: sent.ok });
  } catch (err) {
    console.error('[decided] failed:', (err as { code?: string } | null)?.code ?? err);
    return json({ error: 'unavailable' }, 503);
  }
}
