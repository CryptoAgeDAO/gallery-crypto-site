import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { readToken, startSession } from '@/lib/auth';
import { googleEmail, userForGoogle } from '@/lib/google';

export const dynamic = 'force-dynamic';

function origin(req: Request) {
  const h = req.headers;
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost').split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') ?? 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

export async function GET(req: Request) {
  const o = origin(req);
  const q = new URL(req.url).searchParams;
  const st = readToken<{ s: string; n: string }>(cookies().get('gc_g')?.value, 600_000);
  cookies().delete('gc_g');
  const fail = (m: string) => NextResponse.redirect(new URL('/login?err=' + encodeURIComponent(m), o));
  if (q.get('error')) return fail('Google sign-in was cancelled.');
  if (!st || st.s !== q.get('state') || !q.get('code')) return fail('Google sign-in took too long. Try again.');
  try {
    const { email, name } = await googleEmail(q.get('code')!, o);
    startSession(await userForGoogle(email, name));
    return NextResponse.redirect(new URL(st.n || '/me', o));
  } catch (e: any) {
    return fail(e?.message ?? 'Google sign-in failed.');
  }
}
