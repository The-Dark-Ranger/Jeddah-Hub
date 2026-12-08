'use client';

/* Dashboard Overview: "What's next", the next few events on the hub calendar
 * (the site's own and those from the hub's Google Calendar), so every member
 * sees what's coming without opening the Calendar. Each one opens on the
 * Calendar at its date. Reads the same live copy as the Calendar and the
 * navbar shortcut (lib/calendar/store.ts). */
import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { useCalendarFormat } from '@/lib/calendar/format';
import { addDays, expandOccurrences, hubNowMinutes, hubToday, isHappeningNow } from '@/lib/calendar/occurrences';
import { useCalendarStore } from '@/lib/calendar/store';
import styles from './DashboardHome.module.css';

/** How far ahead it looks, and how many it lists. */
const AHEAD_DAYS = 60;
const SHOWN = 5;

export default function UpcomingPanel() {
  const t = useTranslations('Calendar');
  const f = useCalendarFormat();
  const { status, events, newSince } = useCalendarStore();
  const today = hubToday();

  const next = useMemo(() => {
    const now = hubNowMinutes();
    const minutes = (hhmm?: string) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : -1);
    return expandOccurrences(events, today, addDays(today, AHEAD_DAYS))
      // Today's events that are already over drop off; ones on now stay.
      .filter(o => o.endDate > today || o.date > today || !o.event.startTime
        || isHappeningNow(o, today, now) || minutes(o.event.startTime) >= now)
      .sort((a, b) => a.date.localeCompare(b.date) || minutes(a.event.startTime) - minutes(b.event.startTime))
      .slice(0, SHOWN)
      .map(o => ({ o, now: isHappeningNow(o, today, now) }));
  }, [events, today]);

  return (
    <section className={styles.panel} aria-busy={status === 'loading' || status === 'idle'}>
      <div className={styles.panelHeader}>
        <h2 className={styles.panelTitle}>{t('nextTitle')}</h2>
        <Link href="/dashboard/shaper/calendar" className={styles.panelLink}>{t('openCalendar')}</Link>
      </div>
      {status === 'error' ? (
        <p className={styles.panelEmpty}>{t('nextFailed')}</p>
      ) : status !== 'ready' ? (
        <div className={styles.panelSkeleton}><span /><span /></div>
      ) : next.length === 0 ? (
        <p className={styles.panelEmpty}>{t('nothingUpcoming', { shown: f.number(AHEAD_DAYS) })}</p>
      ) : (
        <ul className={styles.nextList}>
          {next.map(({ o, now }) => {
            const e = o.event;
            const when = o.date !== o.endDate ? f.range(o.date, o.endDate)
              : e.startTime ? `${f.time(e.startTime)}${e.endTime ? ` – ${f.time(e.endTime)}` : ''}` : t('allDay');
            const isNew = !!newSince && !!e.createdAt && e.createdAt > newSince;
            return (
              <li key={o.key}>
                <Link href={`/dashboard/shaper/calendar?event=${encodeURIComponent(e.id)}&date=${o.date}`} className={styles.nextItem}>
                  <span className={`${styles.nextDate} ${styles[`next_${e.kind}`] ?? ''}`} aria-hidden="true">
                    <span>{f.date(o.date, { weekday: 'short' })}</span>
                    <b>{f.date(o.date, { day: 'numeric' })}</b>
                  </span>
                  <span className={styles.liveText}>
                    <span className={styles.liveTitle}>
                      {f.title(e)}
                      {now && <span className={styles.nextNow}>{t('now')}</span>}
                      {!now && isNew && <span className={styles.nextNew}>{t('newTag')}</span>}
                    </span>
                    <span className={styles.liveMeta}>
                      {/* The date in words for screen readers; the badge shows it to the eye. */}
                      <span className="sr-only">{f.dayLong(o.date)} · </span>
                      {[when, f.location(e)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
