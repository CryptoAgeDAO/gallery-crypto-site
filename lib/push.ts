import 'server-only';
import { createECDH, createHash } from 'crypto';
import webpush from 'web-push';
import { q } from './db';
import { secret } from './auth';

// Phone notifications (web push). The signing keys come from the site's own secret,
// so nothing extra has to be set up and they stay the same across deploys.
let keys: { publicKey: string; privateKey: string } | null = null;
function vapid() {
  if (keys) return keys;
  const priv = createHash('sha256').update(`${secret()}:vapid`).digest();
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(priv);
  keys = { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: priv.toString('base64url') };
  webpush.setVapidDetails(`mailto:${process.env.ADMIN_EMAIL || 'garellycrypto@gmail.com'}`, keys.publicKey, keys.privateKey);
  return keys;
}
export const pushPublicKey = () => vapid().publicKey;

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
export async function saveSub(userId: string, s: Sub, lang: string) {
  if (!s?.endpoint?.startsWith('https://') || !s.keys?.p256dh || !s.keys?.auth) throw new Error('Bad subscription');
  await q(
    `insert into push_subs(endpoint, user_id, p256dh, auth, lang) values ($1,$2,$3,$4,$5)
       on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang`,
    [s.endpoint, userId, s.keys.p256dh, s.keys.auth, lang === 'ja' ? 'ja' : 'en'],
  );
}
export const removeSub = (endpoint: string) => q('delete from push_subs where endpoint = $1', [endpoint]);
export const subCount = async (userId: string) =>
  Number((await q<{ n: string }>('select count(*) as n from push_subs where user_id = $1', [userId]))[0]?.n ?? 0);

type Msg = { en: [string, string]; ja: [string, string]; url: string };

async function send(rows: { endpoint: string; p256dh: string; auth: string; lang: string }[], m: Msg) {
  vapid();
  await Promise.all(rows.map(async (r) => {
    const [title, body] = r.lang === 'ja' ? m.ja : m.en;
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } },
        JSON.stringify({ title, body, url: m.url }), { TTL: 86400, urgency: 'high' });
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await removeSub(r.endpoint); // phone turned it off
      else console.error('push failed', e?.statusCode, e?.body);
    }
  }));
}

export async function pushUser(userId: string, m: Msg) {
  await send(await q<any>('select endpoint, p256dh, auth, lang from push_subs where user_id = $1', [userId]), m);
}
export async function pushAdmins(m: Msg) {
  await send(await q<any>(`select s.endpoint, s.p256dh, s.auth, s.lang from push_subs s join users u on u.id = s.user_id where u.role = 'admin'`), m);
}
