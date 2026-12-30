import { NextResponse } from 'next/server';

// Switch language: /lang?to=ja&next=/market
export function GET(req: Request) {
  const u = new URL(req.url);
  const to = u.searchParams.get('to') === 'en' ? 'en' : 'ja';
  const next = u.searchParams.get('next') || '/';
  const safe = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const res = NextResponse.redirect(new URL(safe, u.origin));
  res.cookies.set('lang', to, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  return res;
}
