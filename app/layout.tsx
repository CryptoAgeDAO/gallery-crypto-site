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
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Instrument+Serif&family=Inter:wght@400;500;600&display=swap"
        />
      </head>
      <body>
        <header className="top">
          <div className="top-in">
            <nav className="nav" aria-label="Main">
              <details className="menu-s">
                <summary>Menu</summary>
                <div className="drop">
                  <Link href="/market">Market</Link>
                  <Link href="/indices">Index</Link>
                  <Link href="/dealers">Dealers</Link>
                  <Link href="/how">How it works</Link>
                </div>
              </details>
              <div className="nav-l">
                <Link href="/market">Market</Link>
                <Link href="/indices">Index</Link>
                <Link href="/dealers">Dealers</Link>
                <Link href="/how">How it works</Link>
              </div>
            </nav>
            <Link href="/" className="brand">GALLERY CRYPTO</Link>
            <div className="who">
              {user ? (
                <details className="acct">
                  <summary>{user.role === 'admin' ? 'Admin' : user.role === 'dealer' ? 'Dealer' : 'Account'}</summary>
                  <div className="drop r">
                    <span className="mono faint small">{user.handle}</span>
                    {user.role === 'admin' && <Link href="/admin">Admin</Link>}
                    {user.role === 'dealer' && <Link href="/dealer">Dealer desk</Link>}
                    {(user.role === 'dealer' || user.role === 'admin') && <Link href="/capture">3D capture (iPhone)</Link>}
                    <Link href="/me">Collection</Link>
                    <Link href="/sell">Sell &amp; offers</Link>
                    <form action={logout}><button className="linkish">Sign out</button></form>
                  </div>
                </details>
              ) : (
                <Link href="/login">Sign in</Link>
              )}
            </div>
          </div>
        </header>
        <main>{children}</main>
        <footer className="foot">
          <div className="wrap">
            <p>GALLERY CRYPTO lists singular objects from selected dealers. Each piece has one owner at a time, a permanent public record and a public price history.</p>
            <p>Past prices and the index describe what has happened; they do not predict future prices. Nothing here is an offer of securities or investment advice.</p>
            <p className="mono">© {new Date().getUTCFullYear()} GALLERY CRYPTO · <Link href="/terms">Terms</Link></p>
          </div>
        </footer>
      </body>
    </html>
  );
}
