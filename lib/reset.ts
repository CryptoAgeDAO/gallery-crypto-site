import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { one, q, tx } from './db';
import { hashPassword } from './auth';
import { sendMail } from './mail';
import { siteUrl } from './pay';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');

async function newToken(userId: string) {
  const token = randomBytes(24).toString('base64url');
  await q('insert into password_resets(user_id, token_hash) values ($1,$2)', [userId, hash(token)]);
  return token;
}

/** The administrator makes a reset link for someone to pass on by hand (when no mail service is set). Never for another admin. */
export async function adminMakeLink(email: string) {
  const u = await one<{ id: string }>("select id from users where email = $1 and role <> 'admin'", [email.toLowerCase()]);
  if (!u) return null;
  return `${siteUrl()}/reset/${await newToken(u.id)}`;
}

/** Email a reset link. Says nothing about whether the address has an account. */
export async function requestReset(email: string) {
  const u = await one<{ id: string; email: string }>('select id, email from users where email = $1', [email.toLowerCase()]);
  if (!u) return;
  const recent = await one<{ n: number }>("select count(*)::int as n from password_resets where user_id = $1 and created_at > now() - interval '1 hour'", [u.id]);
  if ((recent?.n ?? 0) >= 3) return; // at most three links an hour
  const token = await newToken(u.id);
  await sendMail(u.email, 'Reset your GALLERY CRYPTO password', [
    'Someone asked to reset the password for this account. If it was you, open this link within an hour and choose a new password:',
    '',
    `${siteUrl()}/reset/${token}`,
    '',
    'If it was not you, ignore this email: your password stays the same.',
  ], { secret: true });
}

/**
 * Administrator recovery without email: if ADMIN_RESET_CODE is set on the server (16+ characters)
 * and matches, the administrator gets a reset link straight away.
 */
export async function adminRecovery(email: string, code: string) {
  const want = process.env.ADMIN_RESET_CODE ?? '';
  if (want.length < 16 || code.length !== want.length || !timingSafeEqual(Buffer.from(code), Buffer.from(want))) return null;
  const u = await one<{ id: string }>("select id from users where email = $1 and role = 'admin'", [email.toLowerCase()]);
  return u ? newToken(u.id) : null;
}

export async function checkToken(token: string) {
  return one<{ id: string; email: string }>(
    `select u.id, u.email from password_resets r join users u on u.id = r.user_id
      where r.token_hash = $1 and r.used_at is null and r.expires_at > now()`,
    [hash(token)],
  );
}

export async function resetPassword(token: string, pw: string) {
  if (pw.length < 10) throw new Error('Use a password of at least 10 characters.');
  return tx(async (db) => {
    const r = (await db.q<{ id: string; user_id: string }>(
      'select id, user_id from password_resets where token_hash = $1 and used_at is null and expires_at > now() for update',
      [hash(token)],
    ))[0];
    if (!r) throw new Error('This link has expired or was already used. Ask for a new one.');
    // Stamp the change with this server's clock (not the database's), so the new session
    // started right after is never mistaken for an older one if the two clocks differ a little.
    await db.q('update users set pw_hash = $2, pw_changed_at = $3 where id = $1', [r.user_id, hashPassword(pw), new Date(Date.now() - 5000)]);
    await db.q('update password_resets set used_at = now() where user_id = $1 and used_at is null', [r.user_id]);
    return r.user_id;
  });
}
