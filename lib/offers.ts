import 'server-only';
import { q, one, tx, type Db } from './db';
import { appendEvent } from './ledger';
import type { User } from './auth';
import { notifyOffer, notifyOfferDecision } from './notify';

// An accepted offer reserves the piece for the buyer this long.
export const OFFER_HOLD_HOURS = 24;

const LIVE = "status = 'open' and expires_at > now()";

export interface OfferRow {
  id: string; piece_id: string; buyer_id: string; buyer: string; amount_cents: number; note: string;
  status: string; order_id: string | null; created_at: Date; expires_at: Date;
}

export async function makeOffer(pieceId: string, buyer: User, cents: number, note: string) {
  if (!(cents >= 100)) throw new Error('Enter an offer of at least 1.');
  const id = await tx(async (db) => {
    const p = (await db.q<any>('select * from pieces where id = $1 for update', [pieceId]))[0];
    if (!p || p.status !== 'approved') throw new Error('Piece not found.');
    if (p.owner_id === buyer.id) throw new Error('You own this piece.');
    const l = (await db.q<any>("select * from listings where piece_id = $1 and status = 'active'", [pieceId]))[0];
    if (l && cents >= l.price_cents) throw new Error('Your offer is at or above the asking price. Buy it now instead.');
    const mine = (await db.q<any>(
      "select * from offers where piece_id = $1 and buyer_id = $2 and status in ('open','accepted') for update",
      [pieceId, buyer.id],
    ))[0];
    if (mine?.status === 'accepted') throw new Error('Your offer was already accepted. Pay for it to complete the purchase.');
    if (mine) {
      await db.q(
        "update offers set amount_cents = $2, note = $3, created_at = now(), expires_at = now() + interval '30 days' where id = $1",
        [mine.id, cents, note.slice(0, 280)],
      );
      return mine.id as string;
    }
    const r = await db.q<{ id: string }>(
      'insert into offers(piece_id, buyer_id, amount_cents, note) values ($1,$2,$3,$4) returning id',
      [pieceId, buyer.id, cents, note.slice(0, 280)],
    );
    return r[0].id;
  });
  await notifyOffer(id);
  return id;
}

export async function withdrawOffer(offerId: string, buyer: User) {
  const r = await q("update offers set status = 'withdrawn', decided_at = now() where id = $1 and buyer_id = $2 and status = 'open' returning id", [offerId, buyer.id]);
  if (!r.length) throw new Error('This offer can no longer be withdrawn.');
}

export async function declineOffer(offerId: string, owner: User) {
  const r = await q(
    `update offers f set status = 'declined', decided_at = now()
       from pieces p where f.id = $1 and p.id = f.piece_id and p.owner_id = $2 and f.status = 'open' returning f.id`,
    [offerId, owner.id],
  );
  if (!r.length) throw new Error('This offer is no longer open.');
  await notifyOfferDecision(offerId);
}

/** The owner accepts: the piece is reserved for the buyer, who then pays at the offer price. */
export async function acceptOffer(offerId: string, owner: User) {
  const res = await tx(async (db) => {
    const f = (await db.q<any>(`select * from offers where id = $1 and ${LIVE} for update`, [offerId]))[0];
    if (!f) throw new Error('This offer is no longer open.');
    const p = (await db.q<any>('select * from pieces where id = $1 for update', [f.piece_id]))[0];
    if (!p || p.owner_id !== owner.id) throw new Error('Only the owner can accept offers.');
    const l = (await db.q<any>("select * from listings where piece_id = $1 and status in ('active','reserved') for update", [p.id]))[0];
    if (l?.status === 'reserved') throw new Error('Someone is paying for this piece right now. Try again later.');
    if (l) {
      await db.q("update listings set status = 'cancelled', closed_at = now() where id = $1", [l.id]);
      await appendEvent(db, p.id, 'unlisted', { by: owner.handle }, owner.id);
    }
    const sold = (await db.q("select 1 from orders where piece_id = $1 and status = 'paid' limit 1", [p.id])).length > 0;
    const kind = p.owner_id === p.dealer_id && !sold ? 'primary' : 'resale';
    const f2 = await feesFor(db, kind, f.amount_cents);
    const nl = (await db.q<{ id: string }>(
      `insert into listings(piece_id, seller_id, kind, price_cents, status, reserved_until, offer_id)
       values ($1,$2,$3,$4,'reserved', now() + ($5 || ' hours')::interval, $6) returning id`,
      [p.id, owner.id, kind, f.amount_cents, String(OFFER_HOLD_HOURS), f.id],
    ))[0];
    const o = (await db.q<{ id: string }>(
      `insert into orders(listing_id, piece_id, buyer_id, seller_id, kind, price_cents, fee_cents, royalty_cents, seller_net_cents)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [nl.id, p.id, f.buyer_id, owner.id, kind, f.amount_cents, f2.fee, f2.royalty, f2.net],
    ))[0];
    await db.q("update offers set status = 'accepted', order_id = $2, decided_at = now() where id = $1", [f.id, o.id]);
    return { pieceId: p.id as string, orderId: o.id };
  });
  await notifyOfferDecision(offerId);
  return res;
}

async function feesFor(db: Db, kind: 'primary' | 'resale', price: number) {
  const rows = await db.q<{ key: string; value: any }>(
    "select key, value from settings where key in ('primary_commission_pct','resale_fee_pct','dealer_royalty_pct')",
  );
  const get = (k: string, d: number) => Number(rows.find((r) => r.key === k)?.value ?? d);
  if (kind === 'primary') {
    const fee = Math.round((price * get('primary_commission_pct', 20)) / 100);
    return { fee, royalty: 0, net: price - fee };
  }
  const fee = Math.round((price * get('resale_fee_pct', 8)) / 100);
  const royalty = Math.round((price * get('dealer_royalty_pct', 2)) / 100);
  return { fee, royalty, net: price - fee - royalty };
}

export function offersOnPiece(pieceId: string) {
  return q<OfferRow>(
    `select f.*, u.handle as buyer from offers f join users u on u.id = f.buyer_id
      where f.piece_id = $1 and f.status = 'open' and f.expires_at > now()
      order by f.amount_cents desc, f.created_at`,
    [pieceId],
  );
}

export function myOfferOn(pieceId: string, userId: string) {
  return one<OfferRow>(
    `select f.*, '' as buyer from offers f where piece_id = $1 and buyer_id = $2
      and (status = 'accepted' or (status = 'open' and expires_at > now()))`,
    [pieceId, userId],
  );
}

/** Offers a person made, newest first (last 90 days, plus anything still live). */
export function offersMadeBy(userId: string) {
  return q<OfferRow & { title: string; owner: string; reserved_until: Date | null }>(
    `select f.*, '' as buyer, p.title, o.handle as owner, l.reserved_until
       from offers f join pieces p on p.id = f.piece_id join users o on o.id = p.owner_id
       left join listings l on l.offer_id = f.id and l.status = 'reserved'
      where f.buyer_id = $1 and (f.status in ('open','accepted') or f.created_at > now() - interval '90 days')
      order by (f.status = 'accepted') desc, f.created_at desc limit 100`,
    [userId],
  );
}

/** Open offers on pieces this person owns. */
export function offersToOwner(userId: string) {
  return q<OfferRow & { title: string }>(
    `select f.*, u.handle as buyer, p.title
       from offers f join pieces p on p.id = f.piece_id join users u on u.id = f.buyer_id
      where p.owner_id = $1 and f.status = 'open' and f.expires_at > now()
      order by p.id, f.amount_cents desc`,
    [userId],
  );
}
