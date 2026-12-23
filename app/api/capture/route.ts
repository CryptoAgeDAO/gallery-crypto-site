import { currentUser } from '@/lib/auth';
import { startCapture } from '@/lib/captures';
import { json } from '../kit/_util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user || (user.role !== 'dealer' && user.role !== 'admin')) return json({ error: 'Sign in with your dealer account.' }, 401);
  try {
    const b = (await req.json()) as { piece: string; height_cm?: number; source?: string };
    return json({ id: await startCapture(user, String(b.piece), Number(b.height_cm) || null, String(b.source ?? 'camera')) });
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
