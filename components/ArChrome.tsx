'use client';
// サイト共通の外枠（記録カードの書式）：ヘッダー（社名・東京の時刻・ナビ・言語）とフッター（参加の入口・現地時刻・リンク）。
import { useEffect, useState } from 'react';
import { LangToggle, useLang } from './Lang';

export function TokyoClock({ label }: { label: string }) {
  const [now, setNow] = useState('');
  useEffect(() => {
    const f = () => setNow(new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit' }));
    f();
    const id = setInterval(f, 15000);
    return () => clearInterval(id);
  }, []);
  return <span className="ar-clock" suppressHydrationWarning>{label} <b>{now || '--:--'}</b> JST</span>;
}

export type NavLink = [href: string, en: string, ja: string];
export const MAIN_NAV: NavLink[] = [
  ['/#pieces', 'Pieces', '作品'],
  ['/shop', 'Shop', 'ショップ'],
  ['/proof', 'Provenance', '来歴'],
  ['/verify', 'Verify', '検証'],
];

export function ArHeader({ section, nav = MAIN_NAV }: { section?: string; nav?: NavLink[] }) {
  const { t } = useLang();
  return (
    <header className="ar-hd">
      <a className="ar-wm notranslate" translate="no" href="/">Gallery Crypto <span>{section || 'Archive'}</span></a>
      <TokyoClock label="Tokyo" />
      <nav className="ar-nav" aria-label="Site">
        {nav.map(([h, en, ja]) => <a key={h} href={h}>{t(en, ja)}</a>)}
        <LangToggle />
      </nav>
    </header>
  );
}

export function ArFooter({ join, instagram, legal = true }: { join?: React.ReactNode; instagram?: string; legal?: boolean }) {
  const { t } = useLang();
  return (
    <footer className="ar-ft">
      {join}
      <div className="ar-ft-cols">
        <div><b>Gallery Crypto</b><span>{t('Tokyo · each piece is one of a kind, on record', '東京 · すべて一点もの・記録付き')}</span></div>
        <div><b>{t('Archive', 'アーカイブ')}</b><a href="/#pieces">{t('Pieces', '作品')}</a><a href="/shop">{t('Shop', 'ショップ')}</a><a href="/demo">{t('Demo', 'デモ')}</a></div>
        <div><b>{t('Records', '記録')}</b><a href="/proof">{t('Provenance', '来歴の仕組み')}</a><a href="/verify">{t('Verify a piece', '作品を検証する')}</a><a href="/ledger">{t('Public ledger', '公開台帳')}</a><a href="/spec">{t('Specification', '仕様書')}</a></div>
        <div><b>{t('Help', 'ヘルプ')}</b><a href="mailto:garellycrypto@gmail.com">{t('Contact', 'お問い合わせ')}</a><a href="/privacy">{t('Privacy', 'プライバシー')}</a>{legal && <a href="/legal">{t('Legal notice', '特定商取引法に基づく表記')}</a>}{instagram && <a href={instagram} target="_blank" rel="noopener noreferrer">Instagram</a>}</div>
      </div>
      <div className="ar-ft-row">
        <span>© Gallery Crypto · Tokyo</span>
        <TokyoClock label={t('Local time', '現地時間')} />
        <span>{t('Card · Apple Pay', 'カード · Apple Pay')}</span>
      </div>
    </footer>
  );
}

// 見出しの区画（キッカー・見出し・リード）
export function ArIntro({ kicker, title, lead, children }: { kicker?: string; title: string; lead?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <section className="ar-intro">
      {kicker && <p className="ar-kick">{kicker}</p>}
      <h1>{title}</h1>
      {lead && <p>{lead}</p>}
      {children}
    </section>
  );
}
