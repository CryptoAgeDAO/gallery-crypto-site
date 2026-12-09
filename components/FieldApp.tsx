'use client';
// 買付の現場での仮登録。iPhone で「撮る → ディーラーを選ぶ → 保存」の3タップ。
// 電波がなくても端末（IndexedDB）に保存し、つながったら自動で送る。?demo=1 は保存も送信もしない体験用。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { configured, supabase } from '@/lib/supabase';
import type { Precise } from '@/lib/precise';

type Shot = { photo: Blob; precise?: Precise | null; busy?: boolean };
type Draft = {
  id: string; no: string; photos: Blob[]; precise?: (Precise | null)[]; dealer: string; place: string; note: string;
  lat: number | null; lng: number | null; captured_at: string; synced: boolean;
};

// ── 端末の中の保存（IndexedDB） ──
const DB = 'gc-field', ST = 'drafts';
function idb(): Promise<IDBDatabase> {
  return new Promise((ok, ng) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await idb();
  return new Promise((ok, ng) => { const q = fn(d.transaction(ST, mode).objectStore(ST)); q.onsuccess = () => ok(q.result); q.onerror = () => ng(q.error); });
}
const allDrafts = () => tx<Draft[]>('readonly', (s) => s.getAll() as IDBRequest<Draft[]>);
const putDraft = (d: Draft) => tx('readwrite', (s) => s.put(d));
const delDraft = (id: string) => tx('readwrite', (s) => s.delete(id));

// 写真は長辺1600pxのJPEGに縮めて保存（通信量と端末の容量を抑える）
async function shrink(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob((b) => ok(b || f), 'image/jpeg', 0.85));
  } catch { return f; }
}
const ymd = (d = new Date()) => `${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const LAST = 'gc-field-last';
const recall = (): { dealers: string[]; places: string[] } => { try { return JSON.parse(localStorage.getItem(LAST) || '') || { dealers: [], places: [] }; } catch { return { dealers: [], places: [] }; } };
const remember = (dealer: string, place: string) => {
  const r = recall();
  const up = (a: string[], v: string) => (v ? [v, ...a.filter((x) => x !== v)].slice(0, 8) : a);
  try { localStorage.setItem(LAST, JSON.stringify({ dealers: up(r.dealers, dealer), places: up(r.places, place) })); } catch {}
};
const where = (): Promise<{ lat: number; lng: number } | null> => new Promise((ok) => {
  if (!('geolocation' in navigator)) return ok(null);
  const t = setTimeout(() => ok(null), 3000);
  navigator.geolocation.getCurrentPosition((p) => { clearTimeout(t); ok({ lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4) }); }, () => { clearTimeout(t); ok(null); }, { maximumAge: 600000, timeout: 3000 });
});

export default function FieldApp({ demo }: { demo: boolean }) {
  const [list, setList] = useState<Draft[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [exact, setExact] = useState(false);
  const [measure, setMeasure] = useState<Precise | null>(null);
  const [dealer, setDealer] = useState('');
  const [place, setPlace] = useState('');
  const [note, setNote] = useState('');
  const [mem, setMem] = useState<{ dealers: string[]; places: string[] }>({ dealers: [], places: [] });
  const [toast, setToast] = useState('');
  const [online, setOnline] = useState(true);
  const [signedIn, setSignedIn] = useState<boolean | null>(demo ? true : null);
  const [syncing, setSyncing] = useState(false);
  const cam = useRef<HTMLInputElement>(null);
  const syncRef = useRef(false);

  const refresh = useCallback(async () => {
    if (demo) return;
    try { setList((await allDrafts()).sort((a, b) => b.captured_at.localeCompare(a.captured_at))); } catch {}
  }, [demo]);

  useEffect(() => {
    const r = recall(); setMem(r); setDealer(r.dealers[0] || ''); setPlace(r.places[0] || '');
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    refresh();
    if (!demo) {
      const db = supabase();
      if (db) db.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session))); else setSignedIn(false);
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then(async () => {
        const reg = await navigator.serviceWorker.ready;
        const urls = performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin + '/_next/static/'));
        reg.active?.postMessage({ cache: [...urls, location.origin + '/field'] });
      }).catch(() => {});
    }
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [demo, refresh]);

  // 送信：写真を非公開の保管場所へ、そのあと記録を1行。失敗したら次の機会にもう一度
  const sync = useCallback(async () => {
    if (demo || syncRef.current || !navigator.onLine) return;
    const db = supabase(); if (!db) return;
    const { data: s } = await db.auth.getSession(); if (!s.session) return;
    syncRef.current = true; setSyncing(true);
    try {
      for (const d of (await allDrafts()).filter((x) => !x.synced)) {
        const paths: string[] = [];
        for (let i = 0; i < d.photos.length; i++) {
          const path = `${d.id}/${i + 1}.jpg`;
          const up = await db.storage.from('field').upload(path, d.photos[i], { contentType: 'image/jpeg', upsert: true });
          if (up.error) throw up.error;
          paths.push(path);
        }
        const precise: { path: string; px_per_mm: number; rms_mm: number; origin_mm: [number, number]; photo: number }[] = [];
        for (let i = 0; i < (d.precise || []).length; i++) {
          const p = d.precise![i]; if (!p) continue;
          const path = `${d.id}/${i + 1}-exact.jpg`;
          const up = await db.storage.from('field').upload(path, p.blob, { contentType: 'image/jpeg', upsert: true });
          if (up.error) throw up.error;
          precise.push({ path, px_per_mm: +p.pxPerMm.toFixed(5), rms_mm: +p.rmsMm.toFixed(3), origin_mm: p.originMm, photo: i + 1 });
        }
        const row = { id: d.id, no: d.no, photos: paths, precise, dealer: d.dealer, place: d.place, note: d.note, lat: d.lat, lng: d.lng, captured_at: d.captured_at };
        let r = await db.from('field_drafts').upsert(row);
        if (r.error && /field_drafts|schema cache/.test(r.error.message)) {
          // 表がまだない：自動セットアップしてからもう一度
          await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${s.session.access_token}` } });
          await new Promise((w) => setTimeout(w, 1500));
          r = await db.from('field_drafts').upsert(row);
        }
        if (r.error) throw r.error;
        await putDraft({ ...d, synced: true });
      }
    } catch { /* 次の機会に */ } finally {
      syncRef.current = false; setSyncing(false); refresh();
    }
  }, [demo, refresh]);
  useEffect(() => { if (online && signedIn) sync(); }, [online, signedIn, sync]);

  const todayNo = useMemo(() => {
    const p = ymd();
    const n = list.filter((d) => d.no.startsWith(p) && d.captured_at.slice(0, 4) === String(new Date().getFullYear())).reduce((m, d) => Math.max(m, Number(d.no.split('-')[1]) || 0), 0);
    return `${p}-${String(n + 1).padStart(3, '0')}`;
  }, [list]);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    const raw = Array.from(files).slice(0, 4);
    const add = await Promise.all(raw.map(shrink));
    const base = shots.length;
    setShots((s) => [...s, ...add.map((photo) => ({ photo, busy: exact }))].slice(0, 4));
    if (!exact) return;
    // 精密：基準カードを探して、真上・実寸・色合わせの画像を作る（元の解像度で）
    const { makePrecise } = await import('@/lib/precise');
    for (let i = 0; i < raw.length && base + i < 4; i++) {
      const p = await makePrecise(raw[i]).catch(() => null);
      setShots((s) => s.map((x, j) => (j === base + i ? { ...x, precise: p, busy: false } : x)));
    }
  };

  const save = async () => {
    if (!shots.length) { setToast('先に写真を撮ってください'); return; }
    if (shots.some((x) => x.busy)) { setToast('補正の途中です。少し待ってください'); return; }
    const pos = await where();
    const d: Draft = { id: crypto.randomUUID(), no: todayNo, photos: shots.map((x) => x.photo), precise: shots.map((x) => x.precise || null), dealer: dealer.trim(), place: place.trim(), note: note.trim(), lat: pos?.lat ?? null, lng: pos?.lng ?? null, captured_at: new Date().toISOString(), synced: false };
    if (demo) setList((l) => [d, ...l]); else { await putDraft(d); await refresh(); }
    remember(d.dealer, d.place); setMem(recall());
    setShots([]); setNote('');
    setToast(`${d.no} を保存しました`);
    setTimeout(() => setToast(''), 2200);
    if (!demo) sync();
  };

  const remove = async (d: Draft) => {
    if (d.synced) return;
    if (demo) setList((l) => l.filter((x) => x.id !== d.id)); else { await delDraft(d.id); refresh(); }
  };

  const waiting = list.filter((d) => !d.synced).length;
  const today = list.filter((d) => new Date(d.captured_at).toDateString() === new Date().toDateString()).length;

  if (signedIn === false) {
    return (
      <main className="fd">
        <header className="fd-top"><b>仮登録</b><span>GALLERY CRYPTO</span></header>
        <section className="fd-card">
          <p>この画面は管理者専用です。管理画面でログインしてから、もう一度開いてください。ログインは端末に残るので、現場では不要です。</p>
          <a className="fd-main" href="/admin">管理画面でログイン</a>
          <a className="fd-sub" href="/field?demo=1">デモで操作を試す</a>
        </section>
      </main>
    );
  }

  return (
    <main className="fd">
      <header className="fd-top">
        <b>仮登録</b>
        <span className={`fd-net ${online ? 'on' : ''}`}>{demo ? 'デモ（保存されません）' : !configured ? '未設定' : online ? (syncing ? '送信中…' : waiting ? `送信待ち ${waiting}` : 'すべて送信済み') : `圏外 · 端末に保存 ${waiting}`}</span>
      </header>

      <section className="fd-card">
        <div className="fd-no"><small>この1点の番号</small><strong>{todayNo}</strong></div>
        <input ref={cam} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
        <div className="fd-mode">
          <button className={!exact ? 'on' : ''} onClick={() => setExact(false)}>ふつう</button>
          <button className={exact ? 'on' : ''} onClick={() => setExact(true)}>精密（基準カード）</button>
        </div>
        {exact && <p className="fd-fine">服を平らに置き、<a href="/field/card" target="_blank" rel="noopener noreferrer">基準カード</a>を服の横（同じ面）に置いて、4つのQRが写るように撮ります。傾きを直し、実寸と色を合わせます。</p>}
        {shots.length ? (
          <div className="fd-shots">
            {shots.map((x, i) => (
              <button key={i} className="fd-shot" onClick={() => x.precise && setMeasure(x.precise)} aria-label={x.precise ? '寸法を測る' : '写真'}>
                <img src={URL.createObjectURL(x.precise?.blob || x.photo)} alt="" />
                {exact && <i className={x.precise ? 'ok' : ''}>{x.busy ? '補正中…' : x.precise ? `実寸 ±${Math.max(0.1, x.precise.rmsMm).toFixed(1)}mm` : 'カードなし'}</i>}
              </button>
            ))}
            {shots.length < 4 && <button className="fd-add" onClick={() => cam.current?.click()} aria-label="もう1枚">＋</button>}
          </div>
        ) : (
          <button className="fd-cam" onClick={() => cam.current?.click()}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4z" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
            <span>① 撮る</span><small>全体 · タグ · 特徴のある部分（最大4枚）</small>
          </button>
        )}

        <label className="fd-l">② ディーラー</label>
        <div className="fd-chips">{mem.dealers.map((x) => <button key={x} className={x === dealer ? 'on' : ''} onClick={() => setDealer(x)}>{x}</button>)}</div>
        <input className="fd-in" value={dealer} onChange={(e) => setDealer(e.target.value)} placeholder="店名・Instagram" />

        <details className="fd-more">
          <summary>場所・メモ（なくてもOK）</summary>
          <div className="fd-chips">{mem.places.map((x) => <button key={x} className={x === place ? 'on' : ''} onClick={() => setPlace(x)}>{x}</button>)}</div>
          <input className="fd-in" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="例：Rose Bowl Flea Market" />
          <textarea className="fd-in" value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="メモ。キーボードのマイクで話すと入力できます" />
        </details>

        <button className="fd-main" onClick={save}>③ 保存して次へ</button>
        <p className="fd-fine">日時と位置は自動で入ります。買付価格は記録しません。</p>
      </section>

      {toast && <p className="fd-toast" role="status">{toast}</p>}
      {measure && <Measure p={measure} onClose={() => setMeasure(null)} />}

      <section className="fd-list">
        <h2>今日 {today} 点</h2>
        {list.map((d) => (
          <div key={d.id} className="fd-row">
            {d.photos[0] && <img src={URL.createObjectURL(d.precise?.[0]?.blob || d.photos[0])} alt="" />}
            <div><b>{d.no}</b><span>{d.dealer || 'ディーラー未入力'}{d.place ? ` · ${d.place}` : ''}</span><em>{demo ? 'デモ' : d.synced ? '送信済み' : '端末に保存'}</em></div>
            {!d.synced && <button onClick={() => remove(d)} aria-label="消す">消す</button>}
          </div>
        ))}
        {!list.length && <p className="fd-fine">まだありません。① の「撮る」から始めます。</p>}
      </section>
      <p className="fd-fine" style={{ textAlign: 'center', padding: '8px 0 28px' }}>東京で本体のタグを縫い込むときに、この番号の記録とつなぎます。</p>
    </main>
  );
}

// 寸法を測る：補正した画像の上で2点をタップすると、その間の長さ（cm）を出す
function Measure({ p, onClose }: { p: Precise; onClose: () => void }) {
  const [pts, setPts] = useState<[number, number][]>([]);
  const url = useMemo(() => URL.createObjectURL(p.blob), [p]);
  const tap = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * p.width, y = ((e.clientY - r.top) / r.height) * p.height;
    setPts((a) => (a.length >= 2 ? [[x, y]] : [...a, [x, y]]));
  };
  const cm = pts.length === 2 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) / p.pxPerMm / 10 : null;
  return (
    <div className="fd-measure" role="dialog" aria-label="寸法を測る">
      <div className="fd-mtop"><b>{cm !== null ? `${cm.toFixed(1)} cm` : pts.length ? 'もう1点をタップ' : '測りたい2点をタップ'}</b><button onClick={onClose}>閉じる</button></div>
      <div className="fd-mimg" onClick={tap}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="補正した画像" />
        <svg viewBox={`0 0 ${p.width} ${p.height}`} preserveAspectRatio="none">
          {pts.length === 2 && <line x1={pts[0][0]} y1={pts[0][1]} x2={pts[1][0]} y2={pts[1][1]} stroke="#e8483b" strokeWidth={p.width / 300} />}
          {pts.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={p.width / 120} fill="#e8483b" />)}
        </svg>
      </div>
      <p className="fd-fine">基準カードとの誤差 約 {Math.max(0.1, p.rmsMm).toFixed(1)} mm。服がカードと同じ面に平らに置かれているほど正確です。</p>
    </div>
  );
}
