import { kitUser, receiveFile } from '@/lib/models';
import { denied, json } from '../../_util';

export const dynamic = 'force-dynamic';

// Only used when Supabase Storage is not configured (local runs).
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const user = await kitUser(req);
  if (!user) return denied();
  try {
    await receiveFile(user, params.id, await req.arrayBuffer());
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
