import { NextResponse } from 'next/server';
import { one } from '@/lib/db';
import { eventsFor } from '@/lib/ledger';

export const dynamic = 'force-dynamic';

// The full public record of one piece, for anyone to check independently.
export async function GET(_: Request, { params }: { params: { id: string } }) {
  const p = await one<{ id: string; status: string }>('select id, status from pieces where id = $1', [params.id]);
  if (!p || p.status !== 'approved') return NextResponse.json({ error: 'not found' }, { status: 404 });
  const events = (await eventsFor(p.id)).map(({ actor_id, ...e }) => e);
  return NextResponse.json({
    piece_id: p.id,
    algorithm: 'sha256(prev_hash|piece_id|seq|type|canonical_json(data)|at); canonical_json sorts object keys; first prev_hash is 64 zeros',
    events,
  });
}
