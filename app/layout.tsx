import './globals.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import { currentUser } from '@/lib/auth';
import { logout } from './actions';

export const metadata: Metadata = {
  title: { default: 'GALLERY CRYPTO', template: '%s — GALLERY CRYPTO' },
  description: 'An exchange for singular objects: rare vintage, art and collaborations, each with a permanent record and a public price history.',
};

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
          <div className="wrap">
            <Link href="/" className="brand">GALLERY CRYPTO</Link>
            <nav className="nav">
              <Link href="/market">Market</Link>
              <Link href="/indices">Index</Link>
              <Link href="/dealers">Dealers</Link>
              <Link href="/how">How it works</Link>
            </nav>
            <div className="who">
              {user ? (
                <>
                  {user.role === 'admin' && <Link href="/admin">Admin</Link>}
                  {user.role === 'dealer' && <Link href="/dealer">Dealer</Link>}
                  <Link href="/me">Collection</Link>
                  <Link href="/sell">Sell &amp; offers</Link>
                  <span className="hide-s faint mono">{user.handle}</span>
                  <form action={logout}><button className="btn ghost sm">Sign out</button></form>
                </>
              ) : (
                <>
                  <Link href="/login">Sign in</Link>
                  <Link href="/signup" className="btn sm">Join</Link>
                </>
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
