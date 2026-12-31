import 'server-only';
import { cookies, headers } from 'next/headers';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/types';
import { one, q } from './db';
import { readToken, signToken, type User } from './auth';

// Face ID / Touch ID sign-in (passkeys). The phone keeps the private key; we keep only the public key.
// The site's own address decides which passkeys work, so the same code serves preview and production.

const CHALLENGE = 'gc_pk';

function where() {
  const h = headers();
  const host = (h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost').split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim();
  return { rpID: host.split(':')[0], origin: `${proto}://${host}` };
}

function keepChallenge(kind: 'reg' | 'auth', challenge: string, userId = '') {
  cookies().set(CHALLENGE, signToken({ k: kind, c: challenge, u: userId, t: Date.now() }), {
    httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 300,
  });
}
function takeChallenge(kind: 'reg' | 'auth') {
  const tok = readToken<{ k: string; c: string; u: string }>(cookies().get(CHALLENGE)?.value, 300_000);
  cookies().delete(CHALLENGE);
  return tok && tok.k === kind ? tok : null;
}

export type Passkey = { id: string; label: string; created_at: string; last_used_at: string | null };
export const passkeysOf = (userId: string) =>
  q<Passkey>('select id, label, created_at, last_used_at from passkeys where user_id = $1 order by created_at', [userId]);

export async function registrationOptions(user: User) {
  const { rpID } = where();
  const existing = await q<{ id: string; transports: string }>('select id, transports from passkeys where user_id = $1', [user.id]);
  const opts = await generateRegistrationOptions({
    rpName: 'GALLERY CRYPTO',
    rpID,
    userName: user.email,
    userDisplayName: user.handle,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: (c.transports ? c.transports.split(',') : undefined) as any })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  keepChallenge('reg', opts.challenge, user.id);
  return opts;
}

export async function finishRegistration(user: User, response: RegistrationResponseJSON, label: string) {
  const ch = takeChallenge('reg');
  if (!ch || ch.u !== user.id) throw new Error('This step took too long. Try again.');
  const { rpID, origin } = where();
  const v = await verifyRegistrationResponse({ response, expectedChallenge: ch.c, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
  if (!v.verified || !v.registrationInfo) throw new Error('The phone did not confirm. Try again.');
  const { credentialID, credentialPublicKey, counter } = v.registrationInfo;
  await q(
    `insert into passkeys(id, user_id, public_key, counter, transports, label) values ($1,$2,$3,$4,$5,$6)
       on conflict (id) do nothing`,
    [credentialID, user.id, Buffer.from(credentialPublicKey), counter, (response.response.transports ?? []).join(','), label.slice(0, 60)],
  );
}

export async function authenticationOptions() {
  const { rpID } = where();
  const opts = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  keepChallenge('auth', opts.challenge);
  return opts;
}

// Returns the user id the passkey belongs to.
export async function finishAuthentication(response: AuthenticationResponseJSON): Promise<string> {
  const ch = takeChallenge('auth');
  if (!ch) throw new Error('This step took too long. Try again.');
  const pk = await one<{ id: string; user_id: string; public_key: Buffer; counter: string; transports: string }>(
    'select id, user_id, public_key, counter, transports from passkeys where id = $1', [response.id],
  );
  if (!pk) throw new Error('This Face ID key is not registered here. Sign in with your password and turn on Face ID again.');
  const { rpID, origin } = where();
  const v = await verifyAuthenticationResponse({
    response, expectedChallenge: ch.c, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    authenticator: {
      credentialID: pk.id,
      credentialPublicKey: new Uint8Array(pk.public_key),
      counter: Number(pk.counter),
      transports: (pk.transports ? pk.transports.split(',') : undefined) as any,
    },
  });
  if (!v.verified) throw new Error('Face ID did not match.');
  await q('update passkeys set counter = $2, last_used_at = now() where id = $1', [pk.id, v.authenticationInfo.newCounter]);
  return pk.user_id;
}

export const removePasskey = (userId: string, id: string) => q('delete from passkeys where id = $1 and user_id = $2', [id, userId]);
