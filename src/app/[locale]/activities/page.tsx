/* Every Hub Activity and workshop visitors can browse: what's on now, then
 * past ones, so an activity can still be found once it leaves the homepage. */
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/routing';
import WaveDivider from '@/components/WaveDivider';
import { getInitiatives } from '@/lib/publicData';
import { listedActivities, type ListedActivity } from '@/lib/listedActivities';
import { activityWhen } from '@/lib/activityTime';
import { safeColor } from '@/lib/activityTypes';
import { sizedPhoto } from '@/lib/sanitize';
import { activityPath } from '@/lib/slug';
import { alternateLanguages } from '@/lib/seo';
import styles from './ActivitiesList.module.css';

export const revalidate = 60;

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'ActivitiesPage' });
  return {
    title: t('title'), description: t('subtitle'),
    alternates: { canonical: `/${locale}/activities`, languages: alternateLanguages('/activities') },
  };
}

export default async function ActivitiesPage({ params }: Params) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: 'ActivitiesPage' });
  const all = await getInitiatives();
  const { current, past } = listedActivities(all ?? []);

  const card = (a: ListedActivity) => {
    const accent = safeColor(a.color);
    const when = activityWhen(a, locale);
    return (
      <li key={a.id}>
        <Link href={activityPath(a)} className={styles.card} style={accent ? { '--activity-accent': accent } as React.CSSProperties : undefined}>
          <span className={styles.media}>
            {a.imageUrl && (<>
              {/* The whole picture, with a blurred copy filling the frame. */}
              <img src={sizedPhoto(a.imageUrl, 384)} alt="" className={styles.backdrop} loading="lazy" decoding="async" />
              <img src={sizedPhoto(a.imageUrl, 768)} alt="" className={styles.picture} loading="lazy" decoding="async" />
            </>)}
            <span className={styles.kind}>{a.kind === 'workshop' ? t('workshop') : t('activity')}</span>
          </span>
          <div className={styles.body}>
            <h3 className={styles.title}>{a.title}</h3>
            {(a.subtitle || a.description) && <span className={styles.text}>{a.subtitle || a.description}</span>}
            {(when || a.location) && <span className={styles.meta}>{[when, a.location].filter(Boolean).join(' · ')}</span>}
          </div>
        </Link>
      </li>
    );
  };

  return (
    <main className={styles.page}>
      <section className={styles.header}>
        <div className={styles.headerContent}>
          <h1>{t('title')}</h1>
          <p>{t('subtitle')}</p>
        </div>
        <WaveDivider fill="var(--background)" className={styles.headerWave} />
      </section>
      <div className={styles.container}>
        <section aria-labelledby="activities-now">
          <h2 className={styles.sectionTitle} id="activities-now">{t('current')}</h2>
          {current.length > 0
            ? <ul className={styles.grid}>{current.map(card)}</ul>
            : <p className={styles.empty}>{all ? t('noneCurrent') : t('loadFailed')}</p>}
        </section>
        {past.length > 0 && (
          <section aria-labelledby="activities-past">
            <h2 className={styles.sectionTitle} id="activities-past">{t('past')}</h2>
            <ul className={styles.grid}>{past.map(card)}</ul>
          </section>
        )}
      </div>
    </main>
  );
}
