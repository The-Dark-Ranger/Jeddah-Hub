import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import {routing} from './i18n/routing';
import { isCrossSite } from './lib/formGuard';
import { withoutTracking } from './lib/seo';

const intl = createMiddleware(routing);

// Paths vulnerability scanners probe for (leaked secrets, source control,
// other platforms' admin panels, server-side scripts). None exist on this
// site; answering them with a bare, cacheable 404, no page, no framework
// markup, gives a scanner nothing to fingerprint and costs no render.
const SCANNER_PATH =
  /(?:^|\/)(?:\.(?:env|git|svn|hg|aws|ssh|vscode|idea|htaccess|htpasswd|DS_Store)|wp-[a-z]+|wordpress|xmlrpc|phpmyadmin|pma|cgi-bin|vendor|server-status|actuator|boaform|HNAP1|administrator|backup)(?:$|[/.?])/i;
const SCANNER_EXT = /\.(?:php\d?|aspx?|jsp|cgi|env|ini|bak|sql|old|swp|ya?ml|log|conf|config)$/i;

/** Methods that read; every other method changes something. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export default function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (SCANNER_PATH.test(path) || SCANNER_EXT.test(path)) {
    return new NextResponse(null, {
      status: 404,
      headers: { 'Cache-Control': 'public, max-age=86400', 'X-Robots-Tag': 'noindex' },
    });
  }
  // A change sent from another website's page (a forged cross-site
  // request) is refused before any route or page runs.
  if (!SAFE_METHODS.has(request.method) && isCrossSite(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  if (path.startsWith('/api/')) return NextResponse.next();
  // A page opened from a link with tracking tags (Instagram's utm_… and
  // fbclid) moves to the same address without them, so the link a visitor
  // copies or shares from the address bar stays short.
  if (SAFE_METHODS.has(request.method)) {
    const clean = withoutTracking(request.nextUrl);
    if (clean) return NextResponse.redirect(clean, 308);
  }
  // Pages, including short links without a language part
  // (/activities/<name>): those go on to the reader's language.
  return intl(request);
}

export const config = {
  matcher: [
    // Pages, with or without a language part (not files, Next's own
    // assets or Vercel's)
    '/((?!api|_next|_vercel|.*\\..*).*)',
    // Server routes: every change is checked for forged cross-site requests
    '/api/:path*',
    // Common scanner probes outside them
    '/((?:\\.(?:env|git|svn|hg|aws|ssh|vscode|idea|htaccess|htpasswd|DS_Store)|wp-|wordpress|xmlrpc|phpmyadmin|pma|cgi-bin|vendor|server-status|actuator|boaform|HNAP1|administrator|backup).*)',
    '/(.*\\.(?:php\\d?|aspx?|jsp|cgi|env|ini|bak|sql|old|swp|ya?ml|log|conf|config))',
  ],
};
