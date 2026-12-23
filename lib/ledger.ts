import 'server-only';
import { createHash } from 'node:crypto';
import type { Db } from './db';
import { q } from './db';

// The ledger: an append-only, hash-chained list of events per piece.
// hash = sha256(prev_hash | piece_id | seq | type | canonical(data) | at)
// Anyone can recompute the chain from the public page; an edited or missing row shows up at once.

export const GENESIS = '0'.repeat(64);

export type EventType =
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'listed'
  | 'unlisted'
  | 'sold'
  | 'tag_linked'
  | 'edited'
  | 'model_added'
  | 'note';

export interface LedgerEvent {
  piece_id: string;
  seq: number;
  type: EventType;
  data: Record<string, unknown>;
  actor_id: string | null;
  at: string;
  prev_hash: string;
  hash: string;
}

export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
}

export function eventHash(e: Omit<LedgerEvent, 'hash' | 'actor_id'>): string {
  const body = [e.prev_hash, e.piece_id, String(e.seq), e.type, canonical(e.data), e.at].join('|');
  return createHash('sha256').update(body).digest('hex');
}

// Must run inside a transaction so two writers can't take the same seq.
export async function appendEvent(
  db: Db,
  pieceId: string,
  type: EventType,
  data: Record<string, unknown>,
  actorId: string | null,
  at: Date = new Date(),
): Promise<LedgerEvent> {
  // Lock the piece row: serialises appends for this piece.
  await db.q('select id from pieces where id = $1 for update', [pieceId]);
  const last = (
    await db.q<{ seq: number; hash: string }>(
      'select seq, hash from events where piece_id = $1 order by seq desc limit 1',
      [pieceId],
    )
  )[0];
  const e = {
    piece_id: pieceId,
    seq: last ? last.seq + 1 : 1,
    type,
    data,
    at: at.toISOString(),
    prev_hash: last ? last.hash : GENESIS,
  };
  const hash = eventHash(e);
  await db.q(
    `insert into events(piece_id, seq, type, data, actor_id, at, prev_hash, hash)
     values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8)`,
    [e.piece_id, e.seq, e.type, JSON.stringify(e.data), actorId, e.at, e.prev_hash, hash],
  );
  return { ...e, actor_id: actorId, hash };
}

export async function eventsFor(pieceId: string): Promise<LedgerEvent[]> {
  return q<LedgerEvent>(
    'select piece_id, seq, type, data, actor_id, at, prev_hash, hash from events where piece_id = $1 order by seq',
    [pieceId],
  );
}

export interface ChainCheck {
  ok: boolean;
  count: number;
  head: string;
  brokenAt?: number;
  reason?: string;
}

export function verifyChain(events: LedgerEvent[]): ChainCheck {
  let prev = GENESIS;
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.seq !== i + 1) return { ok: false, count: events.length, head: prev, brokenAt: e.seq, reason: 'missing event' };
    if (e.prev_hash !== prev) return { ok: false, count: events.length, head: prev, brokenAt: e.seq, reason: 'link does not match' };
    const h = eventHash(e);
    if (h !== e.hash) return { ok: false, count: events.length, head: prev, brokenAt: e.seq, reason: 'content was changed' };
    prev = e.hash;
  }
  return { ok: true, count: events.length, head: prev };
}
