import Link from 'next/link';
import LineChart from '@/components/LineChart';
import PieceGrid from '@/components/PieceGrid';
import { listDealers, listPieces, marketIndex, marketStats, recentSales } from '@/lib/market';
import WorldMap from '@/components/WorldMap';
import { setting } from '@/lib/db';
import { money, pct } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, index, sales, listed, currency, dealers] = await Promise.all([
    marketStats(),
    marketIndex(),
    recentSales(14),
    listPieces({ listedOnly: true, limit: 8 }),
    setting<string>('currency', 'usd'),
    listDealers(),
  ]);
  const last = index.at(-1);
  const yearAgo = index.at(-13) ?? index[0];
  const yoy = last && yearAgo ? last.value / yearAgo.value - 1 : null;
  const tape = sales.map((s) => {
    const ch = s.prev_cents ? s.price_cents / s.prev_cents - 1 : null;
    return (
      <Link key={`${s.piece_id}-${String(s.paid_at)}`} href={`/p/${s.piece_id}`}>
        <span className="faint">{s.piece_id}</span> {s.title} <span>{money(s.price_cents, currency)}</span>{' '}
        <span className={ch == null ? 'faint' : ch >= 0 ? 'up' : 'down'}>{ch == null ? 'first sale' : pct(ch)}</span>
      </Link>
    );
  });
  return (
    <>
      {sales.length > 0 && (
        <div className="tape" aria-label="Recent sales">
          <div className="inner">{tape}{tape}</div>
        </div>
      )}
      <section className="section">
        <div className="wrap stack" style={{ gap: 28 }}>
          <h1 className="display">Singular objects,<br />traded in the open.</h1>
          <p className="lede">
            Rare vintage from selected Los Angeles dealers, and later art and collaborations. Every piece has one owner,
            a permanent record of where it came from, and a public price for every time it changes hands.
          </p>
          <div className="stats">
            <div className="stat"><div className="label">Index</div><div className="v">{last ? last.value.toFixed(1) : '—'}</div></div>
            <div className="stat"><div className="label">12 months</div><div className={`v ${yoy == null ? '' : yoy >= 0 ? 'up' : 'down'}`}>{pct(yoy)}</div></div>
            <div className="stat"><div className="label">Market value</div><div className="v">{money(stats.market_value, currency)}</div></div>
            <div className="stat"><div className="label">Pieces · for sale</div><div className="v">{stats.pieces} · {stats.listed}</div></div>
            <div className="stat"><div className="label">30-day volume</div><div className="v">{money(stats.volume30, currency)}</div></div>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap two">
          <div className="stack">
            <div className="row between"><h2 className="h3">GALLERY CRYPTO Index</h2><Link href="/indices" className="small muted">Method →</Link></div>
            <LineChart
              ariaLabel="GALLERY CRYPTO Index by month"
              points={index.map((p) => ({ label: p.month, value: p.value }))}
              base={100}
              fmt={(v) => v.toFixed(0)}
            />
          </div>
          <div className="stack">
            <h2 className="h3">Latest trades</h2>
            {sales.length === 0 ? <div className="empty small">No trades yet.</div> : (
              <table className="t">
                <tbody>
                  {sales.slice(0, 7).map((s) => {
                    const ch = s.prev_cents ? s.price_cents / s.prev_cents - 1 : null;
                    return (
                      <tr key={`${s.piece_id}-${String(s.paid_at)}`}>
                        <td><Link href={`/p/${s.piece_id}`}>{s.title}</Link><div className="faint small mono">{s.piece_id}</div></td>
                        <td className="r mono">{money(s.price_cents, currency)}</td>
                        <td className={`r mono ${ch == null ? 'faint' : ch >= 0 ? 'up' : 'down'}`}>{ch == null ? 'new' : pct(ch)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap stack" style={{ gap: 20 }}>
          <div className="row between"><h2 className="h3">For sale now</h2><Link href="/market" className="small muted">All pieces →</Link></div>
          <PieceGrid items={listed} currency={currency} />
        </div>
      </section>
      <section className="section">
        <div className="wrap stack" style={{ gap: 20 }}>
          <h2 className="h3">Where the pieces come from</h2>
          <WorldMap dealers={dealers} compact />
        </div>
      </section>
    </>
  );
}
