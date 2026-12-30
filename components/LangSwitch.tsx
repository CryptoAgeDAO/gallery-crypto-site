'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLang } from './LangContext';

// "JA / EN" in the header: keeps you on the same page.
export default function LangSwitch() {
  const lang = useLang();
  const path = usePathname() || '/';
  const qs = useSearchParams()?.toString();
  const next = encodeURIComponent(qs ? `${path}?${qs}` : path);
  return (
    <span className="lang" aria-label="Language / 言語">
      <a href={`/lang?to=ja&next=${next}`} className={lang === 'ja' ? 'on' : ''} lang="ja">JA</a>
      <span aria-hidden="true">/</span>
      <a href={`/lang?to=en&next=${next}`} className={lang === 'en' ? 'on' : ''} lang="en">EN</a>
    </span>
  );
}
