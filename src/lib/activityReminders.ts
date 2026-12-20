/* The day-before reminder to everyone who registered for an activity and
 * left an email address (server only; run by api/jobs/activity-reminders).
 *
 * Each registration is claimed before its email goes out (`remindedFor`, the
 * start it was reminded of), so runs that overlap or repeat never send twice.
 * A failed email gives the claim back, for a later run the same day. If the
 * activity moves to another date, people are reminded again. */
import { FieldValue, getFirestore, type DocumentReference } from 'firebase-admin/firestore';
import type { App } from 'firebase-admin/app';
import { jeddahDay } from './activityTime';
import { sendEmail } from './email';
import { activityEmail, type EmailedActivity } from './emails/activity';
import { USE_EMULATORS } from './emulators';
import { isValidEmail } from './validateEmail';

/** Resend takes two emails a second, and the job has five minutes. */
const PAUSE_MS = USE_EMULATORS ? 0 : 600;
const MAX_PER_RUN = 250;
/** Someone who registered this recently has just had the confirmation. */
const JUST_REGISTERED_MS = 12 * 60 * 60_000;

export async function sendActivityReminders(app: App, now = new Date()): Promise<{ sent: number; failed: number; left: number }> {
  const db = getFirestore(app);
  const tomorrow = jeddahDay(now, 1);
  const found = await db.collection('initiatives')
    .where('startsAt', '>=', `${tomorrow}T00:00`).where('startsAt', '<=', `${tomorrow}T23:59`)
    .select('type', 'title', 'slug', 'date', 'startsAt', 'location', 'active', 'archived').get();
  const activities = found.docs.filter(d => d.get('type') === 'hub_activity' && d.get('active') !== false && d.get('archived') !== true);

  let sent = 0, failed = 0, left = 0;
  for (const doc of activities) {
    const activity = { id: doc.id, ...doc.data() } as EmailedActivity & { startsAt: string };
    const responses = await db.collection('activity_responses').where('activityId', '==', doc.id).get();
    for (const r of responses.docs) {
      const email = r.get('submitterEmail');
      if (r.get('formType') === 'feedback' || typeof email !== 'string' || !isValidEmail(email)) continue;
      if (r.get('remindedFor') === activity.startsAt || now.getTime() - Date.parse(r.get('submittedAt')) < JUST_REGISTERED_MS) continue;
      if (sent + failed >= MAX_PER_RUN) { left++; continue; }
      const before = await claim(r.ref, activity.startsAt);
      if (before === null) continue;
      const result = await sendEmail(activityEmail({
        kind: 'reminder', lang: r.get('locale') === 'ar' ? 'ar' : 'en', email, name: r.get('submitterName'), activity,
      }));
      if (result.ok) sent++;
      else { failed++; await r.ref.update({ remindedFor: before || FieldValue.delete() }); }
      if (PAUSE_MS) await new Promise(done => setTimeout(done, PAUSE_MS));
    }
  }
  return { sent, failed, left };
}

/** Marks a registration as reminded of `startsAt`. Null when another run got
 *  there first (or it's gone); otherwise what it said before. */
function claim(ref: DocumentReference, startsAt: string): Promise<string | null> {
  return ref.firestore.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('remindedFor') === startsAt) return null;
    tx.update(ref, { remindedFor: startsAt });
    return String(snap.get('remindedFor') ?? '');
  });
}
