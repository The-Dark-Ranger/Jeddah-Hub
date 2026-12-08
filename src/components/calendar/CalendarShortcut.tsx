'use client';

/* Calendar: the calendar icon in the navbar, shown to signed-in members on
 * every page. A red badge counts events added since the member last looked
 * (on any device); otherwise a quiet one counts this week's events. Tapping it
 * opens what's new and This week without leaving the page, with a link to the
 * full Calendar. Closing it counts the new ones as seen. */
import { useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import ModalPortal from '@/components/ModalPortal';
import { useCalendarFormat } from '@/lib/calendar/format';
import { addDays, clashesByOccurrence, expandOccurrences, findClashes, hubToday, occursOn } from '@/lib/calendar/occurrences';
import { calendarActions, useCalendarStore } from '@/lib/calendar/store';
import type { Occurrence } from '@/lib/calendar/types';
import EventDetails from './EventDetails';
import { Icon } from './Icon';
import Sheet from './Sheet';
import { DayGroup, EventRow, MarksContext } from './Views';
import styles from './Calendar.module.css';

export const CALENDAR_HREF = '/dashboard/shaper/calendar';

export default function CalendarShortcut() {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const router = useRouter();
  const { events, seenAt } = useCalendarStore();
  const uid = useAuth().user?.uid ?? '';
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Occurrence | null>(null);
  const [toast, setToast] = useState('');

  const today = hubToday();
  const end = addDays(today, 6);
  const occs = useMemo(() => expandOccurrences(events, today, end), [events, today, end]);
  const clashMap = useMemo(() => clashesByOccurrence(findClashes(occs)), [occs]);
  const clashKeys = useMemo(() => new Set(clashMap.keys()), [clashMap]);
  const days: string[] = [];
  for (let d = today; d <= end; d = addDays(d, 1)) if (occs.some(o => occursOn(o, d))) days.push(d);

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2200); };

  // Added by someone else since this member last looked; listed by their (next) date.
  const fresh = seenAt === null ? [] : events.filter(e => e.createdAt !== undefined && e.createdAt > seenAt && e.createdBy !== uid);
  const [shownNew, setShownNew] = useState<string[]>([]);
  const newOccs = useMemo(() => shownNew.map(id => events.find(e => e.id === id)).filter(e => !!e)
    .map(e => expandOccurrences([e], e.weekly && e.startDate < today ? today : e.startDate, addDays(today, 400))[0]
      ?? { event: e, key: `${e.id}@${e.startDate}`, date: e.startDate, endDate: e.endDate }), [shownNew, events, today]);
  const openPanel = () => { setShownNew(fresh.map(e => e.id)); setOpen(true); };
  const closePanel = () => { setOpen(false); if (fresh.length && uid) calendarActions.markSeen(uid); };

  return (
    <>
      <button type="button" className={styles.shortcut} onClick={openPanel}
        aria-label={`${t('shortcutLabel')}: ${f.number(occs.length)}${fresh.length ? ` · ${t('newCount', { shown: f.number(fresh.length) })}` : ''}`} title={t('shortcutLabel')}>
        <Icon name="calendar" size={17} />
        {fresh.length > 0
          ? <span className={styles.count} aria-hidden="true">{f.number(fresh.length)}</span>
          : occs.length > 0 && <span className={`${styles.count} ${styles.countQuiet}`} aria-hidden="true">{f.number(occs.length)}</span>}
      </button>

      {open && !detail && (
        <Sheet title={t('thisWeek')} onClose={closePanel}
          footer={<button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => { closePanel(); router.push(CALENDAR_HREF); }}>
            <Icon name="calendar" />{t('openCalendar')}
          </button>}>
          {newOccs.length > 0 && (
            <MarksContext.Provider value={{ today, nowMinutes: -1, newIds: new Set(shownNew), flashId: null }}>
              <section className={styles.newSection}>
                <h3 className={styles.dayLabel}><span className={styles.newTag}>{t('newTag')}</span>{t('newHeading')}</h3>
                {newOccs.map(o => <EventRow key={o.key} occ={o} day={o.date} clash={false} onOpen={() => setDetail(o)} showDate />)}
              </section>
            </MarksContext.Provider>
          )}
          <div className={styles.agenda}>
            {days.map(d => <DayGroup key={d} day={d} today={today} rows={occs.filter(o => occursOn(o, d))} clashKeys={clashKeys} onOpen={setDetail} />)}
            {!days.length && <p className={styles.empty}>{t('nothingThisWeek')}</p>}
          </div>
        </Sheet>
      )}
      {detail && (
        <EventDetails occ={detail} clashes={clashMap.get(detail.key) ?? []} onClose={() => setDetail(null)}
          onEdit={() => { setDetail(null); setOpen(false); router.push(CALENDAR_HREF); }} onToast={showToast} />
      )}
      {toast && <ModalPortal><div className={styles.toast} role="status">{toast}</div></ModalPortal>}
    </>
  );
}
