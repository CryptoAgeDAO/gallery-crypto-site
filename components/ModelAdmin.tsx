'use client';
// 管理画面：作品の3D（1ステップ）。
//  3Dの作り方は2つだけ：①写真のみから3D ②写真＋スキャンから3D
//  作品ページの見せ方は 3D か 2D（写真）を選ぶ。「公開する」を押すと、変換 → 品質チェック → 公開 まで自動
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, modelUrl, photoUrl } from '@/lib/supabase';
import { MODELS_SQL } from '@/lib/modelsSql';
import ModelViewerLazy from './ModelViewerLazy';
import type { ViewerApi } from './ModelViewer';
import SnsExport from './SnsExport';
import { tt } from './Lang';
import { CLO_ACCEPT, type Unit } from '@/lib/cloImport';
import CloSource from './CloSource';

type Row = { item_id: string; path: string; name: string; bytes: number; updated_at: string; show3d?: boolean | null };
type How = 'photo' | 'scan' | 'clo';
const MAX = 50 * 1024 * 1024;
const SCAN_ACCEPT = '.glb,.gltf,.obj,.mtl,.ply,.stl,.fbx,.jpg,.jpeg,.png,.webp,.bin';
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
const ERR: Record<string, [string, string]> = {
  NO_GARMENT: ['The garment could not be separated from the background. Use a photo of the garment laid flat on a plain background.', '写真から服を切り抜けませんでした。無地の背景に平置きした服の写真を使ってください。'],
  POINTS: ['The scan is a point cloud (dots). Export it as a mesh (GLB / OBJ / FBX) from the scanning app.', 'スキャンが「点の集まり」です。スキャンアプリからメッシュ（GLB・OBJ・FBX）で書き出してください。'],
  NO_MESH: ['No shape found in the scan file.', 'スキャンファイルに形がありませんでした。'],
  '3D_FILE': ['Choose the scan file (.glb / .obj / .ply / .stl / .fbx).', 'スキャンファイル（.glb / .obj / .ply / .stl / .fbx）を選んでください。'],
};

export default function ModelAdmin({ itemId, photos = [], lengthCm }: { itemId?: string; photos?: string[]; lengthCm?: number }) {
  const db = supabase()!;
  const [row, setRow] = useState<Row | null>(null);
  const [missing, setMissing] = useState(false);
  const [how, setHow] = useState<How>(lengthCm ? 'scan' : 'photo');
  const [front, setFront] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [scan, setScan] = useState<File[]>([]);
  const [clo, setClo] = useState<File[]>([]);
  const [unit, setUnit] = useState<Unit>('auto');
  const [heightCm, setHeightCm] = useState(lengthCm || 0);
  const [show, setShow] = useState<'3d' | '2d'>('3d');
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState<string[]>([]);
  const [st, setSt] = useState('');
  const viewerApi = useRef<ViewerApi | null>(null);

  const load = useCallback(async () => {
    if (!itemId) return;
    const { data, error } = await db.from('item_models').select('*').eq('item_id', itemId).maybeSingle();
    if (error) {
      if (/item_models|relation|schema cache/i.test(error.message)) setMissing(true);
      else setSt(tt('Could not load: ', '読み込めませんでした：') + error.message);
      return;
    }
    setMissing(false);
    const r = (data as Row) || null;
    setRow(r);
    if (r) setShow(r.show3d === false ? '2d' : '3d');
  }, [db, itemId]);
  useEffect(() => { load(); }, [load]);

  const setupDb = async () => {
    const { data } = await db.auth.getSession();
    const r = await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${data.session?.access_token || ''}` } });
    return r.ok;
  };
  const setup = async () => {
    setSt(tt('Setting up…', '準備中…'));
    if (await setupDb()) { setSt(tt('Ready', '準備できました')); setTimeout(load, 800); }
    else setSt(tt('Automatic setup failed — copy the setup code and run it in Supabase.', '自動セットアップに失敗しました — セットアップのコードを Supabase の SQL エディタで実行してください。'));
  };

  // 作品の写真から選ぶ（1枚目＝正面、2枚目＝背面）
  const usePiecePhoto = async (path: string) => {
    const b = await (await fetch(photoUrl(path))).blob();
    const f = new File([b], path.split('/').pop() || 'photo.jpg', { type: b.type || 'image/jpeg' });
    if (!front || (front && back)) { setFront(f); setBack(null); } else setBack(f);
  };

  // 見せ方だけ変える（3D ⇄ 2D）
  const saveShow = async (v: '3d' | '2d') => {
    setShow(v);
    if (!row || !itemId) return;
    let { error } = await db.from('item_models').update({ show3d: v === '3d' }).eq('item_id', itemId);
    if (error && /show3d/i.test(error.message) && (await setupDb())) ({ error } = await db.from('item_models').update({ show3d: v === '3d' }).eq('item_id', itemId));
    setSt(error ? tt('Error: ', 'エラー：') + error.message : v === '3d' ? tt('The piece page now opens in 3D', '作品ページは3Dで表示されます') : tt('The piece page now shows photos only', '作品ページは写真（2D）で表示されます'));
  };

  const ready = how === 'photo' ? !!front : how === 'clo' ? clo.some((f) => /\.(glb|gltf|obj|fbx)$/i.test(f.name)) : scan.length > 0;

  // 公開する：変換 → 品質チェック → アップロード
  const publish = async () => {
    if (!itemId || !ready || busy) return;
    setBusy(true); setSt(''); setSteps([]);
    const say = (m: [string, string]) => setSteps((s) => [...s, tt(...m)]);
    try {
      // 3D の処理は重いので、押したときに読み込む
      const [{ fromPhotos, fromScan }, { checkModel }] = await Promise.all([import('@/lib/make3d'), import('@/lib/modelCheck')]);
      let file: File;
      if (how === 'clo') {
        // CLO 3D の書き出しは形も素材もそのまま使う（切り抜きや床の除去はしない）。単位だけ m にそろえる
        say(['Reading the CLO 3D export…', 'CLO 3D の書き出しを読み込んでいます…']);
        const { cloToGlb } = await import('@/lib/cloImport');
        const r = await cloToGlb(clo, { unit, heightCm });
        say([`Size ${r.sizeCm.map((v) => v.toFixed(0)).join(' × ')} cm (unit: ${r.unit}) · ${r.tris.toLocaleString()} triangles · ${r.textures} textures`, `大きさ ${r.sizeCm.map((v) => v.toFixed(0)).join(' × ')} cm（単位：${r.unit}）・三角形 ${r.tris.toLocaleString()}・画像 ${r.textures}枚`]);
        file = r.file;
      } else file = how === 'photo' ? await fromPhotos(front!, back, heightCm, say) : await fromScan(scan, front, back, heightCm, say);
      say(['Checking quality…', '品質をチェックしています…']);
      const rep = await checkModel(file);
      const bad = rep.items.filter((i) => i.level === 'bad');
      if (file.size > MAX || bad.length) throw new Error(bad.map((b) => `${tt(...b.label)}: ${tt(...b.detail)}${b.fix ? ' — ' + tt(...b.fix) : ''}`).join(' / ') || tt('Over 50 MB', '50MB を超えています'));
      say(['Publishing…', '公開しています…']);
      const path = `${itemId}/${crypto.randomUUID()}.glb`;
      const up = await db.storage.from('models').upload(path, file, { contentType: 'model/gltf-binary', cacheControl: '31536000' });
      if (up.error) throw up.error;
      const rec = { item_id: itemId, path, name: file.name, bytes: file.size, source: how, show3d: show === '3d', updated_at: new Date().toISOString() };
      let { error } = await db.from('item_models').upsert(rec);
      if (error && /show3d/i.test(error.message) && (await setupDb())) ({ error } = await db.from('item_models').upsert(rec));
      if (error) { await db.storage.from('models').remove([path]); throw error; }
      if (row?.path) await db.storage.from('models').remove([row.path]);
      setFront(null); setBack(null); setScan([]); setClo([]); setSteps([]);
      setSt(show === '3d' ? tt('Published — the piece opens in 3D on the site', '公開しました — サイトの作品ページが3Dで開きます') : tt('Saved — the piece shows photos (2D); switch to 3D any time', '保存しました — 作品ページは写真（2D）で表示中。いつでも3Dに切り替えられます'));
      await load();
    } catch (e) {
      const k = (e as Error).message;
      setSt(tt('Could not finish: ', 'できませんでした：') + (ERR[k] ? tt(...ERR[k]) : k));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!row || !itemId) return;
    if (!confirm(tt('Remove the 3D model from this piece?', 'この作品の3Dモデルを外しますか？'))) return;
    setBusy(true);
    const { error } = await db.from('item_models').delete().eq('item_id', itemId);
    if (!error) await db.storage.from('models').remove([row.path]);
    setBusy(false);
    setSt(error ? tt('Error: ', 'エラー：') + error.message : tt('Removed', '外しました'));
    load();
  };

  const fileBtn = (label: string, f: File | null, set: (f: File | null) => void, accept = 'image/*') => (
    <label className={'btn' + (f ? ' primary' : '')} style={{ cursor: 'pointer', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
      {f ? `${label}：${f.name}` : label}
      <input type="file" accept={accept} hidden onChange={(e) => { set(e.target.files?.[0] || null); e.target.value = ''; }} />
    </label>
  );

  return (
    <div className="sec wide m3d" style={{ gridColumn: '1/-1' }}>
      <h4>{tt('3D', '3D')}</h4>
      {!itemId ? (
        <p className="note">{tt('Save the piece first, then open it again to add its 3D.', 'まず作品を保存し、もう一度開いてから3Dを追加してください。')}</p>
      ) : missing ? (
        <>
          <p>{tt('One-time setup is needed before the first 3D model.', '最初の1回だけ、3D用の準備が必要です。')}</p>
          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn primary" onClick={setup}>{tt('Prepare 3D (once)', '3Dの準備（1回だけ）')}</button>
            <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(MODELS_SQL); setSt(tt('Setup code copied', 'セットアップのコードをコピーしました')); } catch { setSt(tt('Could not copy', 'コピーできませんでした')); } }}>{tt('Copy setup code', 'セットアップのコードをコピー')}</button>
          </div>
        </>
      ) : (
        <>
          {row && (
            <div className="m3d-now">
              <p className="m3d-meta">{tt('On the site', 'サイトに公開中')} · {new Date(row.updated_at).toLocaleDateString(tt('en-US', 'ja-JP'))} · {mb(row.bytes)}</p>
              <ModelViewerLazy src={modelUrl(row.path)} compact onApi={(a) => { viewerApi.current = a; }} />
              <details className="m3d-more">
                <summary>{tt('Images and video for social media', 'SNS用の画像と動画')}</summary>
                <SnsExport api={viewerApi} name={row.name.replace(/\.glb$/i, '')} />
              </details>
            </div>
          )}

          <CloSource itemId={itemId} glbUrl={row ? modelUrl(row.path) : null} photos={photos} lengthCm={heightCm || undefined} />

          <div className="m3d-one">
            <fieldset>
              <legend>{row ? tt('Make the 3D again', '3Dを作り直す') : tt('How to make the 3D', '3Dの作り方')}</legend>
              <label className="m3d-opt">
                <input type="radio" name={`how-${itemId}`} checked={how === 'photo'} onChange={() => setHow('photo')} />
                <span><b>{tt('From photos only', '写真のみから3D')}</b><small>{tt('Front photo (and back, if you have it), garment laid flat on a plain background', '正面の写真（あれば背面も）。無地の背景に平置きした服')}</small></span>
              </label>
              <label className="m3d-opt">
                <input type="radio" name={`how-${itemId}`} checked={how === 'scan'} onChange={() => setHow('scan')} />
                <span><b>{tt('From photos + a 3D scan', '写真＋スキャンから3D')}</b><small>{tt('The scan gives the shape; if it has no colour, the photos give it', 'スキャンで形を、スキャンに色がなければ写真で色をつけます')}</small></span>
              </label>
              <label className="m3d-opt">
                <input type="radio" name={`how-${itemId}`} checked={how === 'clo'} onChange={() => setHow('clo')} />
                <span><b>{tt('From CLO 3D', 'CLO 3D から')}</b><small>{tt('Export from CLO (File ▶ Export ▶ glTF/GLB, OBJ or FBX) and choose the file — for OBJ, also the .mtl and texture images. Shape and fabric are kept as made in CLO.', 'CLO で書き出したファイル（ファイル ▶ エクスポート ▶ glTF/GLB・OBJ・FBX）を選びます。OBJ のときは .mtl と生地の画像もいっしょに。形も生地も CLO で作ったまま使います。')}</small></span>
              </label>

              {photos.length > 0 && (
                <div className="m3d-pics">
                  <span className="note">{tt('Tap the piece’s photos: 1st = front, 2nd = back', '作品の写真をタップ：1枚目＝正面、2枚目＝背面')}</span>
                  <div>
                    {photos.slice(0, 8).map((p) => (
                      <button key={p} type="button" onClick={() => usePiecePhoto(p)} title={p}>
                        <img src={photoUrl(p)} alt="" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {how === 'clo' && (
                <div className="row" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
                  <label className={'btn' + (clo.length ? ' primary' : '')} style={{ cursor: 'pointer', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {clo.length ? `CLO：${clo.map((f) => f.name).join(' + ')}` : tt('CLO export files', 'CLO の書き出しファイル')}
                    <input type="file" multiple accept={CLO_ACCEPT} hidden onChange={(e) => { setClo(Array.from(e.target.files || [])); e.target.value = ''; }} />
                  </label>
                  <label className="m3d-unit">{tt('Unit', '単位')}
                    <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                      <option value="auto">{tt('Auto', '自動')}</option><option value="mm">mm</option><option value="cm">cm</option><option value="m">m</option>
                    </select>
                  </label>
                </div>
              )}
              {how !== 'clo' && <div className="row" style={{ justifyContent: 'flex-start' }}>
                {fileBtn(tt('Front photo', '正面の写真'), front, setFront)}
                {fileBtn(tt('Back photo (optional)', '背面の写真（任意）'), back, setBack)}
                {how === 'scan' && (
                  <label className={'btn' + (scan.length ? ' primary' : '')} style={{ cursor: 'pointer' }}>
                    {scan.length ? `${tt('Scan', 'スキャン')}：${scan.map((f) => f.name).join(' + ')}` : tt('Scan file', 'スキャンファイル')}
                    <input type="file" multiple accept={SCAN_ACCEPT} hidden onChange={(e) => { setScan(Array.from(e.target.files || [])); e.target.value = ''; }} />
                  </label>
                )}
              </div>}
              <label className="m3d-h">
                <span>{tt('Real length (cm) — from the base of the neck at the shoulder to the hem, measured flat', '実物の着丈（cm）— 平置きで、肩の首の付け根から裾まで')}{lengthCm ? tt(' · from the field', '・現場で測った値') : ''}{how === 'clo' ? tt(' · optional for CLO: leave empty to keep CLO’s size', '・CLO のときは空欄なら CLO の大きさのまま') : ''}</span>
                <input type="number" inputMode="decimal" min={0} step={0.5} placeholder="70" value={heightCm || ''} onChange={(e) => setHeightCm(Math.max(0, Number(e.target.value) || 0))} />
              </label>
            </fieldset>

            <fieldset>
              <legend>{tt('On the piece page', '作品ページの見せ方')}</legend>
              <div className="m3d-show">
                <label><input type="radio" name={`show-${itemId}`} checked={show === '3d'} onChange={() => saveShow('3d')} /> 3D</label>
                <label><input type="radio" name={`show-${itemId}`} checked={show === '2d'} onChange={() => saveShow('2d')} /> {tt('2D (photos)', '2D（写真）')}</label>
              </div>
            </fieldset>

            <div className="row" style={{ justifyContent: 'flex-start' }}>
              <button type="button" className="btn primary" disabled={!ready || busy} onClick={publish}>{busy ? tt('Working…', '処理中…') : tt('Publish', '公開する')}</button>
              {row && <button type="button" className="btn" disabled={busy} onClick={remove}>{tt('Remove 3D', '3Dを外す')}</button>}
            </div>
            {steps.length > 0 && <ul className="sc-log">{steps.map((s, i) => <li key={i}>{s}</li>)}</ul>}
          </div>
        </>
      )}
      {st && <p className="status">{st}</p>}
    </div>
  );
}
