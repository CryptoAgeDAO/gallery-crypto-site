'use client';
// SNS 用の書き出し：4 方向を 1 枚にした画像と、一周回る動画（正方形）。今の照明・寸法線のまま撮る
import { useState, type MutableRefObject } from 'react';
import type { ViewerApi } from './ModelViewer';
import { tt } from './Lang';

const save = (b: Blob, name: string) => { const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 20000); };

export default function SnsExport({ api, name }: { api: MutableRefObject<ViewerApi | null>; name: string }) {
  const [busy, setBusy] = useState('');
  const [sec, setSec] = useState(8);
  const run = async (k: 'stills' | 'video') => {
    const a = api.current; if (!a || busy) return;
    try {
      if (k === 'stills') { setBusy(tt('Taking pictures…', '撮影中…')); save(await a.stills(1080), `${name}_4views.jpg`); }
      else {
        setBusy(tt('Recording… 0%', '録画中… 0%'));
        const b = await a.turntable(sec, 1080, (p) => setBusy(tt(`Recording… ${Math.round(p * 100)}%`, `録画中… ${Math.round(p * 100)}%`)));
        save(b, `${name}_360.${b.type.includes('mp4') ? 'mp4' : 'webm'}`);
      }
    } catch (e) { alert((e as Error).message); }
    setBusy('');
  };
  return (
    <div className="sns">
      <p className="m3d-meta">{tt('For Instagram / X: square 1080 px, with the lighting and measure lines you choose on the viewer above.', 'Instagram・X 用：正方形 1080px。上のビューアで選んだ照明・寸法線のまま撮ります。')}</p>
      <div className="row" style={{ justifyContent: 'flex-start', alignItems: 'center' }}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => run('stills')}>{tt('4-view image (.jpg)', '4方向の画像（.jpg）')}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => run('video')}>{tt('360° video', '360°動画')}</button>
        <label className="sc-f" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>{tt('Seconds', '秒数')}</span>
          <select value={sec} onChange={(e) => setSec(+e.target.value)}>{[6, 8, 12, 15].map((v) => <option key={v} value={v}>{v}</option>)}</select>
        </label>
        {busy && <span className="status">{busy}</span>}
      </div>
      <p className="note">{tt('iPhone/Safari saves .mp4; Chrome saves .mp4 or .webm (Instagram accepts .mp4).', 'iPhone・Safari は .mp4、Chrome は .mp4 か .webm で保存されます（Instagram は .mp4）。')}</p>
    </div>
  );
}
