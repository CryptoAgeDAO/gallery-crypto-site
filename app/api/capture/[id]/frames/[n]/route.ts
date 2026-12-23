import { currentUser } from '@/lib/auth';
import { addFrame } from '@/lib/captures';
import { json } from '../../../../kit/_util';

export const dynamic = 'force-dynamic';

export async function PUT(req: Request, { params }: { params: { id: string; n: string } }) {
  const user = await currentUser();
  if (!user) return json({ error: 'Sign in.' }, 401);
  try {
    await addFrame(user, params.id, Number(params.n), Buffer.from(await req.arrayBuffer()));
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
