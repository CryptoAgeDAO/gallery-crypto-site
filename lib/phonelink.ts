import 'server-only';
import { createHash, randomInt } from 'crypto';
import QRCode from 'qrcode';
import { one, q } from './db';
import { siteUrl } from './pay';

// Sign in on a phone from a computer that is already signed in: the computer shows a QR code
// (and the same code as text). It works once, for 10 minutes. No password or email is involved.
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const hash = (code: string) => createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

export async function makePhoneLink(userId: string) {
  const code = Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join('');
  await q('delete from login_links where user_id = $1 or expires_at < now()', [userId]);
  await q("insert into login_links(code_hash, user_id, expires_at) values ($1,$2, now() + interval '10 minutes')", [hash(code), userId]);
  const url = `${siteUrl()}/link/${code}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, url, svg };
}

// Returns the user id, or null if the code is wrong, used or expired.
export async function redeemPhoneLink(code: string): Promise<string | null> {
  const r = await one<{ user_id: string }>(
    `update login_links set used_at = now() where code_hash = $1 and used_at is null and expires_at > now() returning user_id`,
    [hash(code)],
  );
  return r?.user_id ?? null;
}
