'use client';

/* Vercel Web Analytics and Speed Insights: page views, and how fast pages
 * load for real visitors, without cookies or personal data; they only report
 * from the live site. Addresses are reported without what follows ? or #:
 * links in our emails carry one-time codes there (a new password, confirming
 * an address, the newsletter), which must not end up in any statistics. */
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';

const withoutSecrets = <E extends { url: string }>(event: E): E => ({ ...event, url: event.url.split(/[?#]/)[0] });

export default function SiteStats() {
  return (
    <>
      <Analytics beforeSend={withoutSecrets} />
      <SpeedInsights beforeSend={withoutSecrets} />
    </>
  );
}
