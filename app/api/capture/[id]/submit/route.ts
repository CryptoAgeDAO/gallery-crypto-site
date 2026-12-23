import { currentUser } from '@/lib/auth';
import { submitCapture } from '@/lib/captures';
import { json } from '../../../kit/_util';

export const dynamic = 'force-dynamic';

export async function POST(_: Request, { params }: { params: { id: string } }) {
  const user = await currentUser();
  if (!user) return json({ error: 'Sign in.' }, 401);
  try {
    await submitCapture(user, params.id);
    return json({ ok: true });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
