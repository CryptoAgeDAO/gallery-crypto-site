import { t, lang } from '@/lib/i18n';
import { Suspense } from 'react';
import LangSwitch from '@/components/LangSwitch';
import TiltTiles from '@/components/TiltTiles';
import TabBar from '@/components/TabBar';
import { LangProvider } from '@/components/LangContext';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { currentUser } from '@/lib/auth';
import { logout } from './actions';

export const metadata: Metadata = {
  title: { default: 'GALLERY CRYPTO', template: '%s — GALLERY CRYPTO' },
  description: 'An exchange for singular objects: rare vintage, art and collaborations, each with a permanent record and a public price history.',
  appleWebApp: { capable: true, title: 'GALLERY CRYPTO', statusBarStyle: 'default' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#ffffff' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang={lang()}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif&family=Inter:wght@400;500;600&display=swap"
        />
      </head>
      <body>
        <TiltTiles />
        <LangProvider lang={lang()}>
        <header className="top">
          <div className="top-in">
            <nav className="nav" aria-label={t("Main")}>
              <details className="menu-s">
                <summary>{t("Menu")}</summary>
                <div className="drop">
                  <Link href="/market">{t("Market")}</Link>
                  <Link href="/indices">{t("Index")}</Link>
                  <Link href="/dealers">{t("Dealers")}</Link>
                  <Link href="/how">{t("How it works")}</Link>
                </div>
              </details>
              <div className="nav-l">
                <Link href="/market">{t("Market")}</Link>
                <Link href="/indices">{t("Index")}</Link>
                <Link href="/dealers">{t("Dealers")}</Link>
                <Link href="/how">{t("How it works")}</Link>
              </div>
            </nav>
            <Link href="/" className="brand">{t("GALLERY CRYPTO")}</Link>
            <div className="who">
              <Suspense fallback={null}><LangSwitch /></Suspense>
              {user ? (
                <details className="acct">
                  <summary>{user.role === 'admin' ? t("Admin") : user.role === 'dealer' ? t("Dealer") : t("Account")}</summary>
                  <div className="drop r">
                    <span className="mono faint small">{user.handle}</span>
                    {user.role === 'admin' && <Link href="/admin">{t("Admin")}</Link>}
                    {user.role === 'dealer' && <Link href="/dealer">{t("Dealer desk")}</Link>}
                    {(user.role === 'dealer' || user.role === 'admin') && <Link href="/capture">{t("3D capture (iPhone)")}</Link>}
                    <Link href="/me">{t("Collection")}</Link>
                    <Link href="/sell">{t("Sell & offers")}</Link>
                    <form action={logout}><button className="linkish">{t("Sign out")}</button></form>
                  </div>
                </details>
              ) : (
                <Link href="/login">{t("Sign in")}</Link>
              )}
            </div>
          </div>
        </header>
        <main>{children}</main>
        <footer className="foot">
          <div className="wrap">
            <p>{t(
              "GALLERY CRYPTO lists singular objects from selected dealers. Each piece has one owner at a time, a permanent public record and a public price history."
            )}</p>
            <p>{t(
              "Past prices and the index describe what has happened; they do not predict future prices. Nothing here is an offer of securities or investment advice."
            )}</p>
            <p className="mono">© {new Date().getUTCFullYear()}{t(" GALLERY CRYPTO · ")}<Link href="/terms">{t("Terms")}</Link></p>
          </div>
        </footer>
        <TabBar tabs={[
          { href: '/', label: t("Home"), icon: 'home', match: ['/'] },
          { href: '/market', label: t("Market"), icon: 'market', match: ['/market', '/p', '/indices', '/dealers'] },
          ...(user?.role === 'dealer'
            ? [{ href: '/dealer', label: t("Register"), icon: 'sell' as const, match: ['/dealer'] }]
            : [{ href: '/sell', label: t("Sell"), icon: 'sell' as const, match: ['/sell'] }]),
          ...(user && user.role !== 'collector' ? [{ href: '/capture', label: t("3D"), icon: 'capture' as const, match: ['/capture'] }] : []),
          ...(user?.role === 'admin' ? [{ href: '/admin', label: t("Admin"), icon: 'admin' as const, match: ['/admin'] }] : []),
          { href: user ? '/me' : '/login', label: user ? t("Account") : t("Sign in"), icon: 'me', match: ['/me', '/login', '/signup', '/forgot'] },
        ]} />
      </LangProvider>
      </body>
    </html>
  );
}
