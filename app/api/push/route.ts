import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { pushPublicKey, pushUser, removeSub, saveSub } from '@/lib/push';
import { lang, t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const u = await currentUser();
  if (!u) return NextResponse.json({ error: t('Sign in first.') }, { status: 401 });
  try {
    switch (body.step) {
      case 'key': return NextResponse.json({ key: pushPublicKey() });
      case 'subscribe': await saveSub(u.id, body.sub, lang()); return NextResponse.json({ ok: true });
      case 'unsubscribe': await removeSub(String(body.endpoint ?? '')); return NextResponse.json({ ok: true });
      case 'test':
        await pushUser(u.id, {
          en: ['GALLERY CRYPTO', 'Notifications are on. You will hear about sales and offers here.'],
          ja: ['GALLERY CRYPTO', '通知がオンになりました。販売やオファーをここでお知らせします。'],
          url: '/me',
        });
        return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Unknown step' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? 'Error' }, { status: 400 });
  }
}
