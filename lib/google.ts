import 'server-only';
import { randomBytes } from 'crypto';
import { one } from './db';
import { hashPassword, newHandle } from './auth';

// "Sign in with Google". Turned on by setting GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel.
export const googleOn = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export function googleRedirect(origin: string) {
  return `${origin}/api/auth/google/callback`;
}

// The id_token comes straight from Google's token endpoint over TLS, so its claims can be read directly
// (OpenID Connect Core 3.1.3.7); we still check who issued it and for whom.
export async function googleEmail(code: string, origin: string): Promise<{ email: string; name: string }> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: googleRedirect(origin), grant_type: 'authorization_code',
    }),
  });
  const j = await r.json();
  if (!r.ok || !j.id_token) throw new Error(`Google sign-in failed (${j.error ?? r.status}).`);
  const claims = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString());
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== process.env.GOOGLE_CLIENT_ID)
    throw new Error('Google sign-in failed (wrong token).');
  if (!claims.email || claims.email_verified !== true) throw new Error('This Google account has no confirmed email.');
  return { email: String(claims.email).toLowerCase(), name: String(claims.name ?? '') };
}

// Finds the account with this email, or makes a collector account (the administrator rule matches sign-up).
export async function userForGoogle(email: string, name: string): Promise<string> {
  const u = await one<{ id: string }>('select id from users where email = $1', [email]);
  if (u) return u.id;
  const admin = process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.toLowerCase()
    && !(await one("select 1 from users where role = 'admin'"));
  const n = await one<{ id: string }>(
    'insert into users(email, name, handle, role, pw_hash) values ($1,$2,$3,$4,$5) returning id',
    [email, name, admin ? 'gallery-crypto' : newHandle(), admin ? 'admin' : 'collector', hashPassword(randomBytes(24).toString('base64url'))],
  );
  return n!.id;
}
