'use client';
// 3Dスキャンのクラウド置き場（Supabase の非公開バケット「scans」と表「scans」）。
// iPhone で送ったスキャンを、ほかの端末（PC の Blender など）から開いて仕上げ、作品の3Dとして載せる。
import { supabase } from './supabase';

export type Measures = {
  length?: number;   // 着丈・全体の高さ（cm）→ 高さ方向
  width?: number;    // 全体の横幅（cm）→ 横方向（袖を広げた幅など、スキャンの外側の幅）
  depth?: number;    // 奥行（cm）→ 前後方向
  chest?: number;    // 身幅（記録用・2点の実寸合わせで使う）
  shoulder?: number; // 肩幅（同上）
  sleeve?: number;   // 袖丈（同上）
};
export type ScanRow = {
  id: string; created_at: string; updated_at: string; name: string; item_id: string | null;
  files: string[]; measures: Measures; status: 'uploaded' | 'finished' | 'attached';
  result_path: string | null; result_by: string; note: string;
};

const BUCKET = 'scans';
const MAX = 50 * 1024 * 1024;
const db = () => supabase()!;
const safe = (n: string) => n.normalize('NFKC').replace(/[^\w.\-]+/g, '_').slice(-120) || 'scan';

export const MEASURE_KEYS: { k: keyof Measures; en: string; ja: string; axis?: string }[] = [
  { k: 'length', en: 'Total length (height)', ja: '着丈（全体の高さ）', axis: 'H' },
  { k: 'width', en: 'Overall width', ja: '全体の横幅', axis: 'W' },
  { k: 'depth', en: 'Depth (front to back)', ja: '奥行（前後）', axis: 'D' },
  { k: 'chest', en: 'Chest width (flat)', ja: '身幅' },
  { k: 'shoulder', en: 'Shoulder width', ja: '肩幅' },
  { k: 'sleeve', en: 'Sleeve length', ja: '袖丈' },
];

export function cleanMeasures(m: Measures): Measures {
  const o: Measures = {};
  for (const { k } of MEASURE_KEYS) { const v = Number(m[k]); if (v > 0 && v < 1000) o[k] = Math.round(v * 10) / 10; }
  return o;
}

// ① 送る：元のスキャンをクラウドに置き、表に1行つくる
export async function sendScan(files: File[], name: string, measures: Measures, itemId: string | null, onProgress?: (i: number, n: number) => void): Promise<ScanRow> {
  const big = files.find((f) => f.size > MAX);
  if (big) throw new Error('TOO_BIG:' + big.name);
  const { data: row, error } = await db().from('scans').insert({ name: name || files[0]?.name || 'scan', measures: cleanMeasures(measures), item_id: itemId }).select('*').single();
  if (error) throw error;
  const paths: string[] = [];
  try {
    for (let i = 0; i < files.length; i++) {
      onProgress?.(i, files.length);
      const p = `${row.id}/raw/${safe(files[i].name)}`;
      const up = await db().storage.from(BUCKET).upload(p, files[i], { contentType: files[i].type || 'application/octet-stream', upsert: true });
      if (up.error) throw up.error;
      paths.push(p);
    }
  } catch (e) {
    if (paths.length) await db().storage.from(BUCKET).remove(paths);
    await db().from('scans').delete().eq('id', row.id);
    throw e;
  }
  const { data, error: e2 } = await db().from('scans').update({ files: paths, updated_at: new Date().toISOString() }).eq('id', row.id).select('*').single();
  if (e2) throw e2;
  return data as ScanRow;
}

// 一覧。Blender から仕上がりが届いていれば「仕上げ済み」にする
export async function listScans(): Promise<ScanRow[]> {
  const { data, error } = await db().from('scans').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const rows = (data || []) as ScanRow[];
  await Promise.all(rows.filter((r) => r.status === 'uploaded').map(async (r) => {
    const { data: ls } = await db().storage.from(BUCKET).list(r.id, { limit: 20 });
    const hit = (ls || []).find((o) => o.name === 'result.glb');
    if (!hit) return;
    const path = `${r.id}/result.glb`;
    const { data: up } = await db().from('scans').update({ status: 'finished', result_path: path, result_by: 'blender', updated_at: new Date().toISOString() }).eq('id', r.id).select('*').single();
    if (up) Object.assign(r, up);
  }));
  return rows;
}

export async function updateScan(id: string, patch: Partial<Pick<ScanRow, 'name' | 'item_id' | 'measures' | 'note'>>) {
  const p = { ...patch, ...(patch.measures ? { measures: cleanMeasures(patch.measures) } : {}), updated_at: new Date().toISOString() };
  const { error } = await db().from('scans').update(p).eq('id', id);
  if (error) throw error;
}

export async function deleteScan(r: ScanRow) {
  const all = [...r.files, ...(r.result_path ? [r.result_path] : [])];
  if (all.length) await db().storage.from(BUCKET).remove(all);
  const { error } = await db().from('scans').delete().eq('id', r.id);
  if (error) throw error;
}

// 元のファイルをこの端末に取り込む（この端末で整えるとき）
export async function downloadRaw(r: ScanRow): Promise<File[]> {
  const out: File[] = [];
  for (const p of r.files) {
    const { data, error } = await db().storage.from(BUCKET).download(p);
    if (error) throw error;
    out.push(new File([data], p.split('/').pop() || 'scan', { type: data.type }));
  }
  return out;
}

export async function resultUrl(r: ScanRow): Promise<string> {
  if (!r.result_path) return '';
  const { data } = await db().storage.from(BUCKET).createSignedUrl(r.result_path, 3600);
  return data?.signedUrl || '';
}

// この端末で整えた GLB をクラウドに置く
export async function saveResult(r: ScanRow, file: File, by: 'web' | 'blender' = 'web') {
  const path = `${r.id}/result.glb`;
  const up = await db().storage.from(BUCKET).upload(path, file, { contentType: 'model/gltf-binary', upsert: true });
  if (up.error) throw up.error;
  const { error } = await db().from('scans').update({ status: 'finished', result_path: path, result_by: by, updated_at: new Date().toISOString() }).eq('id', r.id);
  if (error) throw error;
}

// ③ 作品に載せる：仕上げた GLB を公開用の models バケットに写し、作品の3Dに登録
export async function attachToItem(r: ScanRow, itemId: string) {
  if (!r.result_path) throw new Error('NO_RESULT');
  const { data: blob, error } = await db().storage.from(BUCKET).download(r.result_path);
  if (error) throw error;
  if (blob.size > MAX) throw new Error('TOO_BIG:result.glb');
  const path = `${itemId}/${crypto.randomUUID()}.glb`;
  const up = await db().storage.from('models').upload(path, blob, { contentType: 'model/gltf-binary', cacheControl: '31536000' });
  if (up.error) throw up.error;
  const { data: old } = await db().from('item_models').select('path').eq('item_id', itemId).maybeSingle();
  const { error: e2 } = await db().from('item_models').upsert({ item_id: itemId, path, name: `${safe(r.name)}.glb`, bytes: blob.size, source: 'scan', updated_at: new Date().toISOString() });
  if (e2) { await db().storage.from('models').remove([path]); throw e2; }
  if (old?.path && old.path !== path) await db().storage.from('models').remove([old.path]);
  const { error: e3 } = await db().from('scans').update({ status: 'attached', item_id: itemId, updated_at: new Date().toISOString() }).eq('id', r.id);
  if (e3) throw e3;
}

// PC の Blender（GC Scan アドオン）に渡す「リンクコード」。
// 元ファイルの一時ダウンロード URL（24時間）と、仕上がりを戻す一時アップロード URL（約2時間）を入れる。
// ログイン情報は入れない。期限が切れたら作り直す。
export async function makeLinkCode(r: ScanRow): Promise<{ code: string; expires: string }> {
  const files: { name: string; url: string }[] = [];
  for (const p of r.files) {
    const { data, error } = await db().storage.from(BUCKET).createSignedUrl(p, 60 * 60 * 24);
    if (error || !data) throw error || new Error('SIGN');
    files.push({ name: p.split('/').pop() || 'scan', url: data.signedUrl });
  }
  const { data: put, error } = await db().storage.from(BUCKET).createSignedUploadUrl(`${r.id}/result.glb`, { upsert: true });
  if (error || !put) throw error || new Error('SIGN_UP');
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  const payload = { v: 1, kind: 'gc-scan', id: r.id, name: r.name, measures: r.measures, files, put: put.signedUrl, apikey: key, made: new Date().toISOString() };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { code: 'GCSCAN1.' + b64, expires: new Date(Date.now() + 2 * 3600 * 1000).toISOString() };
}
