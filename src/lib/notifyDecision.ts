/* Asks the server to email a member what was just decided about their
 * request (api/requests/decided). Best effort: the decision is already
 * saved, and the member also sees it in their dashboard, so a failed email
 * is only logged. */
import { auth } from './firebase';

export type DecidedItem =
  | { kind: 'join' | 'leave' | 'initiative' | 'activity' | 'old-activity' | 'post'; id: string }
  /** Someone added to an initiative's team; `id` is the initiative. */
  | { kind: 'team'; id: string; userId: string };

export function notifyDecision(item: DecidedItem): void {
  void (async () => {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) return;
    const res = await fetch('/api/requests/decided', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(item),
      // Still sent if the reviewer moves on to another page.
      keepalive: true,
    });
    if (!res.ok) console.warn('[decision email] not sent:', res.status);
  })().catch(err => console.warn('[decision email] not sent:', err));
}
