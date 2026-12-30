import { t } from '@/lib/i18n';
import { imgUrl } from '@/lib/format';
import Link from 'next/link';
import type { PieceCard } from '@/lib/market';
import { money, pct } from '@/lib/format';

export function change(last: number | null, prev: number | null) {
  return last && prev ? last / prev - 1 : null;
}

// Gallery wall: edge-to-edge tiles on bone plinths. Every fifth piece is hung large,
// alternating left and right, so the wall reads like a hang rather than a list.
export default function PieceGrid({ items, currency = 'usd', feature = true }: { items: PieceCard[]; currency?: string; feature?: boolean }) {
  if (!items.length) return <div className="empty wrap">{t("Nothing here yet.")}</div>;
  return (
    <div className="gallery">
      {items.map((p, i) => {
        const big = feature && items.length >= 5 && i % 5 === 0;
        const side = Math.floor(i / 5) % 2 === 0 ? 'l' : 'r';
        const ch = change(p.last_price, p.prev_price);
        const tag = p.listing_id ? t("For sale") : p.sales ? t("Owner holds") : t("Not for sale");
        return (
          <Link key={p.id} href={`/p/${p.id}`} className={`tile${big ? ` big ${side}` : ''}${p.alt_img ? ' has-alt' : ''}`}>
            {p.cover && <img className="a" src={imgUrl(p.cover)} alt={p.title} loading={i < 8 ? 'eager' : 'lazy'} />}
            {p.alt_img && <img className="b" src={imgUrl(p.alt_img)} alt="" loading="lazy" />}
            <span className={`tag${p.listing_id ? ' live' : ''}`}>{tag}{p.has_3d ? ' · 3D' : ''}{p.is_demo ? t(" · Demo") : ''}</span>
            <span className="cap">
              <span className="t">{p.title}</span>
              <span className="p">
                <span>{p.listing_price ? money(p.listing_price, currency) : p.last_price ? money(p.last_price, currency) : '—'}</span>
                {ch != null && <span className={ch >= 0 ? 'up' : 'down'}>{pct(ch)}</span>}
                {p.best_offer ? <span className="faint">{t("Offer ")}{money(p.best_offer, currency)}</span> : null}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}
