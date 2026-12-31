import { NextResponse } from 'next/server';
import { currentUser, startSession } from '@/lib/auth';
import { authenticationOptions, finishAuthentication, finishRegistration, registrationOptions, removePasskey } from '@/lib/passkeys';
import { t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

// One endpoint for the four Face ID steps, called from components/FaceId.tsx.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.step) {
      case 'register-options': {
        const u = await currentUser();
        if (!u) return NextResponse.json({ error: t('Sign in first.') }, { status: 401 });
        return NextResponse.json(await registrationOptions(u));
      }
      case 'register': {
        const u = await currentUser();
        if (!u) return NextResponse.json({ error: t('Sign in first.') }, { status: 401 });
        await finishRegistration(u, body.response, String(body.label ?? 'iPhone'));
        return NextResponse.json({ ok: true });
      }
      case 'login-options':
        return NextResponse.json(await authenticationOptions());
      case 'login': {
        const userId = await finishAuthentication(body.response);
        startSession(userId);
        return NextResponse.json({ ok: true });
      }
      case 'remove': {
        const u = await currentUser();
        if (!u) return NextResponse.json({ error: t('Sign in first.') }, { status: 401 });
        await removePasskey(u.id, String(body.id));
        return NextResponse.json({ ok: true });
      }
    }
    return NextResponse.json({ error: 'Unknown step' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: t(e?.message ?? 'Something went wrong.') }, { status: 400 });
  }
}
