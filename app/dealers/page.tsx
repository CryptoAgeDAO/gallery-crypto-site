import { t } from '@/lib/i18n';
import Link from 'next/link';
import WorldMap from '@/components/WorldMap';
import { listDealers } from '@/lib/market';
import { locate } from '@/lib/cities';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dealers' };

export default async function Dealers() {
  const dealers = await listDealers();
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 28 }}>
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="h2">{t("Dealers")}</h1>
          <p className="muted">{t(
            "Where every piece on GALLERY CRYPTO comes from. Each mark is a city with at least one dealer whose pieces are on the market."
          )}</p>
        </div>
        <WorldMap dealers={dealers} />
        {dealers.length === 0 ? (
          <div className="empty">{t("No dealer has a piece on the market yet.")}</div>
        ) : (
          <div className="dealer-list">
            {dealers.map((d, i) => {
              const at = locate(d.city);
              const firstInCity = dealers.findIndex((x) => locate(x.city)?.name === at?.name) === i;
              return (
                <article key={d.handle} id={d.handle} className="dealer-card">
                  {firstInCity && <span id={`city-${d.handle}`} />}
                  <div className="row between">
                    <strong>{d.shop}</strong>
                    {d.is_demo && <span className="mono small faint">{t("DEMO")}</span>}
                  </div>
                  <span className="mono small muted">{at?.name ?? d.city ?? t("City not set")}</span>
                  {d.bio && <p className="small muted" style={{ margin: 0 }}>{d.bio}</p>}
                  <div className="row between small">
                    <span className="mono">{d.pieces}{t(" pieces · ")}{d.for_sale}{t(" for sale")}</span>
                    <Link href={`/market?dealer=${encodeURIComponent(d.handle)}`}>{t("See pieces →")}</Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
