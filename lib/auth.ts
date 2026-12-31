import 'server-only';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { one } from './db';

export type Role = 'admin' | 'dealer' | 'collector';
export interface User {
  id: string;
  email: string;
  name: string;
  handle: string;
  role: Role;
  shop: string;
  city: string;
  bio: string;
  instagram: string;
}

const COOKIE = 'gc_session';
const DAYS = 30;

export function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  // No SESSION_SECRET of its own: derive one from a strong secret Vercel already holds
  // (the Supabase link's JWT secret or service key), so nobody has to paste a new key.
  const base = process.env.SUPABASE_JWT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (base && base.length >= 32) return createHmac('sha256', base).update('gallery-crypto session v1').digest('base64url');
  if (process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV !== 'preview') throw new Error('SESSION_SECRET must be set (32+ characters)');
  return 'dev-only-secret-change-me-dev-only-secret';
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function checkPassword(pw: string, stored: string): boolean {
  const [, s, k] = stored.split('$');
  if (!s || !k) return false;
  const key = scryptSync(pw, Buffer.from(s, 'base64'), 32);
  const want = Buffer.from(k, 'base64');
  return key.length === want.length && timingSafeEqual(key, want);
}

function sign(v: string) {
  return createHmac('sha256', secret()).update(v).digest('base64url');
}

export function startSession(userId: string) {
  const exp = Date.now() + DAYS * 864e5;
  const v = `${userId}.${exp}`;
  cookies().set(COOKIE, `${v}.${sign(v)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: DAYS * 86400,
  });
}
export function endSession() {
  cookies().delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const raw = cookies().get(COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [id, exp, mac] = parts;
  const want = sign(`${id}.${exp}`);
  if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  if (Number(exp) < Date.now()) return null;
  const u = await one<User & { pw_changed_at: Date | null }>(
    'select id, email, name, handle, role, shop, city, bio, instagram, pw_changed_at from users where id = $1',
    [id],
  );
  // A session started before the last password change is no longer valid.
  if (u?.pw_changed_at && Number(exp) - DAYS * 864e5 < new Date(u.pw_changed_at).getTime() - 30_000) return null;
  if (u) delete (u as { pw_changed_at?: unknown }).pw_changed_at;
  return u;
}

export async function requireUser(next = '/'): Promise<User> {
  const u = await currentUser();
  if (!u) redirect(`/login?next=${encodeURIComponent(next)}`);
  return u;
}
export async function requireRole(roles: Role[], next = '/'): Promise<User> {
  const u = await requireUser(next);
  if (!roles.includes(u.role)) redirect('/');
  return u;
}

export function newHandle(): string {
  return 'c-' + randomBytes(3).toString('hex').toUpperCase();
}
export function newCode(): string {
  return randomBytes(9).toString('base64url');
}

// Short signed tokens (e.g. "this NFC tap was verified at time T").
export function signToken(payload: Record<string, string | number>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign('tok:' + body)}`;
}
export function readToken<T = Record<string, unknown>>(token: string | undefined | null, maxAgeMs: number): T | null {
  if (!token) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const want = sign('tok:' + body);
  if (mac.length !== want.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { t: number };
    if (typeof p.t !== 'number' || Date.now() - p.t > maxAgeMs) return null;
    return p;
  } catch {
    return null;
  }
}
