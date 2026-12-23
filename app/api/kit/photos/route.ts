import { revalidatePath } from 'next/cache';
import { one, q } from '@/lib/db';
import { kitUser } from '@/lib/models';
import { denied, json } from '../_util';

export const dynamic = 'force-dynamic';

// Listing photos made by the kit. Added only before review is finished (or by the administrator),
// so a piece on the market keeps the photos that were reviewed.
export async function POST(req: Request) {
  const user = await kitUser(req);
  if (!user) return denied();
  const pieceId = new URL(req.url).searchParams.get('piece') ?? '';
  const p = await one<{ dealer_id: string; status: string }>('select dealer_id, status from pieces where id = $1', [pieceId]);
  const ok = p && (user.role === 'admin' || (p.dealer_id === user.id && (p.status === 'draft' || p.status === 'review')));
  if (!ok) return json({ error: 'Photos can only be added to your pieces that are not yet on the market.' }, 403);
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length < 1000 || buf.length > 4 * 2 ** 20) return json({ error: 'Send a JPEG under 4 MB.' }, 400);
  if (!(buf[0] === 0xff && buf[1] === 0xd8)) return json({ error: 'Only JPEG photos.' }, 400);
  const n = await one<{ n: number; pos: number }>('select count(*)::int as n, coalesce(max(pos), -1)::int as pos from images where piece_id = $1', [pieceId]);
  if ((n?.n ?? 0) >= 12) return json({ error: 'This piece already has 12 photos.' }, 400);
  await q('insert into images(piece_id, pos, mime, data) values ($1,$2,$3,$4)', [pieceId, (n?.pos ?? -1) + 1, 'image/jpeg', buf]);
  revalidatePath(`/p/${pieceId}`);
  return json({ ok: true });
}
