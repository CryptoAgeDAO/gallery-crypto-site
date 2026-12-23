import { kitPieces, kitUser, storageMode } from '@/lib/models';
import { denied, json } from '../_util';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await kitUser(req);
  if (!user) return denied();
  return json({ handle: user.handle, role: user.role, shop: user.shop, storage: storageMode(), pieces: await kitPieces(user) });
}
