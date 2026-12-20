'use client';
// 購入まわりの画面（当選者の注文・購入完了）の外枠：アーカイブと同じ記録カードの書式。
import { ArFooter, ArHeader, ArIntro } from '../ArChrome';

export default function RecordShell({ kicker, title, children, done }: { kicker?: string; title: string; children: React.ReactNode; art?: string; photo?: boolean; done?: boolean }) {
  return (
    <div className="mo ar ar-docpage rx-ar" translate="no">
      <ArHeader section={done ? 'Order' : 'Purchase'} />
      <ArIntro kicker={kicker} title={title} />
      <main className="ar-docmain rx-main">{children}</main>
      <ArFooter />
    </div>
  );
}
