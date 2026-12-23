import { kitUser } from '@/lib/models';
import { reportJob } from '@/lib/captures';
import { denied, json } from '../../../_util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await kitUser(req);
  if (!user) return denied();
  try {
    const b = (await req.json()) as { ok: boolean; message?: string; url?: string };
    await reportJob(user, params.id, !!b.ok, String(b.message ?? ''), b.url ? String(b.url) : null);
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
