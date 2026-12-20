'use client';

import { Link, usePathname } from '@/i18n/routing';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/context/AuthContext';
import ThemeLogo from './ThemeLogo';
import WefLogo from './WefLogo';
import PatternDivider from './PatternDivider';
import styles from './Footer.module.css';

// The Global Shapers Community's first year; the current one is read when
// the page renders.
const FOUNDING_YEAR = 2011;

function FooterLink({ href, label, external }: { href: string; label: string; external?: boolean }) {
  if (external || href.startsWith('http')) {
    return (
      <a href={href} className={styles.link} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    );
  }
  return <Link href={href} className={styles.link}>{label}</Link>;
}

export default function Footer() {
  const t  = useTranslations('Footer');
  const tn = useTranslations('Navigation');
  const tw = useTranslations('Wef');
  const pathname = usePathname();
  const currentYear = new Date().getFullYear();
  const { user } = useAuth();
  // Members at work need the way to help and the small print, not the
  // public site's sections again: the dashboard gets the bottom bar only.
  const inDashboard = pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  // The join CTA is redundant on the page it links to and where members sign in.
  const showCta = !pathname.startsWith('/become-a-shaper') && !pathname.startsWith('/login');

  const EXPLORE_LINKS = [
    { href: '/',                label: tn('home') },
    { href: '/about',           label: tn('about') },
    { href: '/projects',        label: tn('projects') },
    { href: '/activities',      label: tn('activities') },
    { href: '/news',            label: tn('news') },
    { href: '/contact',         label: tn('contact') },
  ];

  const INVOLVED_LINKS = [
    { href: '/become-a-shaper', label: tn('becomeShaper') },
    { href: '/contact',         label: t('partnerWithUs') },
  ];

  const COMMUNITY_LINKS = [
    { href: 'https://www.globalshapers.org', label: t('globalShapersLink'), external: true },
    { href: 'https://www.weforum.org',       label: t('wefLink'),           external: true },
    user ? { href: '/dashboard', label: tn('dashboard') } : { href: '/login', label: tn('login') },
  ];

  return (
    <footer className={styles.footer}>
      {!inDashboard && (<>
      <PatternDivider />
      {showCta && (
        <div className={styles.ctaBand}>
          <div className={styles.ctaInner}>
            <div>
              <p className={styles.ctaTitle}>{t('ctaTitle')}</p>
              <p className={styles.ctaText}>{t('ctaText')}</p>
            </div>
            <div className={styles.ctaActions}>
              <Link href="/become-a-shaper" className={styles.ctaPrimary}>{tn('becomeShaper')}</Link>
              <Link href="/contact" className={styles.ctaSecondary}>{t('partnerWithUs')}</Link>
            </div>
          </div>
        </div>
      )}

      <div className={styles.inner}>

        {/* Brand column */}
        <div className={styles.brand}>
          <Link href="/" className={styles.logoWrap}>
            <ThemeLogo className={styles.logo} />
          </Link>
          <p className={styles.tagline}>{t('tagline')}</p>
          <p className={styles.location}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
            {t('location')}
          </p>
          <p className={styles.description}>{t('description')}</p>
          <div className={styles.socials}>
            <a href="https://www.linkedin.com/company/global-shapers-jeddah-hub" target="_blank" rel="noopener noreferrer" className={styles.socialIcon} aria-label="LinkedIn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
              </svg>
            </a>
            <a href="https://x.com/JeddahHub" target="_blank" rel="noopener noreferrer" className={styles.socialIcon} aria-label="X / Twitter">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
              </svg>
            </a>
            <a href="https://www.instagram.com/jeddahhub" target="_blank" rel="noopener noreferrer" className={styles.socialIcon} aria-label="Instagram">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
              </svg>
            </a>
          </div>
        </div>

        {/* Explore column */}
        <div className={styles.col}>
          <h2 className={styles.colTitle} id="footer-explore">{t('explore')}</h2>
          <nav className={styles.linkList} aria-labelledby="footer-explore">
            {EXPLORE_LINKS.map(l => <FooterLink key={l.href} {...l} />)}
          </nav>
        </div>

        {/* Get Involved column */}
        <div className={styles.col}>
          <h2 className={styles.colTitle} id="footer-involved">{t('getInvolved')}</h2>
          <nav className={styles.linkList} aria-labelledby="footer-involved">
            {INVOLVED_LINKS.map(l => <FooterLink key={l.label} {...l} />)}
          </nav>
        </div>

        {/* Community column */}
        <div className={styles.col}>
          <h2 className={styles.colTitle} id="footer-community">{t('community')}</h2>
          <nav className={styles.linkList} aria-labelledby="footer-community">
            {COMMUNITY_LINKS.map(l => <FooterLink key={l.label} {...l} />)}
          </nav>
        </div>

      </div>

      {/* Network strip, the hub's place in the Global Shapers / WEF family */}
      <div className={styles.network}>
        <div className={styles.networkInner}>
          <a href="https://www.weforum.org" target="_blank" rel="noopener noreferrer" className={styles.networkLogo}>
            <WefLogo alt={tw('logoAlt')} height={34} />
          </a>
          <p className={styles.networkText}>{tw('footerNote')}</p>
        </div>
      </div>

      </>)}

      {/* Bottom bar */}
      <div className={styles.bottomBar}>
        <div className={styles.bottomInner}>
          <p className={styles.copyright}>
            &copy; {FOUNDING_YEAR}
            {currentYear > FOUNDING_YEAR ? `–${currentYear}` : ''} {t('copyright')}
          </p>
          <div className={styles.bottomRight}>
            <nav className={styles.legalLinks} aria-label={t('legal')}>
              {inDashboard && (<>
                <FooterLink href="/contact" label={t('help')} />
                <span className={styles.legalDivider} aria-hidden="true">·</span>
              </>)}
              <FooterLink href="/privacy-policy" label={t('privacyPolicy')} />
              <span className={styles.legalDivider} aria-hidden="true">·</span>
              <FooterLink href="/terms-of-use" label={t('termsOfUse')} />
            </nav>
            <button
              type="button"
              className={styles.backToTop}
              onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
              aria-label={t('backToTop')}
              title={t('backToTop')}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="18 15 12 9 6 15"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
