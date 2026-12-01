'use client';
// 3Dスキャン（シンプルな流れ）
// ① iPhone でスキャンして送る（実寸も一緒に） → ② クラウドの一覧から、この端末で整える／PC の Blender で仕上げる
// → ③ 仕上がりを確かめて作品に載せる。どの端末からでも同じ一覧が見られる。
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { supabase } from '@/lib/supabase';
import { SCAN_ACCEPT } from '@/lib/scanClean';
import { SCANS_SQL } from '@/lib/scansSql';
import { attachToItem, deleteScan, downloadRaw, listScans, makeLinkCode, MEASURE_KEYS, resultUrl, saveResult, sendScan, updateScan, type Measures, type ScanRow } from '@/lib/scanCloud';
import { tt } from './Lang';
import ModelViewerLazy from './ModelViewerLazy';
const ScanClean = dynamic(() => import('./ScanClean'), { ssr: false });

type Item = { id: string; serial: number; band: string; title: string };
const ACCEPT = SCAN_ACCEPT + ',.usdz,.usd,.usdc';
const STATUS: Record<ScanRow['status'], [string, string]> = {
  uploaded: ['Waiting to finish', '仕上げ待ち'], finished: ['Finished — check and publish', '仕上げ済み（確認して載せる）'], attached: ['On the piece', '作品に載せた'],
};

export default function ScanHub() {
  const db = supabase()!;
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [missing, setMissing] = useState(false);
  const [st, setSt] = useState('');
  // 送る
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [item, setItem] = useState('');
  const [m, setM] = useState<Measures>({});
  const [busy, setBusy] = useState(false);
  // 開いているスキャン
  const [open, setOpen] = useState<{ id: string; mode: 'web' | 'pc' | 'view'; files?: File[]; code?: string; url?: string } | null>(null);

  const load = useCallback(async () => {
    try { setRows(await listScans()); setMissing(false); }
    catch (e) { const msg = (e as Error).message; if (/scans|relation|schema cache/i.test(msg)) setMissing(true); else setSt(tt('Could not load: ', '読み込めませんでした：') + msg); }
    const { data } = await db.from('items').select('id, serial, band, title').order('serial', { ascending: false }).limit(500);
    setItems((data || []) as Item[]);
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const setup = async () => {
    setSt(tt('Setting up…', '準備中…'));
    const { data } = await db.auth.getSession();
    const r = await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${data.session?.access_token || ''}` } });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setSt(tt('Ready', '準備できました')); setTimeout(load, 800); }
    else setSt(tt('Automatic setup failed: ', '自動セットアップに失敗しました：') + (j.error || r.status) + tt(' — copy the setup code and run it in Supabase.', ' — セットアップのコードを Supabase の SQL エディタで実行してください。'));
  };

  const send = async () => {
    if (!files.length) return;
    setBusy(true); setSt(tt('Sending…', '送信中…'));
    try {
      await sendScan(files, name, m, item || null, (i, n) => setSt(tt(`Sending ${i + 1}/${n}…`, `送信中 ${i + 1}/${n}…`)));
      setFiles([]); setName(''); setM({}); setSt(tt('Sent — it is now in the list below on every device', '送りました。どの端末の一覧にも出ます'));
      await load();
    } catch (e) {
      const k = (e as Error).message;
      setSt(k.startsWith('TOO_BIG:') ? tt('A file is over 50 MB: ', '50MBを超えるファイルがあります：') + k.slice(8) + tt(' — export with smaller textures.', '。テクスチャを小さくして書き出してください。') : tt('Could not send: ', '送れませんでした：') + k);
    } finally { setBusy(false); }
  };

  const act = async (r: ScanRow, mode: 'web' | 'pc' | 'view') => {
    if (open?.id === r.id && open.mode === mode) { setOpen(null); return; }
    setSt('');
    try {
      if (mode === 'web') { setSt(tt('Loading the scan…', 'スキャンを取り込み中…')); setOpen({ id: r.id, mode, files: await downloadRaw(r) }); setSt(''); }
      if (mode === 'pc') { const { code } = await makeLinkCode(r); setOpen({ id: r.id, mode, code }); }
      if (mode === 'view') setOpen({ id: r.id, mode, url: await resultUrl(r) });
    } catch (e) { setSt(tt('Error: ', 'エラー：') + (e as Error).message); }
  };

  const attach = async (r: ScanRow, itemId: string) => {
    if (!itemId) { setSt(tt('Choose the piece first', '先に作品を選んでください')); return; }
    setBusy(true); setSt(tt('Publishing…', '公開中…'));
    try { await attachToItem(r, itemId); setSt(tt('Published on the piece page', '作品ページに載せました')); setOpen(null); await load(); }
    catch (e) { setSt(tt('Error: ', 'エラー：') + (e as Error).message); }
    finally { setBusy(false); }
  };

  const itemName = (id: string | null) => { const i = items.find((x) => x.id === id); return i ? `#${i.serial} ${i.band || i.title}` : ''; };
  const mText = (x: Measures) => MEASURE_KEYS.filter(({ k }) => x[k]).map(({ k, en, ja }) => `${tt(en, ja)} ${x[k]}cm`).join('・');

  if (missing) return (
    <div className="gsh">
      <p>{tt('One-time setup is needed for the scan cloud.', '最初の1回だけ、スキャンのクラウドの準備が必要です。')}</p>
      <div className="row" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn primary" onClick={setup}>{tt('Prepare the scan cloud (once)', 'クラウドの準備（1回だけ）')}</button>
        <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(SCANS_SQL); setSt(tt('Setup code copied', 'セットアップのコードをコピーしました')); } catch { setSt(tt('Could not copy', 'コピーできませんでした')); } }}>{tt('Copy setup code', 'セットアップのコードをコピー')}</button>
      </div>
      {st && <p className="note">{st}</p>}
    </div>
  );

  return (
    <div className="gsh">
      <ol className="sc-how">
        <li>{tt('On the iPhone: scan the piece with a scanning app (e.g. Scaniverse, Polycam or Reality Composer) and export a mesh (GLB / USDZ / OBJ).', 'iPhone：スキャンアプリ（Scaniverse・Polycam・Reality Composer など）で作品を一周撮り、メッシュ（GLB・USDZ・OBJ）で書き出します。')}</li>
        <li>{tt('Here: choose the file, enter the lengths you measured, and press Send. It goes to the cloud.', 'ここでファイルを選び、測った長さを入れて「送る」。クラウドに置かれます。')}</li>
        <li>{tt('Finish it on this device (quick) or in Blender on the PC (smooth, fine seams). Then check it and put it on the piece.', 'この端末で整える（手早く）か、PC の Blender で仕上げる（縫い目まで細かくなめらかに）。確かめて作品に載せます。')}</li>
      </ol>

      <div className="sec">
        <h4>{tt('① Send a scan', '① スキャンを送る')}</h4>
        <label className="btn primary sc-pick">
          {files.length ? files.map((f) => f.name).join(' + ') : tt('Choose the scan file(s)', 'スキャンファイルを選ぶ')}
          <input type="file" multiple accept={ACCEPT} hidden onChange={(e) => { const fs = Array.from(e.target.files || []); setFiles(fs); if (!name && fs[0]) setName(fs[0].name.replace(/\.[^.]+$/, '')); e.target.value = ''; }} />
        </label>
        <div className="sc-opts">
          <label className="sc-f"><span>{tt('Name', '名前')}</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="sc-f"><span>{tt('Piece (optional)', '作品（あとでも可）')}</span>
            <select value={item} onChange={(e) => setItem(e.target.value)}><option value="">—</option>{items.map((i) => <option key={i.id} value={i.id}>#{i.serial} {i.band || i.title}</option>)}</select>
          </label>
          {MEASURE_KEYS.map(({ k, en, ja, axis }) => (
            <label key={k} className="sc-f"><span>{tt(en, ja)}（cm）{axis && <small> · {axis}</small>}</span>
              <input type="number" inputMode="decimal" step={0.1} min={0} value={m[k] ?? ''} onChange={(e) => setM((p) => ({ ...p, [k]: e.target.value === '' ? undefined : Number(e.target.value) }))} />
            </label>
          ))}
        </div>
        <p className="note">{tt('Length, width and depth set the size in each direction. Chest, shoulder and sleeve are used for the 2-point fit and kept with the record.', '着丈・横幅・奥行は、その方向の大きさを合わせます。身幅・肩幅・袖丈は「2点の実寸で合わせる」で使い、記録にも残ります。')}</p>
        <div className="row" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn primary" disabled={!files.length || busy} onClick={send}>{busy ? tt('Sending…', '送信中…') : tt('Send to the cloud', '送る')}</button>
        </div>
      </div>

      {st && <p className="note">{st}</p>}

      <div className="sec">
        <h4>{tt('② Scans in the cloud', '② クラウドのスキャン')}</h4>
        <div className="row" style={{ justifyContent: 'flex-start' }}><button type="button" className="chip" onClick={load}>{tt('Refresh', '更新')}</button></div>
        {!rows.length && <p className="note">{tt('Nothing yet.', 'まだありません。')}</p>}
        {rows.map((r) => (
          <div key={r.id} className="gsh-row">
            <div className="gsh-head">
              <b>{r.name}</b> <span className={`gsh-st gsh-${r.status}`}>{tt(...STATUS[r.status])}</span>
              <small> · {new Date(r.created_at).toLocaleString()} · {r.files.length} {tt('file(s)', 'ファイル')}{r.result_by ? ` · ${r.result_by === 'blender' ? 'Blender' : tt('this device', 'この端末')}` : ''}</small>
              {Object.keys(r.measures || {}).length > 0 && <div className="note">{mText(r.measures)}</div>}
              {r.item_id && <div className="note">{tt('Piece: ', '作品：')}{itemName(r.item_id)}</div>}
            </div>
            <div className="row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
              <button type="button" className="chip" aria-pressed={open?.id === r.id && open.mode === 'web'} onClick={() => act(r, 'web')}>{tt('Finish on this device', 'この端末で整える')}</button>
              <button type="button" className="chip" aria-pressed={open?.id === r.id && open.mode === 'pc'} onClick={() => act(r, 'pc')}>{tt('Finish in Blender on the PC', 'PC の Blender で仕上げる')}</button>
              {r.result_path && <button type="button" className="chip" aria-pressed={open?.id === r.id && open.mode === 'view'} onClick={() => act(r, 'view')}>{tt('Check & publish', '確かめて載せる')}</button>}
              <button type="button" className="chip" onClick={async () => { if (!confirm(tt('Delete this scan and its files from the cloud?', 'このスキャンをクラウドから削除しますか？（元に戻せません）'))) return; try { await deleteScan(r); await load(); } catch (e) { setSt((e as Error).message); } }}>{tt('Delete', '削除')}</button>
            </div>

            {open?.id === r.id && open.mode === 'web' && open.files && (
              <ScanClean initialFiles={open.files} measures={r.measures} saveLabel={['Save the result to the cloud', '仕上がりをクラウドに保存']}
                onSave={async (f) => { await saveResult(r, f, 'web'); await load(); }} />
            )}

            {open?.id === r.id && open.mode === 'pc' && open.code && (
              <div className="gsh-pc">
                <ol className="sc-how">
                  <li>{tt('On the PC, open Blender with the GC Scan add-on (download it in “3D guides” or /kits/GC_Scan_tool.zip).', 'PC で、GC Scan アドオンを入れた Blender を開きます（「3D制作ガイド」か /kits/GC_Scan_tool.zip から入手）。')}</li>
                  <li>{tt('Copy the link code below, paste it into “Cloud link” in the GC Scan panel and press “Open from the cloud”.', '下のリンクコードをコピーし、GC Scan パネルの「クラウド連携」に貼って「クラウドから開く」を押します。')}</li>
                  <li>{tt('Press “Fine & smooth finish”, then “Send back to the cloud”. Refresh this list and it shows as Finished.', '「細かく・なめらかに仕上げる」→「クラウドに戻す」。この一覧を更新すると「仕上げ済み」になります。')}</li>
                </ol>
                <textarea readOnly value={open.code} rows={3} style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }} onFocus={(e) => e.currentTarget.select()} />
                <div className="row" style={{ justifyContent: 'flex-start' }}>
                  <button type="button" className="btn primary" onClick={async () => { try { await navigator.clipboard.writeText(open.code!); setSt(tt('Link code copied', 'リンクコードをコピーしました')); } catch { setSt(tt('Select the code and copy it', 'コードを選んでコピーしてください')); } }}>{tt('Copy link code', 'リンクコードをコピー')}</button>
                </div>
                <p className="note">{tt('The code contains temporary links only (no password). The upload link works for about 2 hours — press the button again for a new code.', 'コードには一時的なリンクだけが入っています（パスワードは入りません）。戻すためのリンクは約2時間有効です。切れたらボタンを押し直して新しいコードを使ってください。')}</p>
              </div>
            )}

            {open?.id === r.id && open.mode === 'view' && open.url && (
              <div className="gsh-view">
                <ModelViewerLazy key={open.url} src={open.url} compact />
                <div className="row" style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                  <select defaultValue={r.item_id || ''} onChange={(e) => updateScan(r.id, { item_id: e.target.value || null }).then(load)}>
                    <option value="">{tt('Choose the piece', '作品を選ぶ')}</option>
                    {items.map((i) => <option key={i.id} value={i.id}>#{i.serial} {i.band || i.title}</option>)}
                  </select>
                  <button type="button" className="btn primary" disabled={busy || !r.item_id} onClick={() => attach(r, r.item_id || '')}>{tt('Put on the piece (publish)', '作品に載せる（公開）')}</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
