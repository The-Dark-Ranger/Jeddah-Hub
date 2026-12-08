import type { NextConfig } from "next";
import createNextIntlPlugin from 'next-intl/plugin';
import { withBotId } from 'botid/next/config';
import { EMBED_CSP } from './src/lib/embedPolicy';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// The Content Security Policy. What it allows, and why:
//  - scripts: the site's own, plus Google reCAPTCHA v3 (google.com and
//    gstatic.com, added on demand by src/lib/recaptcha.ts). 'unsafe-inline'
//    stays because Next.js streams each page's data in inline <script> tags;
//    removing it needs a per-request nonce, which turns off the CDN caching
//    of every public page. React escapes all text, inline event handlers are
//    refused (script-src-attr 'none') and links are checked
//    (src/lib/sanitize.ts), so injected markup has no way to run.
//  - connect: exactly the hosts Firebase Auth (identitytoolkit, securetoken)
//    and Firestore call, plus reCAPTCHA, so injected code would have no
//    wildcard Google host to send data to.
//  - images: any https address plus data:, because members may link a photo
//    hosted elsewhere and older photos are stored inline.
//  - no plugins (object-src 'none'), no framing by other sites
//    (frame-ancestors 'none'), and forms only post to this site.
// In development only, 'unsafe-eval' lets React's debugging tools run (they
// call eval(), which a production build never does).
const isDev = process.env.NODE_ENV !== 'production';
// Local test runs talk to Firebase's emulators (src/lib/emulators.ts).
const emulatorHosts = isDev && process.env.NEXT_PUBLIC_USE_EMULATORS === '1'
  ? ' http://127.0.0.1:9099 http://127.0.0.1:8085 ws://127.0.0.1:8085'
  : '';

const CSP = [
  "default-src 'self'",
  // In development, Vercel Analytics and Speed Insights load debug versions
  // from va.vercel-scripts.com; a deployed site serves them from /_vercel/.
  `script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval' https://va.vercel-scripts.com " : ''}https://www.google.com https://www.gstatic.com`,
  // No inline event-handler attributes (onerror=, onclick=…): React never
  // writes them, so even injected HTML can't run code through them.
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: https:",
  // No Realtime Database here, so no firebaseio.com.
  `connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google.com https://www.gstatic.com${emulatorHosts}`,
  // 'self': a Hub Activity's uploaded page, framed from /api/embed/<id>,
  // which is itself sandboxed (src/lib/embedPolicy.ts).
  "frame-src 'self' https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  // Forms on this site only ever post to itself (fetch calls aren't affected).
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Never let a stray http:// asset load on the https site.
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ');

// The site uses none of these powerful features, deny them outright so an
// injected third-party script couldn't request them either.
const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()',
  'magnetometer=()', 'gyroscope=()', 'accelerometer=()', 'browsing-topics=()',
].join(', ');

const nextConfig: NextConfig = {
  // Don't advertise the framework/version in an X-Powered-By header.
  poweredByHeader: false,
  // The Excel exports run in the browser (exceljs' own prebuilt copy). The
  // server only renders those pages, so it loads exceljs as a plain package
  // instead of bundling its Node source, whose zip reader mentions optional
  // packages (an S3 client) that aren't installed.
  serverExternalPackages: ['exceljs'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'Content-Security-Policy', value: CSP },
          { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
          // Isolates the browsing context from cross-origin openers while
          // still allowing OAuth-style sign-in popups (Firebase Auth).
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
      {
        // API responses carry per-request data and should never be cached
        // by a shared cache, except /api/media and /api/img, which serve
        // immutable photos with their own long-lived Cache-Control, and
        // /api/embed/<id>[/<file>], an activity's immutable uploaded page or site.
        source: '/api/:path((?!media/|img/|embed/[A-Za-z0-9]{20}(?:$|/)).*)',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        // Members-only, sign-in and email-link pages stay out of search engines (and so
        // out of search-based reconnaissance), not just out of robots.txt.
        source: '/:locale(en|ar)/:area(dashboard|login|unsubscribe|newsletter)/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        // An activity's uploaded page: sandboxed, and framed only by this
        // site (the last matching entry wins, so these replace the strict
        // framing headers above for this path only).
        source: '/api/embed/:id([A-Za-z0-9]{20})',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: EMBED_CSP },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        // The other pages and files of an uploaded site, the same way.
        source: '/api/embed/:id([A-Za-z0-9]{20})/:file*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: EMBED_CSP },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
    ];
  },
};

// withBotId adds the same-origin paths Vercel BotID's invisible challenge
// loads through (with their own framing headers, which override the strict
// ones above for those paths only); see src/lib/botCheck.ts.
export default withBotId(withNextIntl(nextConfig));
