import { t } from '@/lib/i18n';
import Link from 'next/link';
import LineChart from '@/components/LineChart';
import PieceGrid from '@/components/PieceGrid';
import { listDealers, listPieces, marketIndex, marketStats, recentSales } from '@/lib/market';
import WorldMap from '@/components/WorldMap';
import Gallery3D from '@/components/Gallery3D';
import { glbFor } from '@/lib/models';
import { imgUrl } from '@/lib/format';
import { setting } from '@/lib/db';
import { money, pct } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [stats, index, sales, listed, currency, dealers] = await Promise.all([
    marketStats(),
    marketIndex(),
    recentSales(14),
    listPieces({ listedOnly: true, limit: 10 }),
    setting<string>('currency', 'usd'),
    listDealers(),
  ]);
  const glbs = await glbFor(listed.map((p) => p.id));
  const hero = listed.slice(0, 8).map((p) => {
    const ch = p.last_price && p.prev_price ? p.last_price / p.prev_price - 1 : null;
    return {
      id: p.id, title: p.title,
      price: money(p.listing_price ?? p.last_price ?? 0, currency),
      change: ch == null ? null : pct(ch), up: ch == null ? null : ch >= 0,
      img: p.cover ? imgUrl(p.cover) : null, glb: glbs.get(p.id) ?? null, category: p.category,
    };
  });
  const last = index.at(-1);
  const yearAgo = index.at(-13) ?? index[0];
  const yoy = last && yearAgo ? last.value / yearAgo.value - 1 : null;
  const tape = sales.map((s) => {
    const ch = s.prev_cents ? s.price_cents / s.prev_cents - 1 : null;
    return (
      <Link key={`${s.piece_id}-${String(s.paid_at)}`} href={`/p/${s.piece_id}`}>
        <span className="faint">{s.piece_id}</span> {s.title} <span>{money(s.price_cents, currency)}</span>{' '}
        <span className={ch == null ? 'faint' : ch >= 0 ? 'up' : 'down'}>{ch == null ? t("first sale") : pct(ch)}</span>
      </Link>
    );
  });
  return (
    <>
      {sales.length > 0 && (
        <div className="tape" aria-label={t("Recent sales")}>
          <div className="inner">{tape}{tape}</div>
        </div>
      )}
      <section className="hero3d" aria-label={t("For sale now")}>
        <div className="hero3d-copy">
          <h1 className="display">{t("Singular objects,")}<br />{t("traded in the open.")}</h1>
          <div className="hero3d-stat mono">
            <span className="label">{t("Index")}</span> {last ? last.value.toFixed(1) : '—'}
            <span className={yoy == null ? 'faint' : yoy >= 0 ? 'up' : 'down'}> {pct(yoy)}</span>
          </div>
        </div>
        {hero.length > 0 && (
          <Gallery3D pieces={hero} labels={{ drag: t("Drag to walk through the shop · click a piece to open it"), open: t("Open the piece"), forSale: t("In the shop") }} />
        )}
      </section>
      {listed.length > 0 && (
        <section aria-label={t("For sale now")}>
          <PieceGrid items={listed} currency={currency} />
          <div className="center-link"><Link href="/market">{t("See all pieces")}</Link></div>
        </section>
      )}
      <section className="section">
        <div className="wrap stack" style={{ gap: 28 }}>
          <p className="lede">{t(
            "Rare vintage from selected Los Angeles dealers, and later art and collaborations. Every piece has one owner, a permanent record of where it came from, and a public price for every time it changes hands."
          )}</p>
          <div className="stats">
            <div className="stat"><div className="label">{t("Index")}</div><div className="v">{last ? last.value.toFixed(1) : '—'}</div></div>
            <div className="stat"><div className="label">{t("12 months")}</div><div className={`v ${yoy == null ? '' : yoy >= 0 ? 'up' : 'down'}`}>{pct(yoy)}</div></div>
            <div className="stat"><div className="label">{t("Market value")}</div><div className="v">{money(stats.market_value, currency)}</div></div>
            <div className="stat"><div className="label">{t("Pieces · for sale")}</div><div className="v">{stats.pieces} · {stats.listed}</div></div>
            <div className="stat"><div className="label">{t("30-day volume")}</div><div className="v">{money(stats.volume30, currency)}</div></div>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap two">
          <div className="stack">
            <div className="row between"><h2 className="h3">{t("GALLERY CRYPTO Index")}</h2><Link href="/indices" className="small muted">{t("Method →")}</Link></div>
            <LineChart
              ariaLabel={t("GALLERY CRYPTO Index by month")}
              points={index.map((p) => ({ label: p.month, value: p.value }))}
              base={100}
              fmt={(v) => v.toFixed(0)}
            />
          </div>
          <div className="stack">
            <h2 className="h3">{t("Latest trades")}</h2>
            {sales.length === 0 ? <div className="empty small">{t("No trades yet.")}</div> : (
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
          <h2 className="h3">{t("Where the pieces come from")}</h2>
          <WorldMap dealers={dealers} compact />
        </div>
      </section>
    </>
  );
}
