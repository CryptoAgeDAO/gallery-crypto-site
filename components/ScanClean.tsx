'use client';
// スキャン整形：スマホの 3D スキャン（GLB / OBJ / PLY / STL / FBX）を、この端末の中で整えてサイト用の GLB にする。
// onGlb があれば「この作品に使う」で作品の 3D 欄に渡す（公開は 3D 欄のプレビューで確認してから）。
import { useRef, useState } from 'react';
import ModelViewerLazy from './ModelViewerLazy';
import { tt } from './Lang';
import { cleanScan, DEFAULT_OPTS, exportGLB, loadScan, rotateScan, SCAN_ACCEPT, sizeCm, toObject, triCount, type CleanOpts, type Scan } from '@/lib/scanClean';

const ERR: Record<string, [string, string]> = {
  '3D_FILE': ['Choose a 3D file (.glb / .obj / .ply / .stl / .fbx).', '3Dファイル（.glb / .obj / .ply / .stl / .fbx）を選んでください。'],
  POINTS: ['This is a point cloud / Gaussian splat (dots, no surface). Export a mesh (GLB, OBJ or FBX) from the scanning app.', '面のない「点の集まり」（点群・ガウシアンスプラット）です。スキャンアプリから「メッシュ」（GLB・OBJ・FBX）で書き出してください。'],
  NO_MESH: ['No surface found in this file.', 'このファイルには形（面）がありませんでした。'],
};

export default function ScanClean({ onGlb }: { onGlb?: (f: File) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [o, setO] = useState<CleanOpts>(DEFAULT_OPTS);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<[string, string][]>([]);
  const [out, setOut] = useState<{ file: File; url: string; mb: number; size: [number, number, number]; tris: number } | null>(null);
  const [err, setErr] = useState('');
  const scan = useRef<Scan | null>(null);
  const set = <K extends keyof CleanOpts>(k: K, v: CleanOpts[K]) => setO((p) => ({ ...p, [k]: v }));

  const show = (file: File, s: Scan) => {
    setOut((prev) => { if (prev) URL.revokeObjectURL(prev.url); return { file, url: URL.createObjectURL(file), mb: file.size / 1048576, size: sizeCm(s), tris: triCount(s) }; });
  };

  const run = async () => {
    if (!files.length) return;
    setBusy(true); setErr(''); setLog([]);
    try {
      const s = await loadScan(files);
      const r = await cleanScan(s, o, async (m) => { setLog((l) => [...l, m]); });
      scan.current = s;
      show(r.file, s);
    } catch (e) {
      const k = (e as Error).message;
      setErr(ERR[k] ? tt(...ERR[k]) : tt('Could not process this scan: ', 'このスキャンを処理できませんでした：') + k);
    } finally {
      setBusy(false);
    }
  };

  // 向きを直してから書き出し直す（掃除はやり直さない）
  const turn = async (axis: 'x' | 'y' | 'z', deg: number) => {
    const s = scan.current; if (!s || busy) return;
    setBusy(true);
    rotateScan(s, axis, deg);
    const buf = await exportGLB(toObject(s), o.maxTex);
    show(new File([buf], out?.file.name || 'scan_GC.glb', { type: 'model/gltf-binary' }), s);
    setBusy(false);
  };

  const save = () => {
    if (!out) return;
    const a = document.createElement('a'); a.href = out.url; a.download = out.file.name; a.click();
  };

  const num = (k: 'heightCm' | 'tris' | 'smooth' | 'keep', label: [string, string], step: number, min: number, max: number, hint?: [string, string]) => (
    <label className="sc-f">
      <span>{tt(...label)}</span>
      <input type="number" step={step} min={min} max={max} value={o[k]} onChange={(e) => set(k, Math.min(max, Math.max(min, Number(e.target.value) || 0)))} />
      {hint && <small>{tt(...hint)}</small>}
    </label>
  );

  return (
    <div className="sc">
      <ol className="sc-how">
        <li>{tt('Scan the garment with a phone app (e.g. Scaniverse) on a mannequin or laid flat, and export a mesh: GLB, OBJ, PLY, STL or FBX.', 'スマホのスキャンアプリ（Scaniverse など）で、トルソーに着せるか平置きにして一周撮り、メッシュ（GLB・OBJ・PLY・STL・FBX）で書き出します。')}</li>
        <li>{tt('Choose the file here (for OBJ, select the .obj together with its .mtl and texture images). It is processed on this device — nothing is uploaded at this step.', 'ここでファイルを選びます（OBJ は .obj と .mtl・テクスチャ画像をまとめて選ぶ）。この端末の中で処理し、この段階ではどこにも送りません。')}</li>
        <li>{tt('Measure the real height of the piece and enter it, then press “Clean up”.', '実物の高さを測って入れ、「整える」を押します。')}</li>
      </ol>

      <label className="btn primary sc-pick">
        {files.length ? files.map((f) => f.name).join(' + ') : tt('Choose a scan file', 'スキャンファイルを選ぶ')}
        <input type="file" multiple accept={SCAN_ACCEPT} hidden onChange={(e) => { setFiles(Array.from(e.target.files || [])); setOut(null); setLog([]); setErr(''); e.target.value = ''; }} />
      </label>

      <div className="sc-opts">
        {num('heightCm', ['Real height (cm)', '実物の高さ（cm）'], 0.5, 0, 300, ['0 = keep the scan size', '0 ならスキャンの大きさのまま'])}
        <label className="sc-f">
          <span>{tt('Units in the file', 'ファイルの単位')}</span>
          <select value={o.units} onChange={(e) => set('units', e.target.value as CleanOpts['units'])}>
            <option value="auto">{tt('Auto', '自動')}</option><option value="m">m</option><option value="cm">cm</option><option value="mm">mm</option>
          </select>
        </label>
        {num('tris', ['Triangles (target)', '三角形の数（目安）'], 10000, 5000, 1000000, ['100k–200k for the site', 'サイト用は 10万〜20万'])}
        {num('smooth', ['Smooth the surface', '表面をならす'], 1, 0, 10, ['0 = off', '0 でしない'])}
        {num('keep', ['Remove bits smaller than', 'これより小さい破片を消す'], 0.01, 0, 0.5, ['share of the main part', '本体に対する割合'])}
        <label className="sc-f sc-chk"><input type="checkbox" checked={o.floor} onChange={(e) => set('floor', e.target.checked)} /> {tt('Remove the floor / table and straighten', '床・台を消して真っすぐに')}</label>
      </div>

      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn primary" disabled={!files.length || busy} onClick={run}>{busy ? tt('Working…', '処理中…') : tt('Clean up', '整える')}</button>
      </div>

      {err && <p className="note" style={{ color: '#b3261e' }}>{err}</p>}
      {log.length > 0 && (
        <ul className="sc-log">{log.map((m, i) => <li key={i}>{tt(...m)}</li>)}</ul>
      )}

      {out && (
        <>
          <ModelViewerLazy key={out.url} src={out.url} compact />
          <p className="m3d-meta">{out.file.name} · {out.mb.toFixed(1)} MB · {tt('Triangles', '三角形')} {out.tris.toLocaleString()} · {tt('W × H × D', '幅 × 高さ × 奥行')} {out.size.join(' × ')} cm</p>
          {out.mb > 50 && <p className="note" style={{ color: '#b3261e' }}>{tt('Over 50 MB — lower the triangles and clean up again.', '50MB を超えています。三角形の数を下げてもう一度「整える」を押してください。')}</p>}
          <div className="sc-turn">
            <span>{tt('Lying down or facing away? Turn it:', '寝ている・後ろを向いているときは回す：')}</span>
            {(['x', 'z', 'y'] as const).map((ax) => (
              <span key={ax} className="sc-turn-g">
                <button type="button" className="chip" disabled={busy} onClick={() => turn(ax, 90)}>{ax.toUpperCase()} +90°</button>
                <button type="button" className="chip" disabled={busy} onClick={() => turn(ax, -90)}>{ax.toUpperCase()} −90°</button>
              </span>
            ))}
          </div>
          <div className="row" style={{ justifyContent: 'flex-start' }}>
            {onGlb && <button type="button" className="btn primary" disabled={busy || out.mb > 50} onClick={() => onGlb(out.file)}>{tt('Use for this piece', 'この作品に使う')}</button>}
            <button type="button" className="btn" onClick={save}>{tt('Download .glb', '.glb を保存')}</button>
          </div>
        </>
      )}
    </div>
  );
}
