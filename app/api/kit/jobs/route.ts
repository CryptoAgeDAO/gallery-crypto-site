import { kitUser } from '@/lib/models';
import { openJobs } from '@/lib/captures';
import { denied, json } from '../_util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await kitUser(req);
  if (!user) return denied();
  const jobs = await openJobs(user);
  return json({ jobs: jobs.map((j) => ({ id: j.id, piece: j.piece_id, title: j.title, by: j.handle, frames: j.frames, height_cm: j.height_cm ? Number(j.height_cm) : null, source: j.source })) });
}
