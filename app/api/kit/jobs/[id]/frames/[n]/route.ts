import { kitUser } from '@/lib/models';
import { jobFrame } from '@/lib/captures';
import { denied } from '../../../../_util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: { id: string; n: string } }) {
  const user = await kitUser(req);
  if (!user) return denied();
  const f = await jobFrame(user, params.id, Number(params.n));
  if (!f) return new Response('not found', { status: 404 });
  return new Response(f.data as unknown as BodyInit, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' } });
}
