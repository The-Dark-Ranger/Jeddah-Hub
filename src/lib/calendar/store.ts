'use client';

/* Calendar data: the events (calendar_events in Firestore) and the names of
 * the members and initiatives they mention. One shared copy feeds the navbar
 * shortcut and the Calendar page, so the database is read once. It starts the
 * first time a signed-in member needs it and then stays live: an event
 * someone else adds appears without reloading. Who may write what is decided
 * by firestore.rules (calendar_events); the screens only offer what the rules
 * allow (see access.ts). After each change the server is asked to copy it to
 * the hub's Google Calendar, which sends the invites (lib/calendarGoogle.ts). */
import { useEffect, useSyncExternalStore } from 'react';
import {
  arrayUnion, collection, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where,
  type DocumentData, type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { memberId, type MemberEntry } from '@/lib/types';
import { slugify } from '@/lib/slug';
import { isEveryoneRole } from './everyone';
import { addDays, hubToday } from './occurrences';
import type { CalendarEvent, CalendarKind, InviteReply } from './types';

export interface DirectoryPerson { name: string; nameAr?: string; hidden?: boolean; /** Invited to "everyone" events. */ everyone?: boolean }
export interface DirectoryInitiative { title: string; titleAr?: string; team: string[]; leads: string[]; archived: boolean }

/** Whether the hub's Google Calendar is linked (calendar_settings/google). */
export interface GoogleLink { connected: boolean; email?: string; error?: string }

interface State {
  status: 'idle' | 'loading' | 'ready' | 'error';
  google: GoogleLink;
  events: CalendarEvent[];
  people: Record<string, DirectoryPerson>;
  initiatives: Record<string, DirectoryInitiative>;
  /** When this member last looked at the calendar (ms): newer events count as new. */
  seenAt: number | null;
  /** The same, as it was when the calendar loaded, so "New" tags stay put while it's open. */
  newSince: number | null;
}

/** How far back the calendar reads: past events older than this aren't shown. */
const HISTORY_DAYS = 180;

const EMPTY: State = { status: 'idle', google: { connected: false }, events: [], people: {}, initiatives: {}, seenAt: null, newSince: null };
let state: State = EMPTY;
let stopEvents: Unsubscribe | null = null;
let stopGoogle: Unsubscribe | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach(l => l());
}

const REPLIES: InviteReply[] = ['yes', 'no', 'maybe'];

/** A stored calendar_events document as the screens use it. */
function toEvent(id: string, d: DocumentData): CalendarEvent {
  const replies: Record<string, string> = d.replies ?? {};
  const known = Object.fromEntries(Object.entries(replies).filter(([, r]) => REPLIES.includes(r as InviteReply))) as Record<string, InviteReply>;
  return {
    id,
    title: d.title ?? '',
    kind: d.kind as CalendarKind,
    initiativeId: d.initiativeId || undefined,
    startDate: d.startDate,
    endDate: d.endDate ?? d.startDate,
    startTime: d.startTime || undefined,
    endTime: d.endTime || undefined,
    weekly: !!d.weekly,
    skipDates: d.skipDates ?? [],
    location: d.location || undefined,
    notes: d.notes || undefined,
    people: (d.people ?? []).map((p: { userId: string; role: 'team' | 'guest' }) => ({
      userId: p.userId,
      role: p.role === 'team' ? 'team' : 'guest',
      reply: REPLIES.includes(replies[p.userId] as InviteReply) ? (replies[p.userId] as InviteReply) : 'none',
    })),
    hasReplies: Object.keys(replies).length > 0,
    synced: !!d.google?.hash,
    syncFailed: d.google?.failed === true,
    outsideGuests: typeof d.outsideGuests === 'number' ? d.outsideGuests : undefined,
    // Copied from the hub's Google Calendar by the server (see calendarGoogle.ts).
    source: d.source === 'invite' ? 'invite' : 'site',
    organizerName: d.source === 'invite' ? (d.organizerName || '') : undefined,
    createdBy: d.createdBy,
    allMembers: d.allMembers === true,
    replies: known,
    createdAt: typeof d.createdAt?.toMillis === 'function' ? d.createdAt.toMillis() : undefined,
  };
}

/** When this member last looked at the calendar, on any device (calendar_seen/{uid}).
 *  The first time ever, from now: nothing counts as new yet. */
async function readSeen(uid: string): Promise<number> {
  const snap = await getDoc(doc(db, 'calendar_seen', uid)).catch(() => null);
  const at = snap?.get('at');
  if (typeof at?.toMillis === 'function') return at.toMillis();
  void setDoc(doc(db, 'calendar_seen', uid), { at: serverTimestamp() }).catch(() => {});
  return Date.now();
}

/** A visible Hub Activity with a start date, as a read-only Hub event (a
 *  Public tag, and a link to its page). Edited on the activity, never here. */
function activityEvent(id: string, d: DocumentData): CalendarEvent | null {
  if (d.active !== true || typeof d.startsAt !== 'string') return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(d.startsAt);
  if (!m || typeof d.title !== 'string' || !d.title) return null;
  return {
    id: `activity-${id}`, title: d.title, kind: 'hub', startDate: m[1], endDate: m[1], startTime: m[2],
    location: typeof d.location === 'string' && d.location ? d.location : undefined,
    people: [], source: 'activity', activitySlug: typeof d.slug === 'string' && d.slug ? d.slug : slugify(d.title),
  };
}

/** Reads the names once and starts listening to the events. */
async function start(uid: string) {
  if (state.status === 'loading' || state.status === 'ready') return;
  set({ status: 'loading' });
  try {
    const [profiles, inits, seenAt] = await Promise.all([getDocs(collection(db, 'public_profiles')), getDocs(collection(db, 'initiatives')), readSeen(uid)]);
    set({ seenAt, newSince: seenAt });
    const people: State['people'] = {};
    profiles.forEach(p => {
      const d = p.data();
      people[p.id] = { name: d.displayName || '', nameAr: d.displayNameAr || undefined, hidden: d.hidden === true, everyone: isEveryoneRole(d.role) };
    });
    const initiatives: State['initiatives'] = {};
    const activities: CalendarEvent[] = [];
    inits.forEach(i => {
      const d = i.data();
      if (d.type === 'hub_activity') { // Hub Activities aren't initiatives, but are on the calendar
        const e = activityEvent(i.id, d);
        if (e) activities.push(e);
        return;
      }
      initiatives[i.id] = {
        title: d.title || '',
        titleAr: d.titleAr || undefined,
        team: ((d.members ?? []) as MemberEntry[]).map(memberId).filter(Boolean),
        leads: d.leads ?? [],
        archived: d.status === 'archived' || d.archived === true,
      };
    });
    set({ people, initiatives });
    const from = addDays(hubToday(), -HISTORY_DAYS);
    stopEvents = onSnapshot(
      query(collection(db, 'calendar_events'), where('endDate', '>=', from)),
      // Events marked deleted wait for the server to cancel their invites; they're already gone here.
      // Hidden: a Google Calendar event a curator took off the members' calendar.
      snap => set({ status: 'ready', events: [...snap.docs.filter(e => e.get('deleted') !== true && e.get('hidden') !== true).map(e => toEvent(e.id, e.data())), ...activities] }),
      () => set({ status: 'error' }),
    );
    stopGoogle = onSnapshot(doc(db, 'calendar_settings', 'google'), snap => {
      const d = snap.data();
      set({ google: { connected: d?.connected === true, email: d?.email, error: d?.error ?? undefined } });
    }, () => {});
    // Catch up anything that didn't reach Google, and read new replies (the server does this at most every few minutes).
    sync();
  } catch {
    set({ status: 'error' });
  }
}

/** Signing out: forget everything, so the next member starts clean. */
function stop() {
  stopEvents?.();
  stopGoogle?.();
  stopEvents = stopGoogle = null;
  set(EMPTY);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The calendar's data, loaded when a signed-in member first needs it. */
export function useCalendarStore(): State {
  const { user } = useAuth();
  const uid = user?.uid;
  useEffect(() => {
    if (uid) start(uid); else if (state.status !== 'idle') stop();
  }, [uid]);
  return useSyncExternalStore(subscribe, () => state, () => EMPTY);
}

/** Firestore refuses undefined values, so empty fields are left out. */
function clean(e: CalendarEvent, uid: string): DocumentData {
  const out: DocumentData = {
    title: e.title, kind: e.kind, startDate: e.startDate, endDate: e.endDate,
    weekly: !!e.weekly, skipDates: e.skipDates ?? [],
    people: e.people.map(p => ({ userId: p.userId, role: p.role })),
    createdBy: e.createdBy || uid,
  };
  if (e.initiativeId) out.initiativeId = e.initiativeId;
  if (e.startTime) out.startTime = e.startTime;
  if (e.endTime) out.endTime = e.endTime;
  if (e.location) out.location = e.location;
  if (e.notes) out.notes = e.notes;
  if (e.outsideGuests !== undefined) out.outsideGuests = e.outsideGuests;
  out.allMembers = !!e.allMembers; // written either way, so switching it off on an edit sticks
  return out;
}

/** Asks the server to copy a change to the hub's Google Calendar. Never fails
 *  the save: if it doesn't get through, the server's next check catches up. */
async function sync(id?: string) {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/calendar/sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(id ? { id } : {}),
    });
  } catch { /* the next check catches up */ }
}

export const calendarActions = {
  /** A fresh id for a new event. */
  newId: () => doc(collection(db, 'calendar_events')).id,
  /** Adds or replaces an event. `isNew` stamps createdAt; replies are never sent from here. */
  async save(e: CalendarEvent, uid: string, isNew: boolean) {
    const data = clean(e, uid);
    if (isNew) await setDoc(doc(db, 'calendar_events', e.id), { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    else await updateDoc(doc(db, 'calendar_events', e.id), { ...data, updatedAt: serverTimestamp() });
    void sync(e.id);
  },
  /** Marks it deleted; the server cancels its invites and removes it. */
  async remove(id: string) {
    await updateDoc(doc(db, 'calendar_events', id), { deleted: true, updatedAt: serverTimestamp() });
    void sync(id);
  },
  /** Takes an event copied from the hub's Google Calendar off the members'
   *  calendar; it stays in Google, and the next copy keeps it hidden. */
  async hide(id: string) {
    await updateDoc(doc(db, 'calendar_events', id), { hidden: true, updatedAt: serverTimestamp() });
  },
  async skipWeek(id: string, date: string) {
    await updateDoc(doc(db, 'calendar_events', id), { skipDates: arrayUnion(date), updatedAt: serverTimestamp() });
    void sync(id);
  },
  /** The member has seen the calendar now: what's there stops counting as new (on every device). */
  markSeen(uid: string) {
    set({ seenAt: Date.now() });
    void setDoc(doc(db, 'calendar_seen', uid), { at: serverTimestamp() }).catch(() => {});
  },
  /** Curators: Google's sign-in page for linking the hub's account. */
  async linkGoogle(locale: string): Promise<string | null> {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return null;
    const res = await fetch('/api/calendar/google/link', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ locale }),
    });
    return res.ok ? ((await res.json()).url as string) : null;
  },
};
