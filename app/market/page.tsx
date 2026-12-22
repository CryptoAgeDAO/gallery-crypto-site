import Link from 'next/link';
import PieceGrid from '@/components/PieceGrid';
import { listPieces } from '@/lib/market';
import { setting } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Market' };

const CATS = [['', 'All'], ['vintage', 'Vintage'], ['art', 'Art'], ['collab', 'Collaboration']];
const SORTS = [['', 'Newest'], ['price_desc', 'Price, high'], ['price_asc', 'Price, low'], ['change', 'Biggest rise']];

export default async function Market({ searchParams }: { searchParams: { cat?: string; sort?: string; listed?: string; dealer?: string } }) {
  const { cat = '', sort = '', listed = '', dealer = '' } = searchParams;
  const [items, currency] = await Promise.all([
    listPieces({ category: cat, sort, listedOnly: listed === '1', dealer: dealer || undefined }),
    setting<string>('currency', 'usd'),
  ]);
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ cat, sort, listed, dealer, ...o });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/market${p.size ? `?${p}` : ''}`;
  };
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 24 }}>
        <div className="row between">
          <h1 className="h2">Market</h1>
          {dealer && <Link href={link({ dealer: '' })} className="small muted">Dealer: {dealer} ✕</Link>}
        </div>
        <div className="row between small">
          <div className="row">{CATS.map(([v, l]) => <Link key={v} href={link({ cat: v })} className={cat === v ? '' : 'muted'}>{l}</Link>)}</div>
          <div className="row">
            <Link href={link({ listed: listed === '1' ? '' : '1' })} className={listed === '1' ? '' : 'muted'}>For sale only</Link>
            <span className="faint">·</span>
            {SORTS.map(([v, l]) => <Link key={v} href={link({ sort: v })} className={sort === v ? '' : 'muted'}>{l}</Link>)}
          </div>
        </div>
        <PieceGrid items={items} currency={currency} />
      </div>
    </section>
  );
}
