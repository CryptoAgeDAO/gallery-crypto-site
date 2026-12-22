import 'server-only';
import { q, one, tx, setting, type Db } from './db';
import { appendEvent } from './ledger';
import type { User } from './auth';

const HOLD_MINUTES = 30;

async function fees() {
  const [primary, resale, royalty] = await Promise.all([
    setting<number>('primary_commission_pct', 20),
    setting<number>('resale_fee_pct', 8),
    setting<number>('dealer_royalty_pct', 2),
  ]);
  return { primary: Number(primary), resale: Number(resale), royalty: Number(royalty) };
}

export function splitFor(kind: 'primary' | 'resale', price: number, f: { primary: number; resale: number; royalty: number }) {
  if (kind === 'primary') {
    const fee = Math.round((price * f.primary) / 100);
    return { fee, royalty: 0, net: price - fee };
  }
  const fee = Math.round((price * f.resale) / 100);
  const royalty = Math.round((price * f.royalty) / 100);
  return { fee, royalty, net: price - fee - royalty };
}

// Put lapsed checkout holds back on the market.
export async function releaseExpiredHolds() {
  await tx(async (db) => {
    const lapsed = await db.q<{ id: string }>(
      "select id from listings where status = 'reserved' and reserved_until < now() for update",
    );
    for (const l of lapsed) {
      await db.q("update orders set status = 'cancelled' where listing_id = $1 and status = 'pending'", [l.id]);
      await db.q("update listings set status = 'active', reserved_until = null where id = $1", [l.id]);
    }
  });
}

export async function createOrder(listingId: string, buyer: User) {
  await releaseExpiredHolds();
  const f = await fees();
  return tx(async (db) => {
    const l = (
      await db.q<any>("select * from listings where id = $1 for update", [listingId])
    )[0];
    if (!l || l.status !== 'active') throw new Error('This piece is no longer available.');
    if (l.seller_id === buyer.id) throw new Error('You already own this piece.');
    const s = splitFor(l.kind, l.price_cents, f);
    await db.q(
      "update listings set status = 'reserved', reserved_until = now() + ($2 || ' minutes')::interval where id = $1",
      [l.id, String(HOLD_MINUTES)],
    );
    const o = (
      await db.q<{ id: string }>(
        `insert into orders(listing_id, piece_id, buyer_id, seller_id, kind, price_cents, fee_cents, royalty_cents, seller_net_cents)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [l.id, l.piece_id, buyer.id, l.seller_id, l.kind, l.price_cents, s.fee, s.royalty, s.net],
      )
    )[0];
    return { orderId: o.id, pieceId: l.piece_id as string, price: l.price_cents as number };
  });
}

// Called by the payment webhook (or the demo checkout). Safe to call twice.
export async function completeOrder(orderId: string, paymentRef: string) {
  return tx(async (db) => {
    const o = (await db.q<any>('select * from orders where id = $1 for update', [orderId]))[0];
    if (!o) throw new Error('order not found');
    if (o.status === 'paid') return { already: true, pieceId: o.piece_id };
    if (o.status === 'cancelled') {
      // Paid after the hold lapsed: honour it only if nobody else bought the piece meanwhile.
      const l = (await db.q<any>('select * from listings where id = $1 for update', [o.listing_id]))[0];
      if (!l || l.status === 'sold') throw new Error('order was cancelled and the piece sold to someone else; refund needed');
    }
    const piece = (await db.q<any>('select * from pieces where id = $1 for update', [o.piece_id]))[0];
    const [buyer, seller] = await Promise.all([
      db.q<any>('select handle from users where id = $1', [o.buyer_id]),
      db.q<any>('select handle from users where id = $1', [o.seller_id]),
    ]);
    await db.q("update orders set status='paid', paid_at = now(), payment_ref = $2 where id = $1", [o.id, paymentRef]);
    await db.q("update listings set status='sold', closed_at = now(), reserved_until = null where id = $1", [o.listing_id]);
    await db.q("update orders set status='cancelled' where listing_id = $1 and id <> $2 and status='pending'", [o.listing_id, o.id]);
    await db.q('update pieces set owner_id = $2 where id = $1', [o.piece_id, o.buyer_id]);
    await db.q("insert into payouts(order_id, user_id, kind, amount_cents) values ($1,$2,'seller',$3)", [o.id, o.seller_id, o.seller_net_cents]);
    if (o.royalty_cents > 0) {
      await db.q("insert into payouts(order_id, user_id, kind, amount_cents) values ($1,$2,'royalty',$3)", [o.id, piece.dealer_id, o.royalty_cents]);
    }
    await appendEvent(db, o.piece_id, 'sold', {
      kind: o.kind,
      price_cents: o.price_cents,
      from: seller[0].handle,
      to: buyer[0].handle,
    }, o.buyer_id);
    return { already: false, pieceId: o.piece_id };
  });
}

export async function listForResale(pieceId: string, owner: User, priceCents: number) {
  if (!(priceCents >= 100)) throw new Error('Enter a price of at least 1.');
  return tx(async (db) => {
    const p = (await db.q<any>('select * from pieces where id = $1 for update', [pieceId]))[0];
    if (!p || p.status !== 'approved') throw new Error('Piece not found.');
    if (p.owner_id !== owner.id) throw new Error('Only the owner can list this piece.');
    const open = await db.q("select id from listings where piece_id = $1 and status in ('active','reserved')", [pieceId]);
    if (open.length) throw new Error('This piece is already listed.');
    const kind = p.owner_id === p.dealer_id && !(await hasSold(db, pieceId)) ? 'primary' : 'resale';
    await db.q('insert into listings(piece_id, seller_id, kind, price_cents) values ($1,$2,$3,$4)', [pieceId, owner.id, kind, priceCents]);
    await appendEvent(db, pieceId, 'listed', { kind, price_cents: priceCents, by: owner.handle }, owner.id);
  });
}

async function hasSold(db: Db, pieceId: string) {
  return (await db.q("select 1 from orders where piece_id = $1 and status = 'paid' limit 1", [pieceId])).length > 0;
}

export async function cancelListing(pieceId: string, owner: User) {
  return tx(async (db) => {
    const l = (
      await db.q<any>("select * from listings where piece_id = $1 and status = 'active' for update", [pieceId])
    )[0];
    if (!l) throw new Error('No active listing (a checkout may be in progress).');
    if (l.seller_id !== owner.id && owner.role !== 'admin') throw new Error('Not your listing.');
    await db.q("update listings set status = 'cancelled', closed_at = now() where id = $1", [l.id]);
    await appendEvent(db, pieceId, 'unlisted', { by: owner.handle }, owner.id);
  });
}

// ---- Dealer submissions and review ----------------------------------------

export interface Submission {
  category: string;
  title: string;
  maker: string;
  era: string;
  year_from: number | null;
  year_to: number | null;
  description: string;
  condition: string;
  measurements: string;
  provenance: string;
  asking_cents: number;
  images: { mime: string; data: Uint8Array }[];
}

export async function submitPiece(dealer: User, s: Submission) {
  if (!s.title.trim()) throw new Error('Add a title.');
  if (!s.images.length) throw new Error('Add at least one photo.');
  if (s.asking_cents < 100) throw new Error('Add an asking price.');
  return tx(async (db) => {
    const p = (
      await db.q<{ id: string }>(
        `insert into pieces(category, title, maker, era, year_from, year_to, description, condition, measurements, provenance,
                            dealer_id, owner_id, asking_cents)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11,$12) returning id`,
        [s.category, s.title.trim(), s.maker, s.era, s.year_from, s.year_to, s.description, s.condition, s.measurements,
         s.provenance, dealer.id, s.asking_cents],
      )
    )[0];
    for (let i = 0; i < s.images.length; i++) {
      await db.q('insert into images(piece_id, pos, mime, data) values ($1,$2,$3,$4)', [p.id, i, s.images[i].mime, s.images[i].data]);
    }
    await appendEvent(db, p.id, 'submitted', {
      dealer: dealer.handle,
      shop: dealer.shop,
      title: s.title.trim(),
      category: s.category,
      photos: s.images.length,
    }, dealer.id);
    return p.id;
  });
}

export async function reviewPiece(pieceId: string, admin: User, approve: boolean, note: string) {
  return tx(async (db) => {
    const p = (await db.q<any>('select * from pieces where id = $1 for update', [pieceId]))[0];
    if (!p) throw new Error('Piece not found.');
    if (p.status !== 'review') throw new Error('Already reviewed.');
    if (approve) {
      await db.q("update pieces set status='approved', approved_at = now(), review_note = $2 where id = $1", [pieceId, note]);
      await appendEvent(db, pieceId, 'approved', { by: 'GALLERY CRYPTO', note: note || undefined }, admin.id);
      await db.q("insert into listings(piece_id, seller_id, kind, price_cents) values ($1,$2,'primary',$3)", [pieceId, p.dealer_id, p.asking_cents]);
      const dealer = (await db.q<any>('select handle from users where id = $1', [p.dealer_id]))[0];
      await appendEvent(db, pieceId, 'listed', { kind: 'primary', price_cents: p.asking_cents, by: dealer.handle }, admin.id);
    } else {
      await db.q("update pieces set status='rejected', review_note = $2 where id = $1", [pieceId, note]);
      await appendEvent(db, pieceId, 'rejected', { note: note || undefined }, admin.id);
    }
  });
}

export async function linkTag(pieceId: string, admin: User, uid: string) {
  const clean = uid.trim().toUpperCase().replace(/[^0-9A-F]/g, '');
  if (clean.length < 8) throw new Error('Enter the tag UID (hex).');
  return tx(async (db) => {
    await db.q('update pieces set tag_uid = $2 where id = $1', [pieceId, clean]);
    await appendEvent(db, pieceId, 'tag_linked', { tag_uid: clean }, admin.id);
  });
}

export async function payoutsDue() {
  return q<any>(
    `select pa.*, u.handle, u.email, u.shop, o.piece_id from payouts pa
       join users u on u.id = pa.user_id join orders o on o.id = pa.order_id
      where pa.status = 'due' order by pa.created_at`,
  );
}
export async function markPaid(payoutId: string) {
  await q("update payouts set status='paid', paid_at = now() where id = $1 and status='due'", [payoutId]);
}
export async function orderFor(id: string) {
  return one<any>(
    `select o.*, p.title from orders o join pieces p on p.id = o.piece_id where o.id = $1`,
    [id],
  );
}
