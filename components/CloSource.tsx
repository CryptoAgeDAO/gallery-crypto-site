'use client';
// CLO 3D で編集し直すための「元データ」：作品ごとに .zprj（CLO のプロジェクト）を非公開で保管し、いつでもダウンロードして CLO で開ける。
// サイトに出ている 3D も、CLO に読み込める形（GLB・OBJ）でダウンロードできる。
import { useCallback, useEffect, useState } from 'react';
import { supabase, photoUrl } from '@/lib/supabase';
import { backOf, frontOf } from '@/lib/photoRole';
import { tt } from './Lang';

type Src = { item_id: string; path: string; name: string; bytes: number; updated_at: string };
const MAX = 50 * 1024 * 1024; // 無料プランの1ファイルの上限
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

export default function CloSource({ itemId, glbUrl, photos = [], lengthCm }: { itemId: string; glbUrl: string | null; photos?: string[]; lengthCm?: number }) {
  const db = supabase()!;
  const [src, setSrc] = useState<Src | null>(null);
  const [st, setSt] = useState('');
  const [busy, setBusy] = useState(false);
  const setupDb = async () => { const { data } = await db.auth.getSession(); const r = await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${data.session?.access_token || ''}` } }); await new Promise((w) => setTimeout(w, 1500)); return r.ok; };
  const load = useCallback(async () => {
    let r = await db.from('item_clo').select('*').eq('item_id', itemId).maybeSingle();
    if (r.error && /item_clo|schema cache/.test(r.error.message) && (await setupDb())) r = await db.from('item_clo').select('*').eq('item_id', itemId).maybeSingle();
    if (!r.error) setSrc((r.data as Src) || null);
  }, [db, itemId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const upload = async (f: File) => {
    if (!/\.(zprj|zpac|zpt|dxf|zip)$/i.test(f.name)) return setSt(tt('Choose a CLO project (.zprj / .zpac), pattern (.dxf) or a .zip of them.', 'CLO のプロジェクト（.zprj／.zpac）、パターン（.dxf）、またはそれをまとめた .zip を選んでください。'));
    if (f.size > MAX) return setSt(tt('Over 50 MB. In CLO, lower the texture size or save without the avatar, then try again.', '50MB を超えています。CLO で生地の画像を小さくするか、アバターなしで保存してから、もう一度選んでください。'));
    setBusy(true); setSt(tt('Uploading…', 'アップロード中…'));
    const path = `${itemId}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`;
    const up = await db.storage.from('clo').upload(path, f, { contentType: 'application/octet-stream' });
    if (up.error) { setBusy(false); return setSt(up.error.message); }
    const rec = { item_id: itemId, path, name: f.name, bytes: f.size, updated_at: new Date().toISOString() };
    let r = await db.from('item_clo').upsert(rec);
    if (r.error && /item_clo|schema cache/.test(r.error.message) && (await setupDb())) r = await db.from('item_clo').upsert(rec);
    if (r.error) { await db.storage.from('clo').remove([path]); setBusy(false); return setSt(r.error.message); }
    if (src?.path) await db.storage.from('clo').remove([src.path]);
    setBusy(false); setSt(tt('Saved. Download it any time to edit in CLO 3D.', '保管しました。いつでもダウンロードして CLO 3D で編集できます。')); load();
  };
  const download = async () => {
    if (!src) return;
    const { data, error } = await db.storage.from('clo').createSignedUrl(src.path, 600, { download: src.name });
    if (error || !data) return setSt(error?.message || 'error');
    location.href = data.signedUrl;
  };
  const save = (b: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); };
  const dlGlb = async () => { if (!glbUrl) return; save(await (await fetch(glbUrl)).blob(), `gallery-crypto-${itemId.slice(0, 8)}.glb`); };
  const dlObj = async () => { if (!glbUrl) return; setBusy(true); try { const { glbToObj } = await import('@/lib/cloImport'); save(await glbToObj(glbUrl), `gallery-crypto-${itemId.slice(0, 8)}-mm.obj`); } finally { setBusy(false); } };

  // 写真から CLO 3D 用のキット（パターンの DXF＋生地の画像）
  const kit = async () => {
    const f = frontOf(photos), b = backOf(photos);
    if (!f) return setSt(tt('Add a front photo to the piece first.', '先に作品の正面の写真を入れてください。'));
    setBusy(true); setSt(tt('Making the CLO 3D kit…', 'CLO 3D 用のキットを作っています…'));
    try {
      const { makeCloKit } = await import('@/lib/cloKit');
      const get = async (p: string) => (await fetch(photoUrl(p))).blob();
      const r = await makeCloKit({ front: await get(f), back: b ? await get(b) : null, lengthCm: lengthCm || undefined, name: itemId.slice(0, 8) });
      save(r.zip, r.name);
      setSt(tt(`Kit ready — front panel ${(r.sizeMm[0] / 10).toFixed(0)} × ${(r.sizeMm[1] / 10).toFixed(0)} cm. Open README.txt for the steps.`, `キットを書き出しました（前身頃 ${(r.sizeMm[0] / 10).toFixed(0)} × ${(r.sizeMm[1] / 10).toFixed(0)} cm）。手順は中の README.txt にあります。`) + (lengthCm ? '' : tt(' No length was entered, so 70 cm was assumed.', ' 着丈が未入力のため、70cm として作りました。')));
    } catch (e) { setSt((e as Error).message === 'NO_GARMENT' ? tt('The garment outline could not be found. Use a photo of the garment laid flat on a plain background.', '服の輪郭が取れませんでした。無地の背景に平置きした写真を使ってください。') : (e as Error).message); }
    setBusy(false);
  };

  return (
    <details className="m3d-clo" open={!!src}>
      <summary>{tt('Edit in CLO 3D', 'CLO 3D で編集する')}{src ? ` · ${src.name}` : ''}</summary>
      <p className="m3d-dl">{tt('Start from the photos: a pattern of the outline (DXF, front and back) and the photos as fabric images. Import it in CLO 3D, sew, hang it on a hanger and edit.', '写真から始める：服の輪郭のパターン（DXF・前と後ろ）と、生地の画像になる写真のセット。CLO 3D に読み込み、縫い合わせてハンガーに掛け、そのまま編集できます。')} <button type="button" className="btn primary" disabled={busy} onClick={kit}>{tt('CLO 3D kit from photos', '写真から CLO 3D のキット')}</button></p>
      <ol className="m3d-steps">
        <li>{src ? <>{tt('Download the CLO project and open it in CLO 3D.', 'CLO のプロジェクトをダウンロードして、CLO 3D で開きます。')} <button type="button" className="btn primary" onClick={download}>{tt('Download', 'ダウンロード')} {src.name} ({mb(src.bytes)})</button></> : tt('Keep the CLO project (.zprj) here so it can be edited again later — from any computer.', 'あとで何度でも編集できるように、CLO のプロジェクト（.zprj）をここに保管します。どのパソコンからでも取り出せます。')}</li>
        <li>{tt('Edit in CLO 3D (patterns, fabric, colour, fit), then save the project.', 'CLO 3D で編集します（パターン・生地・色・シルエット）。終わったらプロジェクトを保存します。')} <label className="btn" style={{ cursor: 'pointer' }}>{src ? tt('Replace the project', 'プロジェクトを差し替える') : tt('Upload the project', 'プロジェクトを保管する')}<input type="file" accept=".zprj,.zpac,.zpt,.dxf,.zip" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /></label></li>
        <li>{tt('Export the 3D from CLO (File ▶ Export ▶ glTF/GLB — or OBJ / FBX) and publish it below with “From CLO 3D”. The site and the showroom use it as it is.', 'CLO から3Dを書き出し（ファイル ▶ エクスポート ▶ glTF/GLB、または OBJ・FBX）、下の「CLO 3D から」で公開します。サイトとショールームにそのまま出ます。')}</li>
      </ol>
      {glbUrl && (
        <p className="m3d-dl">
          {tt('The 3D on the site, to bring into CLO (Import ▶ glTF or OBJ — it opens as an avatar / trim, useful as a reference):', 'サイトに出ている3Dを CLO へ（インポート ▶ glTF または OBJ。アバター／トリムとして開くので、形の参考に）：')}
          <button type="button" className="btn" onClick={dlGlb}>GLB</button>
          <button type="button" className="btn" disabled={busy} onClick={dlObj}>OBJ (mm)</button>
        </p>
      )}
      {st && <p className="status">{st}</p>}
    </details>
  );
}
