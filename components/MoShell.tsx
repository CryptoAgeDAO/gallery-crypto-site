'use client';
// お客さま向けの画面の共通の外枠（パスポート・検証・証明・公開台帳・仕様書・プライバシー・特商法・チケットなど）。
// アーカイブと同じ記録カードの書式：白と黒、項目名は等幅、細い罫線。
import { ArFooter, ArHeader, ArIntro } from './ArChrome';

export default function MoShell({ kicker, title, children }: { kicker?: string; title: string; children: React.ReactNode }) {
  return (
    <div className="mo ar ar-docpage">
      <ArHeader />
      <ArIntro kicker={kicker} title={title} />
      <main className="ar-docmain mo-doc">{children}</main>
      <ArFooter />
    </div>
  );
}
