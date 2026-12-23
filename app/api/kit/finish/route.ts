import { revalidatePath } from 'next/cache';
import { finishUpload, kitUser } from '@/lib/models';
import { denied, json } from '../_util';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await kitUser(req);
  if (!user) return denied();
  try {
    const b = (await req.json()) as { ids: string[] };
    const r = await finishUpload(user, (b.ids ?? []).map(String));
    revalidatePath(`/p/${r.pieceId}`);
    return json({ ok: true, piece: r.pieceId, url: `${new URL(req.url).origin}/p/${r.pieceId}` });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
