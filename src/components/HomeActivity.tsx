'use client';

/* Home page: the current Hub Activities, one at a time with arrows. All of
   them sit side by side on a track that slides to the one shown. */
import { useEffect, useRef, useState } from 'react';
import { loadFirestore } from '@/lib/loadFirestore';
import { useLocale, useTranslations } from 'next-intl';
import { activityWhen } from '@/lib/activityTime';
import { Link } from '@/i18n/routing';
import styles from '@/app/[locale]/Home.module.css';
import WaveDivider from './WaveDivider';
import { slugify } from '@/lib/slug';
import { safeColor } from '@/lib/activityTypes';
import { safeExternalUrl, sizedPhoto } from '@/lib/sanitize';

interface Highlight { name: string; tag: string; }

export interface Activity {
  id: string;
  title: string;
  eyebrow?: string;
  subtitle?: string;
  description?: string;
  date?: string;
  startsAt?: string;
  location?: string;
  ctaText?: string;
  ctaUrl?: string;
  highlights?: Highlight[];
  active?: boolean;
  color?: string;
  imageUrl?: string;
  kind?: 'activity' | 'workshop';
  slug?: string;
}

function ActivityCard({ activity, t, eager }: { activity: Activity; t: ReturnType<typeof useTranslations>; eager: boolean }) {
  const hasHighlights = (activity.highlights?.length ?? 0) > 0;
  const hasAside = hasHighlights || !!activity.imageUrl;
  const when = activityWhen(activity, useLocale());
  const accent = safeColor(activity.color);
  const href = `/activities/${activity.slug || slugify(activity.title)}`;

  return (
    <div className={styles.container}>
      <div
        className={styles.retreatInner}
        style={!hasAside ? { gridTemplateColumns: '1fr' } : undefined}
      >
        <div className={styles.retreatText}>
          {activity.eyebrow && (
            <p className={styles.retreatEyebrow}>{activity.eyebrow}</p>
          )}
          <h2 className={styles.retreatTitle}>{activity.title}</h2>
          {activity.subtitle && (
            <p className={styles.retreatSubtitle}>{activity.subtitle}</p>
          )}
          {activity.description && (
            <p className={styles.retreatDesc}>{activity.description}</p>
          )}
          {(when || activity.location) && (
            <div className={styles.retreatMeta}>
              {when && (
                <span className={styles.retreatMetaItem}>{when}</span>
              )}
              {when && activity.location && (
                <span className={styles.retreatMetaDot} />
              )}
              {activity.location && (
                <span className={styles.retreatMetaItem}>{activity.location}</span>
              )}
            </div>
          )}
          <div className={styles.retreatBtnRow}>
            {activity.ctaText && safeExternalUrl(activity.ctaUrl) && (
              <a
                href={safeExternalUrl(activity.ctaUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.retreatBtn + (accent ? ' ' + styles.retreatBtnAccent : '')}
              >
                {activity.ctaText}
                <svg className="flip-rtl" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="5" y1="12" x2="19" y2="12"/>
                  <polyline points="12 5 19 12 12 19"/>
                </svg>
              </a>
            )}
            <Link href={href} className={styles.retreatBtnSecondary}>
              {t('viewActivityDetails')}
            </Link>
          </div>
        </div>

        {hasAside && (
          <div className={styles.retreatAside}>
            {activity.imageUrl && (
              // The picture opens the activity too. The View Details button
              // is its keyboard and screen-reader route, so this one stays
              // out of the tab order.
              <Link href={href} className={styles.retreatMedia} tabIndex={-1} aria-hidden="true">
                {/* A blurred copy fills the frame, so the whole picture shows
                    at any shape without bars or cropping. */}
                <img src={sizedPhoto(activity.imageUrl, 768)} alt="" className={styles.retreatMediaBackdrop} loading={eager ? 'eager' : 'lazy'} decoding="async" />
                <img src={sizedPhoto(activity.imageUrl, 768)} alt="" className={styles.retreatMediaImg} loading={eager ? 'eager' : 'lazy'} decoding="async" />
              </Link>
            )}
            {hasHighlights && (
              <div className={styles.retreatVenues}>
                <p className={styles.retreatVenuesTitle}>{t('activityHighlightsLabel')}</p>
                <div className={styles.retreatVenuesGrid}>
                  {activity.highlights!.map(h => (
                    <div key={h.name} className={styles.retreatVenueCard}>
                      <div className={styles.retreatVenueName}>{h.name}</div>
                      <div className={styles.retreatVenueTag}>{h.tag}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** createdAt may be an ISO string (server-loaded) or a Firestore Timestamp. */
function timeOf(v: unknown): number {
  if (typeof v === 'string') return Date.parse(v) || 0;
  return (v as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
}

/** Active Hub Activities, newest first. */
function activeActivities(docs: (Activity & { createdAt?: unknown })[]): Activity[] {
  return docs.filter(a => a.active === true).sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
}

/** `initial`: Hub Activity docs loaded on the server (see HomeSections);
 *  when absent they are fetched in the browser instead. */
export default function HomeActivity({ initial }: { initial?: Activity[] }) {
  const t = useTranslations('HomePage');
  const [activities, setActivities] = useState<Activity[] | 'loading'>(() => (initial ? activeActivities(initial) : 'loading'));
  const [index, setIndex] = useState(0);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    if (initial) return;
    // db can be undefined if Firebase failed to initialize (missing env
    // vars), collection()/query() throw synchronously in that case. Building
    // the query inside this initial .then() turns that throw into a normal
    // promise rejection, so the final .catch() below handles it the same way
    // it already handles a getDocs() failure, keeping the homepage rendering.
    loadFirestore()
      .then(({ collection, getDocs, query, where, db }) => getDocs(query(collection(db, 'initiatives'), where('type', '==', 'hub_activity'))))
      .then(snap => setActivities(activeActivities(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Activity, 'id'>) })))))
      .catch(() => setActivities([]));
  }, [initial]);

  // Hold the section's space while loading, so it doesn't pop in later and
  // push everything below it down mid-scroll.
  if (activities === 'loading') return (
    <section className={styles.retreatSection} aria-busy="true">
      <WaveDivider flip fill="var(--card-bg)" backdrop="var(--background)" />
      <div className={styles.retreatPlaceholder} />
      <WaveDivider fill="var(--background)" />
    </section>
  );

  const current = activities[index] as Activity | undefined;
  const accent = safeColor(current?.color);

  const goPrev = () => setIndex(i => (i - 1 + activities.length) % activities.length);
  const goNext = () => setIndex(i => (i + 1) % activities.length);

  return (
    <section
      className={styles.retreatSection + (accent ? ' ' + styles.retreatSectionAccent : '')}
      style={accent ? { '--activity-accent': accent } as React.CSSProperties : undefined}
    >
      <WaveDivider flip fill="var(--card-bg)" backdrop="var(--background)" />

      {activities.length > 0 ? (
        <>
          <div
            className={styles.retreatStage}
            onTouchStart={e => { touchX.current = e.touches[0].clientX; }}
            onTouchEnd={e => {
              const start = touchX.current;
              touchX.current = null;
              if (start === null || activities.length < 2) return;
              const dx = e.changedTouches[0].clientX - start;
              if (Math.abs(dx) < 50) return;
              // Swiping toward the reading direction's start shows the next one.
              const rtl = document.documentElement.dir === 'rtl';
              if ((dx < 0) !== rtl) goNext(); else goPrev();
            }}
          >
            <div className={styles.retreatViewport}>
              <div className={styles.retreatTrack} style={{ '--slide': index } as React.CSSProperties}>
                {activities.map((a, i) => (
                  <div key={a.id} className={styles.retreatSlide} inert={i !== index} data-slide>
                    {/* The one shown and its neighbours load straight away,
                        so a picture never pops in mid-slide. */}
                    <ActivityCard activity={a} t={t} eager={Math.abs(i - index) <= 1 || Math.abs(i - index) === activities.length - 1} />
                  </div>
                ))}
              </div>
            </div>
            {activities.length > 1 && (
              <>
                <button type="button" className={styles.retreatSideArrow + ' ' + styles.retreatSidePrev} onClick={goPrev} aria-label={t('previousActivity')}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
                </button>
                <button type="button" className={styles.retreatSideArrow + ' ' + styles.retreatSideNext} onClick={goNext} aria-label={t('nextActivity')}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <span className={styles.retreatCounter} aria-live="polite">{index + 1} / {activities.length}</span>
              </>
            )}
          </div>

          {activities.length > 1 && (
            <div className={styles.container}>
              <div className={styles.retreatSlider}>
                <button
                  type="button"
                  className={styles.retreatSliderArrow}
                  onClick={goPrev}
                  aria-label={t('previousActivity')}
                >
                  <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="15 18 9 12 15 6"/>
                  </svg>
                </button>
                <div className={styles.retreatSliderDots}>
                  {activities.map((a, i) => (
                    <button
                      key={a.id}
                      type="button"
                      className={styles.retreatSliderDot + (i === index ? ' ' + styles.retreatSliderDotActive : '')}
                      onClick={() => setIndex(i)}
                      aria-label={`${t('goToSlide')} ${i + 1}`}
                      aria-current={i === index}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className={styles.retreatSliderArrow}
                  onClick={goNext}
                  aria-label={t('nextActivity')}
                >
                  <svg className="flip-rtl" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="9 18 15 12 9 6"/>
                  </svg>
                </button>
              </div>
            </div>
          )}
          <p className={styles.allActivitiesRow}><Link href="/activities" className={styles.allActivities}>{t('allActivities')}</Link></p>
        </>
      ) : (
        <div className={styles.container}>
          <div className={styles.stayTunedInner}>
            <div className={styles.stayTunedIcon} aria-hidden="true">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
              </svg>
            </div>
            <h2 className={styles.stayTunedTitle}>{t('stayTunedTitle')}</h2>
            <p className={styles.stayTunedDesc}>{t('stayTunedDesc')}</p>
            <Link href="/activities" className={styles.allActivities}>{t('allActivities')}</Link>
          </div>
        </div>
      )}

      <WaveDivider fill="var(--background)" />
    </section>
  );
}
