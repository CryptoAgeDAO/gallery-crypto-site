import { NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { signToken } from '@/lib/auth';
import { googleOn, googleRedirect } from '@/lib/google';

export const dynamic = 'force-dynamic';

function origin(req: Request) {
  const h = req.headers;
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost').split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') ?? 'https').split(',')[0].trim();
  return `${proto}://${host}`;
}

export async function GET(req: Request) {
  const o = origin(req);
  if (!googleOn()) return NextResponse.redirect(new URL('/login', o));
  const nextRaw = new URL(req.url).searchParams.get('next') ?? '/me';
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/me';
  const nonce = randomBytes(16).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: googleRedirect(o), response_type: 'code',
    scope: 'openid email profile', state: nonce, prompt: 'select_account',
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set('gc_g', signToken({ s: nonce, n: next, t: Date.now() }), {
    httpOnly: true, sameSite: 'lax', secure: o.startsWith('https'), path: '/', maxAge: 600,
  });
  return res;
}
