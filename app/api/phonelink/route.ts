import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { makePhoneLink } from '@/lib/phonelink';

export const dynamic = 'force-dynamic';

export async function POST() {
  const u = await currentUser();
  if (!u) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const { code, svg } = await makePhoneLink(u.id);
  return NextResponse.json({ code, svg });
}
