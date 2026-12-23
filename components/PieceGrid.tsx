import Link from 'next/link';
import type { PieceCard } from '@/lib/market';
import { CATEGORY_LABEL, money, pct } from '@/lib/format';

export function change(last: number | null, prev: number | null) {
  return last && prev ? last / prev - 1 : null;
}

export default function PieceGrid({ items, currency = 'usd' }: { items: PieceCard[]; currency?: string }) {
  if (!items.length) return <div className="empty">Nothing here yet.</div>;
  return (
    <div className="grid">
      {items.map((p) => {
        const ch = change(p.last_price, p.prev_price);
        return (
          <Link key={p.id} href={`/p/${p.id}`} className="card">
            <div className="img">{p.cover && <img src={`/api/img/${p.cover}`} alt={p.title} loading="lazy" />}</div>
            <div className="meta">
              <div className="row between">
                <span className="label">{CATEGORY_LABEL[p.category]} · {p.id}</span>
                {p.listing_id ? <span className="badge live">For sale</span> : p.sales ? <span className="badge">Owner holds</span> : null}
              </div>
              <div className="t">{p.title}</div>
              <div className="small muted">{p.dealer_shop}</div>
              <div className="px">
                <span>{p.listing_price ? money(p.listing_price, currency) : p.last_price ? money(p.last_price, currency) : '—'}{p.is_demo && <span className="faint"> · demo</span>}</span>
                <span className={ch == null ? 'faint' : ch >= 0 ? 'up' : 'down'}>{ch == null ? (p.sales ? 'Last sale' : 'Not yet traded') : pct(ch)}</span>
              </div>
              {p.best_offer ? <div className="bid">Best offer {money(p.best_offer, currency)} · {p.offer_count} open</div> : null}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
