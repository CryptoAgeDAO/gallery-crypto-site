import { NextResponse } from 'next/server';
import { startSession } from '@/lib/auth';
import { redeemPhoneLink } from '@/lib/phonelink';

export const dynamic = 'force-dynamic';

// Opened by the iPhone camera after scanning the QR code on the computer.
export async function GET(req: Request, { params }: { params: { code: string } }) {
  const userId = await redeemPhoneLink(params.code);
  const base = new URL(req.url);
  if (!userId) return NextResponse.redirect(new URL('/login?err=' + encodeURIComponent('This code has expired or was already used. Make a new one on your computer.'), base));
  startSession(userId);
  return NextResponse.redirect(new URL('/me?ok=' + encodeURIComponent('Signed in on this phone. Turn on Face ID below so you never need the password here.') + '#phone', base));
}
