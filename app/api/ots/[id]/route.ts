import { db } from '@/lib/server';
import { anchorMemo } from '@/lib/gcpp';
import { fromBase64 } from '@/lib/ots';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 刻印ごとの Bitcoin の時刻の証明。標準の OpenTimestamps ツールでそのまま確かめられる：
//   anchor-<id>.txt（刻んだ文字列）と anchor-<id>.txt.ots（証明）を同じ場所に置いて `ots verify anchor-<id>.txt.ots`
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return new Response('bad id', { status: 400 });
  const { data } = await db().from('passport_anchors').select('id,root,leaves,ots').eq('id', id).maybeSingle();
  const a = data as { id: number; root: string; leaves: string[]; ots?: string } | null;
  if (!a) return new Response('not found', { status: 404 });
  const name = `gallery-crypto-anchor-${a.id}.txt`;
  const common = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  if (new URL(req.url).searchParams.get('file')) {
    return new Response(anchorMemo(a.root, a.leaves.length), { headers: { ...common, 'content-type': 'text/plain; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` } });
  }
  if (!a.ots) return new Response('no Bitcoin timestamp yet', { status: 404, headers: common });
  return new Response(fromBase64(a.ots), { headers: { ...common, 'content-type': 'application/vnd.opentimestamps.v1', 'content-disposition': `attachment; filename="${name}.ots"` } });
}
