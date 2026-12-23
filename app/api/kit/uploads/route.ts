import { kitUser, startUpload, type FileSpec } from '@/lib/models';
import { denied, json } from '../_util';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const user = await kitUser(req);
  if (!user) return denied();
  try {
    const b = (await req.json()) as { piece: string; method?: string; files: FileSpec[] };
    const origin = new URL(req.url).origin;
    return json(await startUpload(user, String(b.piece), b.files ?? [], String(b.method ?? ''), origin));
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
