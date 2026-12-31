'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

type Tab = { href: string; label: string; icon: keyof typeof ICONS; match: string[] };

const ICONS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  market: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  sell: 'M12 3v12M7 8l5-5 5 5M5 15v5h14v-5',
  capture: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  admin: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6',
};

// Phone-only tab bar along the bottom, like an app. Also registers the service worker
// so the Home Screen app opens fast and can receive notifications.
export default function TabBar({ tabs }: { tabs: Tab[] }) {
  const path = usePathname() || '/';
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return (
    <nav className="tabbar" aria-label="App">
      {tabs.map((t) => {
        const on = t.match.some((m) => (m === '/' ? path === '/' : path === m || path.startsWith(m + '/')));
        return (
          <Link key={t.href} href={t.href} className={on ? 'on' : ''} aria-current={on ? 'page' : undefined}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <path d={ICONS[t.icon]} />
            </svg>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
