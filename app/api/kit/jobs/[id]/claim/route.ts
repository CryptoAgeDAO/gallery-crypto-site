import { kitUser } from '@/lib/models';
import { claimJob, jobFrameNumbers } from '@/lib/captures';
import { denied, json } from '../../../_util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const user = await kitUser(req);
  if (!user) return denied();
  try {
    const c = await claimJob(user, params.id);
    return json({ id: c.id, piece: c.piece_id, height_cm: c.height_cm ? Number(c.height_cm) : null, source: c.source, frames: (await jobFrameNumbers(c.id)).map((f) => f.n) });
  } catch (e) {
    return json({ error: (e as Error).message }, 409);
  }
}
