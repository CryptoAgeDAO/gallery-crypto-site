'use client';
// ショールームの配置を管理画面から変える：売り場のオン・オフ・順番・名前・点数と、置く3Dオブジェクト（.glb）。
// 保存すると、次にショールームを開いたときから反映される（コードの変更は要らない）。
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { tt } from '@/components/Lang';
import { ROOM_KEYS, STYLES, normalize, type PropCfg, type ShowroomCfg, type Style } from '@/lib/showroom';

async function ensureTable() {
  const db = supabase()!;
  const { data: s } = await db.auth.getSession();
  if (!s.session) return;
  await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${s.session.access_token}` } });
  await new Promise((w) => setTimeout(w, 1500));
}

export default function ShowroomAdmin() {
  const db = supabase()!;
  const [cfg, setCfg] = useState<ShowroomCfg>(normalize(null));
  const [st, setSt] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    (async () => {
      let r = await db.from('showroom').select('config').eq('id', 1).maybeSingle();
      if (r.error && /showroom|schema cache/.test(r.error.message)) { await ensureTable(); r = await db.from('showroom').select('config').eq('id', 1).maybeSingle(); }
      if (r.error) setSt(r.error.message); else setCfg(normalize((r.data?.config as Partial<ShowroomCfg>) || null));
    })();
  }, [db]);
  const name = (k: string) => { const d = ROOM_KEYS.find((x) => x.key === k); return d ? tt(d.en, d.ja) : k; };
  const setRoom = (i: number, v: Partial<ShowroomCfg['rooms'][number]>) => setCfg((c) => ({ ...c, rooms: c.rooms.map((r, j) => (j === i ? { ...r, ...v } : r)) }));
  const move = (i: number, d: number) => setCfg((c) => { const a = [...c.rooms]; const j = i + d; if (j < 0 || j >= a.length) return c; [a[i], a[j]] = [a[j], a[i]]; return { ...c, rooms: a }; });
  const setProp = (id: string, v: Partial<PropCfg>) => setCfg((c) => ({ ...c, props: c.props.map((p) => (p.id === id ? { ...p, ...v } : p)) }));
  const addFiles = async (fs: File[]) => {
    const main = fs.find((f) => /\.(glb|gltf|obj|fbx)$/i.test(f.name));
    if (!main) return setSt(tt('Choose a 3D file (.glb, .gltf, .obj or .fbx).', '3Dのファイル（.glb・.gltf・.obj・.fbx）を選んでください。'));
    if (/\.glb$/i.test(main.name) && fs.length === 1) return addProp(main);
    setBusy(true); setSt(tt('Converting to .glb…', '.glb に変換しています…'));
    try { const { cloToGlb } = await import('@/lib/cloImport'); const r = await cloToGlb(fs); setBusy(false); await addProp(r.file); }
    catch (e) { setBusy(false); setSt(tt('Could not read the file: ', 'ファイルを読めませんでした：') + (e as Error).message); }
  };
  const addProp = async (f: File) => {
    // CLO 3D などの書き出し（OBJ・FBX・glTF）は、ここで .glb にまとめてから置く
    if (!/\.glb$/i.test(f.name)) return setSt(tt('Choose a .glb file.', '.glb のファイルを選んでください。'));
    if (f.size > 50 * 1024 * 1024) return setSt(tt('The file is over 50 MB.', 'ファイルが50MBを超えています。'));
    setBusy(true); setSt(tt('Uploading…', 'アップロード中…'));
    const id = crypto.randomUUID(), path = `showroom/${id}.glb`;
    const { error } = await db.storage.from('models').upload(path, f, { contentType: 'model/gltf-binary', cacheControl: '31536000' });
    setBusy(false);
    if (error) return setSt(error.message);
    setCfg((c) => ({ ...c, props: [...c.props, { id, path, name: f.name.replace(/\.glb$/i, ''), room: c.rooms.find((r) => r.on)?.key || 'forms', dx: 0, dz: 0, ry: 0, h: 1, on: true }] }));
    setSt(tt('Uploaded. Set the area and position, then save.', 'アップロードしました。売り場と位置を決めて「保存」を押してください。'));
  };
  const delProp = async (p: PropCfg) => {
    setCfg((c) => ({ ...c, props: c.props.filter((x) => x.id !== p.id) }));
    await db.storage.from('models').remove([p.path]);
    setSt(tt('Removed. Press Save to apply.', '外しました。「保存」で反映されます。'));
  };
  const save = async () => {
    setBusy(true);
    let r = await db.from('showroom').upsert({ id: 1, config: cfg, updated_at: new Date().toISOString() });
    if (r.error && /showroom|schema cache/.test(r.error.message)) { await ensureTable(); r = await db.from('showroom').upsert({ id: 1, config: cfg, updated_at: new Date().toISOString() }); }
    setBusy(false);
    setSt(r.error ? r.error.message : tt('Saved. The showroom uses this layout from the next visit.', '保存しました。次にショールームを開いたときから、この配置になります。'));
  };
  const num = (v: string) => (v === '' || isNaN(+v) ? 0 : +v);

  return (
    <div className="sec sra">
      <h4>{tt('Showroom layout', 'ショールームの配置')}</h4>
      <p>{tt('Turn areas on or off, change their order, names and how many pieces they show, and place your own 3D objects (.glb). Nothing here needs a code change.', '売り場のオン・オフ、順番、名前、並べる点数を変えられます。自分の3Dオブジェクト（.glb）も置けます。コードの変更は要りません。')}</p>

      <table className="sra-t">
        <thead><tr><th>{tt('Order', '順番')}</th><th>{tt('Show', '表示')}</th><th>{tt('Area', '売り場')}</th><th>{tt('Name (EN / JA)', '名前（英語／日本語）')}</th><th>{tt('Display style', 'しつらえ')}</th><th>{tt('Max pieces', '最大点数')}</th></tr></thead>
        <tbody>
          {cfg.rooms.map((r, i) => (
            <tr key={r.key} className={r.on ? '' : 'off'}>
              <td><button className="btn" onClick={() => move(i, -1)} disabled={i === 0} aria-label={tt('Up', '上へ')}>↑</button> <button className="btn" onClick={() => move(i, 1)} disabled={i === cfg.rooms.length - 1} aria-label={tt('Down', '下へ')}>↓</button></td>
              <td><input type="checkbox" checked={r.on} onChange={(e) => setRoom(i, { on: e.target.checked })} aria-label={tt('Show', '表示')} /></td>
              <td><code>{r.key}</code><br /><small>{name(r.key)}</small></td>
              <td><input placeholder={ROOM_KEYS.find((x) => x.key === r.key)?.en} value={r.en || ''} onChange={(e) => setRoom(i, { en: e.target.value })} /><input placeholder={ROOM_KEYS.find((x) => x.key === r.key)?.ja} value={r.ja || ''} onChange={(e) => setRoom(i, { ja: e.target.value })} /></td>
              <td><select value={r.style || 'gallery'} onChange={(e) => setRoom(i, { style: e.target.value as Style })}>{STYLES.map((x) => <option key={x.key} value={x.key}>{tt(x.en, x.ja)}</option>)}</select></td>
              <td><input type="number" min={0} max={40} placeholder="—" value={r.max ?? ''} onChange={(e) => setRoom(i, { max: e.target.value === '' ? undefined : Math.max(0, Math.min(40, num(e.target.value))) })} style={{ width: 70 }} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4 style={{ marginTop: 28 }}>{tt('3D objects', '3Dオブジェクト')}</h4>
      <p>{tt('Each object stands on the floor at the centre of an area, moved by X / Z (metres; +Z is toward the visitor), turned by degrees and scaled to a height.', '売り場の陳列の中心を基準に床に立てます。X・Z（メートル。Zのプラスは手前）でずらし、角度で回し、高さ（メートル）で大きさを決めます。')}</p>
      <label className="btn primary">{tt('Add a 3D object (GLB · CLO 3D OBJ / FBX / glTF)', '3Dオブジェクトを追加（GLB・CLO 3D の OBJ／FBX／glTF）')}<input type="file" multiple accept=".glb,.gltf,.bin,.obj,.mtl,.fbx,.png,.jpg,.jpeg,.webp" hidden disabled={busy} onChange={(e) => { const fs = Array.from(e.target.files || []); if (fs.length) addFiles(fs); e.target.value = ''; }} /></label>
      {cfg.props.length > 0 && (
        <table className="sra-t">
          <thead><tr><th>{tt('Show', '表示')}</th><th>{tt('Name', '名前')}</th><th>{tt('Area', '売り場')}</th><th>X (m)</th><th>Z (m)</th><th>{tt('Turn (°)', '回転（度）')}</th><th>{tt('Height (m)', '高さ（m）')}</th><th /></tr></thead>
          <tbody>
            {cfg.props.map((p) => (
              <tr key={p.id} className={p.on ? '' : 'off'}>
                <td><input type="checkbox" checked={p.on} onChange={(e) => setProp(p.id, { on: e.target.checked })} /></td>
                <td><input value={p.name} onChange={(e) => setProp(p.id, { name: e.target.value })} /></td>
                <td><select value={p.room} onChange={(e) => setProp(p.id, { room: e.target.value })}>{cfg.rooms.map((r) => <option key={r.key} value={r.key}>{name(r.key)}{r.on ? '' : tt(' (hidden)', '（非表示）')}</option>)}</select></td>
                <td><input type="number" step={0.1} value={p.dx} onChange={(e) => setProp(p.id, { dx: num(e.target.value) })} style={{ width: 70 }} /></td>
                <td><input type="number" step={0.1} value={p.dz} onChange={(e) => setProp(p.id, { dz: num(e.target.value) })} style={{ width: 70 }} /></td>
                <td><input type="number" step={15} value={p.ry} onChange={(e) => setProp(p.id, { ry: num(e.target.value) })} style={{ width: 70 }} /></td>
                <td><input type="number" step={0.05} min={0.05} value={p.h} onChange={(e) => setProp(p.id, { h: Math.max(0.05, num(e.target.value)) })} style={{ width: 70 }} /></td>
                <td><button className="btn" onClick={() => delProp(p)}>{tt('Remove', '外す')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="row" style={{ marginTop: 20, gap: 10, display: 'flex', flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={save} disabled={busy}>{tt('Save', '保存')}</button>
        <a className="btn" href="/shop/room" target="_blank" rel="noopener">{tt('Open the showroom ↗', 'ショールームを開く ↗')}</a>
        <button className="btn" onClick={() => setCfg(normalize(null))}>{tt('Back to the default (not saved yet)', '初期の配置に戻す（保存はまだ）')}</button>
      </div>
      {st && <p className="status">{st}</p>}
    </div>
  );
}
