import 'server-only';
import { q, one } from './db';
import { eventsFor } from './ledger';

export interface PieceCard {
  id: string;
  title: string;
  maker: string;
  era: string;
  category: string;
  cover: string | null;
  alt_img: string | null;
  has_3d: boolean;
  dealer_shop: string;
  dealer_handle: string;
  owner_handle: string;
  owner_id: string;
  listing_id: string | null;
  listing_price: number | null;
  listing_kind: string | null;
  last_price: number | null;
  prev_price: number | null;
  sales: number;
  is_demo: boolean;
  best_offer: number | null;
  offer_count: number;
}

const CARD_SELECT = `
  select p.id, p.title, p.maker, p.era, p.category, p.is_demo, p.owner_id,
    (select id::text from images i where i.piece_id = p.id order by pos limit 1) as cover,
    (select id::text from images i where i.piece_id = p.id order by pos offset 1 limit 1) as alt_img,
    exists (select 1 from models m where m.piece_id = p.id and m.kind = 'glb' and m.status = 'ready') as has_3d,
    d.shop as dealer_shop, d.handle as dealer_handle, o.handle as owner_handle,
    l.id::text as listing_id, l.price_cents as listing_price, l.kind as listing_kind,
    s1.price_cents as last_price, s2.price_cents as prev_price,
    (select count(*) from orders x where x.piece_id = p.id and x.status = 'paid') as sales,
    (select max(amount_cents) from offers f where f.piece_id = p.id and f.status = 'open' and f.expires_at > now()) as best_offer,
    (select count(*)::int from offers f where f.piece_id = p.id and f.status = 'open' and f.expires_at > now()) as offer_count
  from pieces p
  join users d on d.id = p.dealer_id
  join users o on o.id = p.owner_id
  left join listings l on l.piece_id = p.id and l.status in ('active','reserved')
  left join lateral (select price_cents from orders where piece_id = p.id and status='paid' order by paid_at desc limit 1) s1 on true
  left join lateral (select price_cents from orders where piece_id = p.id and status='paid' order by paid_at desc offset 1 limit 1) s2 on true
`;

export async function listPieces(opts: { category?: string; listedOnly?: boolean; state?: string; min?: number; max?: number; sort?: string; ownerId?: string; dealer?: string; limit?: number } = {}) {
  const where: string[] = ["p.status = 'approved'"];
  const params: unknown[] = [];
  if (opts.category && ['vintage', 'art', 'collab'].includes(opts.category)) {
    params.push(opts.category);
    where.push(`p.category = $${params.length}`);
  }
  if (opts.ownerId) {
    params.push(opts.ownerId);
    where.push(`p.owner_id = $${params.length}`);
  }
  if (opts.dealer) {
    params.push(opts.dealer);
    where.push(`d.handle = $${params.length}`);
  }
  if (opts.listedOnly || opts.state === 'sale') where.push('l.id is not null');
  if (opts.state === 'held') where.push('l.id is null');
  if (opts.min) { params.push(opts.min); where.push(`coalesce(l.price_cents, s1.price_cents) >= $${params.length}`); }
  if (opts.max) { params.push(opts.max); where.push(`coalesce(l.price_cents, s1.price_cents) <= $${params.length}`); }
  if (opts.state === 'traded') where.push("exists (select 1 from orders x where x.piece_id = p.id and x.status = 'paid')");
  if (opts.state === 'offers') where.push("exists (select 1 from offers f where f.piece_id = p.id and f.status = 'open' and f.expires_at > now())");
  const order =
    opts.sort === 'price_asc' ? 'coalesce(l.price_cents, s1.price_cents) asc nulls last'
    : opts.sort === 'price_desc' ? 'coalesce(l.price_cents, s1.price_cents) desc nulls last'
    : opts.sort === 'change' ? '(s1.price_cents::float8 / nullif(s2.price_cents,0)) desc nulls last'
    : 'p.approved_at desc nulls last';
  return q<PieceCard>(
    `${CARD_SELECT} where ${where.join(' and ')} order by ${order} limit ${Math.min(opts.limit ?? 120, 500)}`,
    params,
  );
}

export async function getPiece(id: string) {
  const p = await one<any>(
    `select p.*, d.shop as dealer_shop, d.handle as dealer_handle, d.city as dealer_city, d.bio as dealer_bio,
            d.instagram as dealer_instagram, o.handle as owner_handle
       from pieces p join users d on d.id = p.dealer_id join users o on o.id = p.owner_id
      where p.id = $1`,
    [id],
  );
  if (!p) return null;
  const [images, listing, sales, events] = await Promise.all([
    q<{ id: string }>('select id::text from images where piece_id = $1 order by pos', [id]),
    one<any>("select * from listings where piece_id = $1 and status in ('active','reserved')", [id]),
    salesOf(id),
    eventsFor(id),
  ]);
  return { piece: p, images, listing, sales, events };
}

export async function salesOf(pieceId: string) {
  return q<{ price_cents: number; paid_at: Date; kind: string; buyer: string; seller: string }>(
    `select o.price_cents, o.paid_at, o.kind, b.handle as buyer, s.handle as seller
       from orders o join users b on b.id = o.buyer_id join users s on s.id = o.seller_id
      where o.piece_id = $1 and o.status = 'paid' order by o.paid_at`,
    [pieceId],
  );
}

export async function recentSales(limit = 12) {
  return q<{ piece_id: string; title: string; price_cents: number; prev_cents: number | null; paid_at: Date; kind: string }>(
    `select o.piece_id, p.title, o.price_cents, o.paid_at, o.kind,
       (select price_cents from orders x where x.piece_id = o.piece_id and x.status='paid' and x.paid_at < o.paid_at
         order by x.paid_at desc limit 1) as prev_cents
       from orders o join pieces p on p.id = o.piece_id
      where o.status = 'paid' order by o.paid_at desc limit $1`,
    [limit],
  );
}

// ---- Market index --------------------------------------------------------
// A repeat-sales index: each time the same piece sells again, its price change
// is spread evenly over the months between the two sales. The index moves by the
// average of those monthly changes. Base 100 at the first month with a sale.

export interface IndexPoint { month: string; value: number; pairs: number }

function monthKey(d: Date) {
  return d.toISOString().slice(0, 7);
}
function monthsBetween(a: string, b: string) {
  const [ay, am] = a.split('-').map(Number);
  const [by, bm] = b.split('-').map(Number);
  return (by - ay) * 12 + (bm - am);
}
function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export async function marketIndex(category?: string): Promise<IndexPoint[]> {
  const params: unknown[] = [];
  let filter = '';
  if (category && ['vintage', 'art', 'collab'].includes(category)) {
    params.push(category);
    filter = 'and p.category = $1';
  }
  const rows = await q<{ piece_id: string; price_cents: number; paid_at: Date }>(
    `select o.piece_id, o.price_cents, o.paid_at from orders o join pieces p on p.id = o.piece_id
      where o.status = 'paid' ${filter} order by o.piece_id, o.paid_at`,
    params,
  );
  if (!rows.length) return [];
  const first = monthKey(new Date(Math.min(...rows.map((r) => new Date(r.paid_at).getTime()))));
  const last = monthKey(new Date());
  const n = monthsBetween(first, last) + 1;
  const sum = new Array(n).fill(0);
  const cnt = new Array(n).fill(0);
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1];
    const b = rows[i];
    if (a.piece_id !== b.piece_id || a.price_cents <= 0) continue;
    const ma = monthsBetween(first, monthKey(new Date(a.paid_at)));
    const mb = monthsBetween(first, monthKey(new Date(b.paid_at)));
    const span = Math.max(1, mb - ma);
    const r = Math.log(b.price_cents / a.price_cents) / span;
    for (let m = mb - span + 1; m <= mb; m++) {
      sum[m] += r;
      cnt[m] += 1;
    }
  }
  const out: IndexPoint[] = [];
  let level = 0;
  for (let m = 0; m < n; m++) {
    if (cnt[m]) level += sum[m] / cnt[m];
    out.push({ month: addMonths(first, m), value: Math.round(100 * Math.exp(level) * 100) / 100, pairs: cnt[m] });
  }
  return out;
}

export async function marketStats() {
  const s = await one<any>(
    `select
       (select count(*) from pieces where status='approved') as pieces,
       (select count(*) from listings where status in ('active','reserved')) as listed,
       (select coalesce(sum(price_cents),0)::bigint from orders where status='paid' and paid_at > now() - interval '30 days') as volume30,
       (select count(*) from orders where status='paid') as trades,
       (select coalesce(sum(v),0)::bigint from (
          select coalesce(
            (select price_cents from orders o where o.piece_id = p.id and o.status='paid' order by paid_at desc limit 1),
            p.asking_cents) as v
          from pieces p where p.status='approved') t) as market_value`,
  );
  return s as { pieces: number; listed: number; volume30: number; trades: number; market_value: number };
}

export interface DealerPin {
  handle: string; shop: string; city: string | null; bio: string | null; instagram: string | null;
  pieces: number; for_sale: number; is_demo: boolean;
}

/** Dealers with at least one approved piece, for the world map. */
export async function listDealers() {
  return q<DealerPin>(
    `select d.handle, coalesce(d.shop, d.name, d.handle) as shop, d.city, d.bio, d.instagram,
            count(p.id)::int as pieces,
            count(l.id)::int as for_sale,
            bool_and(p.is_demo) as is_demo
       from users d
       join pieces p on p.dealer_id = d.id and p.status = 'approved'
       left join listings l on l.piece_id = p.id and l.status in ('active','reserved')
      where d.role in ('dealer','admin')
      group by d.id
      order by count(p.id) desc, d.shop`,
  );
}
