import 'server-only';
import { one, q } from './db';
import type { User } from './auth';
import { mayAttach } from './models';
import { pushUser } from './push';

export const MIN_FRAMES = 20;
export const MAX_FRAMES = 160;
const STALE = "interval '3 hours'";

export interface Capture {
  id: string; piece_id: string; user_id: string; status: string; frames: number; height_cm: number | null;
  source: string; message: string; result_url: string | null; created_at: Date; updated_at: Date;
}

export async function startCapture(user: User, pieceId: string, heightCm: number | null, source: string) {
  if (!(await mayAttach(user, pieceId))) throw new Error('You can only shoot 3D for pieces you registered.');
  // Keep the free database small: pictures of failed or abandoned captures go after a week.
  await q(`delete from capture_frames where capture_id in (select id from captures where status in ('failed','uploading') and updated_at < now() - interval '7 days')`);
  // One open capture per piece and person: a new one replaces an unfinished upload.
  await q("delete from captures where piece_id = $1 and user_id = $2 and status = 'uploading'", [pieceId, user.id]);
  const c = await one<{ id: string }>(
    'insert into captures(piece_id, user_id, height_cm, source) values ($1,$2,$3,$4) returning id',
    [pieceId, user.id, heightCm && heightCm > 0 && heightCm < 1000 ? heightCm : null, ['camera', 'video', 'photos'].includes(source) ? source : 'camera'],
  );
  return c!.id;
}

async function own(user: User, id: string) {
  const c = await one<Capture>('select * from captures where id = $1', [id]);
  if (!c || (c.user_id !== user.id && user.role !== 'admin')) throw new Error('Capture not found.');
  return c;
}

export async function addFrame(user: User, id: string, n: number, data: Buffer) {
  const c = await own(user, id);
  if (c.status !== 'uploading') throw new Error('This capture was already sent.');
  if (!(n >= 0 && n < MAX_FRAMES)) throw new Error(`At most ${MAX_FRAMES} pictures.`);
  if (data.length < 2000 || data.length > 3.5 * 2 ** 20 || data[0] !== 0xff || data[1] !== 0xd8) throw new Error('Send JPEG pictures under 3.5 MB.');
  await q(
    'insert into capture_frames(capture_id, n, data) values ($1,$2,$3) on conflict (capture_id, n) do update set data = excluded.data',
    [id, n, data],
  );
  await q('update captures set frames = (select count(*) from capture_frames where capture_id = $1), updated_at = now() where id = $1', [id]);
}

export async function submitCapture(user: User, id: string) {
  const c = await own(user, id);
  if (c.status !== 'uploading') return;
  const n = (await one<{ n: number }>('select count(*)::int as n from capture_frames where capture_id = $1', [id]))!.n;
  if (n < MIN_FRAMES) throw new Error(`Only ${n} pictures arrived; at least ${MIN_FRAMES} are needed.`);
  await q("update captures set status = 'queued', frames = $2, updated_at = now() where id = $1", [id, n]);
}

export async function captureStatus(user: User, id: string) {
  return own(user, id);
}

export function capturesFor(user: User) {
  return q<Capture & { title: string }>(
    `select c.*, p.title from captures c join pieces p on p.id = c.piece_id
      where ($2 or c.user_id = $1) and c.created_at > now() - interval '30 days' and c.status <> 'uploading'
      order by c.created_at desc limit 50`,
    [user.id, user.role === 'admin'],
  );
}

// ---- kit side -------------------------------------------------------------------
// A dealer's kit takes their own jobs; the administrator's kit takes everyone's,
// so dealers with only an iPhone are covered by the GALLERY CRYPTO Mac.

export function openJobs(user: User) {
  return q<Capture & { title: string; handle: string }>(
    `select c.*, p.title, u.handle from captures c join pieces p on p.id = c.piece_id join users u on u.id = c.user_id
      where ($2 or c.user_id = $1)
        and (c.status = 'queued' or (c.status = 'processing' and c.claimed_at < now() - ${STALE}))
      order by c.created_at limit 10`,
    [user.id, user.role === 'admin'],
  );
}

export async function claimJob(user: User, id: string) {
  const r = await one<Capture>(
    `update captures set status = 'processing', claimed_by = $2, claimed_at = now(), updated_at = now(), message = 'Building the 3D model'
      where id = $1 and ($3 or user_id = $2)
        and (status = 'queued' or (status = 'processing' and claimed_at < now() - ${STALE}))
      returning *`,
    [id, user.id, user.role === 'admin'],
  );
  if (!r) throw new Error('This job was already taken.');
  return r;
}

export async function jobFrame(user: User, id: string, n: number) {
  return one<{ data: Uint8Array }>(
    `select f.data from capture_frames f join captures c on c.id = f.capture_id
      where f.capture_id = $1 and f.n = $2 and c.claimed_by = $3`,
    [id, n, user.id],
  );
}

export function jobFrameNumbers(id: string) {
  return q<{ n: number }>('select n from capture_frames where capture_id = $1 order by n', [id]);
}

export async function reportJob(user: User, id: string, ok: boolean, message: string, url: string | null) {
  const r = await one<{ id: string; user_id: string; piece_id: string }>(
    `update captures set status = $3, message = $4, result_url = $5, updated_at = now()
      where id = $1 and claimed_by = $2 and status = 'processing' returning id, user_id, piece_id`,
    [id, user.id, ok ? 'done' : 'failed', message.slice(0, 500), url],
  );
  if (!r) throw new Error('Job not found.');
  if (ok) await q('delete from capture_frames where capture_id = $1', [id]);
  await pushUser(r.user_id, ok
    ? { en: ['3D model ready', r.piece_id], ja: ['3Dモデルができました', r.piece_id], url: `/p/${r.piece_id}` }
    : { en: ['3D model failed', `${r.piece_id}: ${message.slice(0, 80)}`], ja: ['3D化できませんでした', `${r.piece_id}：${message.slice(0, 80)}`], url: '/capture' },
  ).catch(() => {});
}
