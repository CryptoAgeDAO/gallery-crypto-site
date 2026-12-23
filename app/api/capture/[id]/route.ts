import { currentUser } from '@/lib/auth';
import { captureStatus } from '@/lib/captures';
import { json } from '../../kit/_util';

export const dynamic = 'force-dynamic';

export async function GET(_: Request, { params }: { params: { id: string } }) {
  const user = await currentUser();
  if (!user) return json({ error: 'Sign in.' }, 401);
  try {
    const c = await captureStatus(user, params.id);
    return json({ status: c.status, frames: c.frames, message: c.message, url: c.result_url });
  } catch (e) {
    return json({ error: (e as Error).message }, 404);
  }
}
