import { NextResponse } from 'next/server';
import { tx } from '@/lib/db';
import { verifySun } from '@/lib/tag';
import { signToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// The URL written into each NTAG 424 DNA: https://<site>/t?picc_data=…&cmac=…
// Checks the tap, rejects a reused URL, then sends the visitor to a clean page.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const picc = u.searchParams.get('picc_data') ?? u.searchParams.get('e') ?? '';
  const mac = u.searchParams.get('cmac') ?? u.searchParams.get('c') ?? '';
  const r = verifySun(picc, mac);
  const to = (path: string) => NextResponse.redirect(new URL(path, u.origin), 303);
  if (!r.ok) return to('/tag/invalid');
  const fresh = await tx(async (db) => {
    await db.q('insert into tags(uid) values ($1) on conflict (uid) do nothing', [r.uid]);
    const row = (await db.q<{ last_counter: number }>('select last_counter from tags where uid = $1 for update', [r.uid]))[0];
    if (r.counter <= row.last_counter) return false;
    await db.q('update tags set last_counter = $2, taps = taps + 1, last_tap_at = now() where uid = $1', [r.uid, r.counter]);
    return true;
  });
  if (!fresh) return to(`/tag/${r.uid}?replay=1`);
  return to(`/tag/${r.uid}?s=${signToken({ uid: r.uid, n: r.counter, t: Date.now() })}`);
}
