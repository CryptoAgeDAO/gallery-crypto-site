import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { q, one, tx } from './db';
import { appendEvent } from './ledger';
import type { User } from './auth';

// 3D models for pieces, uploaded by the Mac kit.
// Big files go straight from the Mac to Supabase Storage through a one-time signed URL
// (Vercel functions only accept ~4.5 MB). Without Supabase settings (local runs), files
// are kept in the database instead.

export const KINDS = {
  glb: { mime: 'model/gltf-binary', max: 50 * 2 ** 20 },   // Supabase free plan: 50 MB per file
  usdz: { mime: 'model/vnd.usdz+zip', max: 50 * 2 ** 20 },
  poster: { mime: 'image/jpeg', max: 10 * 2 ** 20 },
  turntable: { mime: 'video/mp4', max: 60 * 2 ** 20 },
} as const;
export type Kind = keyof typeof KINDS;
const BUCKET = 'models';

const sb = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
};
export const storageMode = () => (sb() ? 'supabase' : 'db');

async function sbFetch(path: string, init: RequestInit = {}) {
  const s = sb()!;
  return fetch(`${s.url}/storage/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${s.key}`, apikey: s.key, ...(init.headers ?? {}) },
  });
}

let bucketReady = false;
async function ensureBucket() {
  if (bucketReady) return;
  const r = await sbFetch('/bucket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
  });
  if (!r.ok && r.status !== 409 && r.status !== 400) throw new Error(`storage bucket: ${r.status} ${await r.text()}`);
  bucketReady = true;
}

// ---- Kit keys ---------------------------------------------------------------

const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');

export async function createKitKey(user: User, label: string) {
  const key = `gck_${randomBytes(24).toString('base64url')}`;
  await q('insert into kit_keys(user_id, key_hash, label) values ($1,$2,$3)', [user.id, hashKey(key), label.slice(0, 60)]);
  return key;
}

export async function revokeKitKey(user: User, id: string) {
  await q('update kit_keys set revoked_at = now() where id = $1 and user_id = $2', [id, user.id]);
}

export function listKitKeys(userId: string) {
  return q<{ id: string; label: string; created_at: Date; last_used_at: Date | null }>(
    'select id, label, created_at, last_used_at from kit_keys where user_id = $1 and revoked_at is null order by created_at desc',
    [userId],
  );
}

/** The person behind a kit request, or null. Only dealers and the administrator can use the kit. */
export async function kitUser(req: Request): Promise<User | null> {
  const m = /^Bearer\s+(gck_[A-Za-z0-9_-]{20,})$/.exec(req.headers.get('authorization') ?? '');
  if (!m) return null;
  const u = await one<User & { key_id: string }>(
    `select u.id, u.email, u.name, u.handle, u.role, u.shop, u.city, u.bio, u.instagram, k.id as key_id
       from kit_keys k join users u on u.id = k.user_id
      where k.key_hash = $1 and k.revoked_at is null and u.role in ('dealer','admin')`,
    [hashKey(m[1])],
  );
  if (!u) return null;
  await q('update kit_keys set last_used_at = now() where id = $1', [u.key_id]);
  return u;
}

/** Pieces this person may attach a 3D model to: their own finds (any status), or every piece for the administrator. */
export function kitPieces(user: User) {
  return q<{ id: string; title: string; status: string; has_model: boolean }>(
    `select p.id, p.title, p.status,
            exists (select 1 from models m where m.piece_id = p.id and m.kind = 'glb' and m.status = 'ready') as has_model
       from pieces p
      where ($2 or p.dealer_id = $1) and p.status <> 'rejected'
      order by p.created_at desc limit 300`,
    [user.id, user.role === 'admin'],
  );
}

export async function mayAttach(user: User, pieceId: string) {
  const p = await one<{ dealer_id: string; status: string }>('select dealer_id, status from pieces where id = $1', [pieceId]);
  if (!p || p.status === 'rejected') return false;
  return user.role === 'admin' || p.dealer_id === user.id;
}

// ---- Upload: start, send, finish -----------------------------------------------

export interface FileSpec { kind: Kind; bytes: number; sha256: string }

export async function startUpload(user: User, pieceId: string, files: FileSpec[], method: string, origin: string) {
  if (!(await mayAttach(user, pieceId))) throw new Error('You can only add 3D models to pieces you registered.');
  if (!files.some((f) => f.kind === 'glb')) throw new Error('A .glb model is required.');
  const seen = new Set<string>();
  for (const f of files) {
    if (!(f.kind in KINDS)) throw new Error(`Unknown file kind: ${f.kind}`);
    if (seen.has(f.kind)) throw new Error(`Only one ${f.kind} file per upload.`);
    seen.add(f.kind);
    if (!(f.bytes > 0 && f.bytes <= KINDS[f.kind].max)) throw new Error(`${f.kind} is too large (max ${KINDS[f.kind].max / 2 ** 20} MB).`);
    if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error('Bad checksum.');
  }
  const mode = storageMode();
  if (mode === 'supabase') await ensureBucket();
  const out: { id: string; kind: Kind; url: string; headers: Record<string, string> }[] = [];
  for (const f of files) {
    const ext = f.kind === 'poster' ? 'jpg' : f.kind === 'turntable' ? 'mp4' : f.kind;
    const path = `${pieceId}/${f.sha256.slice(0, 16)}.${ext}`;
    const row = await one<{ id: string }>(
      `insert into models(piece_id, kind, storage, path, mime, bytes, sha256, method, uploaded_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [pieceId, f.kind, mode, path, KINDS[f.kind].mime, f.bytes, f.sha256, method.slice(0, 40), user.id],
    );
    if (mode === 'supabase') {
      const r = await sbFetch(`/object/upload/sign/${BUCKET}/${path}`, { method: 'POST', headers: { 'x-upsert': 'true' } });
      if (!r.ok) throw new Error(`storage sign: ${r.status} ${await r.text()}`);
      const j = (await r.json()) as { url: string };
      out.push({ id: row!.id, kind: f.kind, url: `${sb()!.url}/storage/v1${j.url}`, headers: { 'Content-Type': KINDS[f.kind].mime, 'x-upsert': 'true' } });
    } else {
      out.push({ id: row!.id, kind: f.kind, url: `${origin}/api/kit/files/${row!.id}`, headers: { 'Content-Type': KINDS[f.kind].mime } });
    }
  }
  return { mode, files: out };
}

/** Database mode only: receive the bytes of one pending file. */
export async function receiveFile(user: User, id: string, body: ArrayBuffer) {
  const m = await one<any>("select * from models where id = $1 and status = 'pending' and storage = 'db'", [id]);
  if (!m || m.uploaded_by !== user.id) throw new Error('Upload not found.');
  const buf = Buffer.from(body);
  if (buf.length !== Number(m.bytes)) throw new Error(`Expected ${m.bytes} bytes, got ${buf.length}.`);
  if (createHash('sha256').update(buf).digest('hex') !== m.sha256) throw new Error('Checksum does not match.');
  await q('update models set data = $2 where id = $1', [id, buf]);
}

/** Check every file arrived intact, make them the piece's current model and write it into the record. */
export async function finishUpload(user: User, ids: string[]) {
  const rows = await q<any>("select id, piece_id, kind, storage, path, bytes, sha256, method, uploaded_by, data is not null as has_data from models where id = any($1::uuid[]) and status = 'pending'", [ids]);
  if (!rows.length || rows.length !== ids.length || rows.some((r) => r.uploaded_by !== user.id)) throw new Error('Upload not found.');
  const pieceId = rows[0].piece_id as string;
  if (rows.some((r) => r.piece_id !== pieceId)) throw new Error('Files belong to different pieces.');
  for (const r of rows) {
    if (r.storage === 'db') {
      if (!r.has_data) throw new Error(`${r.kind} was not received.`);
    } else {
      const got = await sbFetch(`/object/${BUCKET}/${r.path}`);
      if (!got.ok) throw new Error(`${r.kind} was not received (${got.status}).`);
      const buf = Buffer.from(await got.arrayBuffer());
      if (createHash('sha256').update(buf).digest('hex') !== r.sha256) throw new Error(`${r.kind} arrived damaged; upload again.`);
    }
  }
  await tx(async (db) => {
    for (const r of rows) {
      await db.q("update models set status = 'replaced' where piece_id = $1 and kind = $2 and status = 'ready'", [pieceId, r.kind]);
      await db.q("update models set status = 'ready', ready_at = now() where id = $1", [r.id]);
    }
    const glb = rows.find((r) => r.kind === 'glb');
    const usdz = rows.find((r) => r.kind === 'usdz');
    await appendEvent(db, pieceId, 'model_added', {
      by: user.handle,
      method: glb.method,
      glb_sha256: glb.sha256,
      ...(usdz ? { usdz_sha256: usdz.sha256 } : {}),
    }, user.id);
  });
  return { pieceId };
}

// ---- Reading -----------------------------------------------------------------

export interface PieceModel { glb: string; usdz: string | null; poster: string | null; method: string }

export async function modelFor(pieceId: string): Promise<PieceModel | null> {
  const rows = await q<{ id: string; kind: Kind; method: string }>(
    "select id, kind, method from models where piece_id = $1 and status = 'ready'",
    [pieceId],
  );
  const by = (k: Kind) => rows.find((r) => r.kind === k);
  const glb = by('glb');
  if (!glb) return null;
  const u = (r?: { id: string }) => (r ? `/api/model/${r.id}` : null);
  return { glb: u(glb)!, usdz: u(by('usdz')), poster: u(by('poster')), method: glb.method };
}

export async function modelFile(id: string) {
  return one<{ storage: string; path: string; mime: string; data: Uint8Array | null; status: string }>(
    "select storage, path, mime, data, status from models where id = $1 and status in ('ready','replaced')",
    [id],
  );
}

export const publicUrl = (path: string) => `${sb()!.url}/storage/v1/object/public/${BUCKET}/${path}`;

/** The ready .glb of each piece that has one (for the home page's 3D room). */
export async function glbFor(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await q<{ piece_id: string; id: string }>(
    "select piece_id, id from models where kind = 'glb' and status = 'ready' and piece_id = any($1::text[])",
    [ids],
  );
  return new Map(rows.map((r) => [r.piece_id, `/api/model/${r.id}`]));
}
