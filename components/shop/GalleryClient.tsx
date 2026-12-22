'use client';
// ショールームの画面（3D の上に重ねる UI）：売り場のタブ・売り場の名前・その売り場の商品の帯・マウスを重ねた商品の名前と価格・詳細パネル。
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import { normalize, type ShowroomCfg } from '@/lib/showroom';
import { modelUrl } from '@/lib/supabase';
import { ArHeader } from '../ArChrome';
import dynamic from 'next/dynamic';
import { useLang } from '../Lang';
import BuyButton from '../BuyButton';
import type { ShopItem } from './types';
import { demoItems } from './demo';
import { cutout, kindOf } from './pieceArt';
import type { GalleryApi, GState } from './Gallery3D';
import type { DP, SRoom, Style } from './Showroom3D';
import { AddToCart } from '../cart/Cart';
import { lineOf } from '../cart/lineOf';
import { isPhone } from '@/lib/device';

const Showroom3D = dynamic(() => import('./Showroom3D'), { ssr: false });

// 3D が描けなかったとき（古い端末・メモリ不足など）に、画面全体をエラーにしないための受け皿
class Safe extends Component<{ children: React.ReactNode; fallback: React.ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError() { return { bad: true }; }
  render() { return this.state.bad ? this.props.fallback : this.props.children; }
}

// 売り場（陳列の仕方ごと）。商品の種類で振り分ける
type RoomDef = { key: string; dp: DP; max: number; exhibit?: boolean; en: string; ja: string; den: string; dja: string; pick: (i: ShopItem) => boolean; style?: Style };
const isLine = (i: ShopItem) => !!i.line;
const ROOMS: RoomDef[] = [
  { key: 'forms', dp: 'forms', max: 3, en: 'New in', ja: '新着', den: 'The newest pieces, turning slowly on white plinths.', dja: 'いちばん新しい作品を、白い台の上でゆっくり回して。', pick: (i) => isLine(i) && /hoodie|jacket|crew/i.test(i.title) },
  { key: 'scan', dp: 'scan', max: 4, exhibit: true, en: '3D scans', ja: '3Dスキャン', den: 'Pieces you scanned in the Studio, shown as 3D models (kept on this device).', dja: 'スタジオでスキャンした作品を、立体のまま（この端末に保存）。', pick: (i) => !!i.glbKey || String(i.id).startsWith('scan-') },
  { key: 'wall', dp: 'wall', max: 10, en: 'Tops', ja: 'トップス', den: 'Face-out on the wall, two rows, each with its number and price.', dja: '壁に二段で面出し。どれにも番号と価格。', pick: (i) => i.line === 'tops' && !/Tee —/.test(i.title) },
  { key: 'outer', dp: 'outer', max: 8, en: 'Outerwear', ja: 'アウター', den: 'Jackets and coats on one long rail, spaced so each can be read.', dja: 'ジャケットとコートを、一着ずつ見えるように長いレールに。', pick: (i) => i.line === 'outer' },
  { key: 'rack', dp: 'rack', max: 9, en: 'Pants', ja: 'パンツ', den: 'A free-standing chrome rack, pants on clip hangers.', dja: '自立のクロームのラックに、クリップのハンガーで。', pick: (i) => i.line === 'bottoms' },
  { key: 'table', dp: 'table', max: 8, en: 'Tees', ja: 'Tシャツ', den: 'Laid flat on a long white table, prints up, two rows — folded stacks at each end.', dja: '長い白い台に、柄が見えるように平置き。両端にたたんだ山。', pick: (i) => i.line === 'tops' && /Tee —/.test(i.title) },
  { key: 'back', dp: 'back', max: 8, en: 'Archive', ja: 'アーカイブ', den: 'One-of-one vintage and tour pieces on white panels, each with its record label.', dja: '一点もののヴィンテージとツアーを白い板に。記録のラベルつき。', pick: (i) => !isLine(i) && kindOf(i) === 'garment' },
  { key: 'case', dp: 'case', max: 10, en: 'Objects', ja: '小物', den: 'Small things in glass boxes on plinths of different heights.', dja: '高さの違う台の上の、ガラスの小箱に一点ずつ。', pick: (i) => i.line === 'acc' },
  { key: 'caps', dp: 'caps', max: 12, en: 'Headwear', ja: '帽子', den: 'Caps and beanies on small white shelves.', dja: 'キャップとニット帽を、小さな白い棚に。', pick: (i) => i.line === 'head' || (!isLine(i) && kindOf(i) === 'cap') },
  { key: 'art', dp: 'art', max: 3, en: 'Art', ja: 'アート', den: 'Framed works, lit from above.', dja: '額装の作品を、上からの光で。', pick: (i) => !isLine(i) && kindOf(i) === 'art' },
];

function Fallback() {
  const { t } = useLang();
  return (
    <div className="gr-fail">
      <b>{t('The showroom could not be shown on this device.', 'この端末ではショールームを表示できませんでした。')}</b>
      <span>{t('Close other tabs and try again, or see every piece in the shop.', 'ほかのタブを閉じてもう一度試すか、ショップですべての商品をご覧ください。')}</span>
      <div><button onClick={() => location.reload()}>{t('Try again', 'もう一度')}</button><a href="/shop">{t('Open the shop', 'ショップを見る')} →</a></div>
    </div>
  );
}

export default function GalleryClient({ initial, cfg }: { initial: ShopItem[]; cfg?: ShowroomCfg }) {
  const { t, lang } = useLang();
  const [local, setLocal] = useState<ShopItem[]>([]);
  useEffect(() => { try { setLocal(JSON.parse(localStorage.getItem('gc-shop-local') || '[]')); } catch { /* 無視 */ } }, []);
  const items = useMemo(() => [...local, ...initial, ...(initial.length ? [] : demoItems())], [local, initial]);
  // スマホは売り場ごとの点数を減らす（メモリ対策）
  const [phone, setPhone] = useState<boolean | null>(null); // 端末を確かめるまでは3Dを開かない
  useEffect(() => { setPhone(isPhone()); }, []);
  const groups = useMemo(() => {
    // 同じ商品を二つの売り場に置かない。ひとつの売り場ごとに、種類をばらして選ぶ
    const used = new Set<string>();
    // 管理画面の配置：順番・オン／オフ・名前・点数
    const C = normalize(cfg);
    const defs = C.rooms.filter((c) => c.on).map((c) => { const r = ROOMS.find((x) => x.key === c.key); return r ? { ...r, style: c.style, en: c.en || r.en, ja: c.ja || r.ja, den: c.den || r.den, dja: c.dja || r.dja, max: c.max ?? r.max } : null; }).filter(Boolean) as RoomDef[];
    return defs.map((r) => {
      const cand = items.filter((i) => !used.has(i.id) && r.pick(i) && (i.img || i.pid));
      const seen = new Map<string, number>(), list: ShopItem[] = [];
      for (const i of cand) { const t = i.title.split(' —')[0]; if ((seen.get(t) || 0) >= (r.dp === 'table' ? 2 : 1) && cand.length > r.max) continue; seen.set(t, (seen.get(t) || 0) + 1); list.push(i); if (list.length >= r.max) break; }
      if (phone && list.length > 6) list.length = 6; // スマホは売り場ごとに6点まで（軽くするため）
      list.forEach((i) => used.add(i.id));
      return { ...r, z: r.key, list };
    }).filter((r) => r.list.length); // 空の売り場（スキャンがまだない等）は出さない
  }, [items, phone, cfg]);
  const rooms: SRoom[] = useMemo(() => groups.map((g) => ({ key: g.key, dp: g.dp, style: g.style, title: lang === 'ja' ? g.ja : g.en, pieces: g.list.map((i) => ({ id: i.id, title: i.title, code: i.code, price: i.price, glbUrl: i.glbUrl, kind: kindOf(i), tex: i.img || (i.pid ? cutout(i.pid) : ''), back: i.back, heightM: i.heightM, glbKey: i.glbKey })) })), [groups, lang]);
  const props3d = useMemo(() => normalize(cfg).props.filter((p) => p.on).map((p) => ({ ...p, url: modelUrl(p.path) })), [cfg]);
  const api = useRef<GalleryApi | null>(null);
  const [st, setSt] = useState<GState>({ room: 0, focus: null, moving: false, ready: false });
  // 診断：この画面で起きたエラーを画面の下に出す（iPhone で表示できない原因を確かめるため）
  const [diag, setDiag] = useState<string[]>([]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const add = (m: string) => setDiag((d) => (d.includes(m) || d.length > 5 ? d : [...d, m]));
    const onErr = (e: ErrorEvent) => add('error: ' + (e.message || String(e.error)));
    const onRej = (e: PromiseRejectionEvent) => add('promise: ' + String((e.reason && (e.reason.message || e.reason)) || ''));
    const on3d = (e: Event) => add(String((e as CustomEvent).detail || '3d'));
    addEventListener('error', onErr); addEventListener('unhandledrejection', onRej); addEventListener('gc-3d-error', on3d);
    return () => { removeEventListener('error', onErr); removeEventListener('unhandledrejection', onRej); removeEventListener('gc-3d-error', on3d); };
  }, []);
  // 15秒たっても3Dが開かなければ、代わりの案内を出す
  useEffect(() => { if (st.ready) return; const h = setTimeout(() => setSlow(true), 15000); return () => clearTimeout(h); }, [st.ready]);
  // ショップの「ショールームで見る」から来たときは、その作品の前まで歩いていく
  const handed = useRef(false);
  useEffect(() => {
    if (!st.ready || handed.current) return; handed.current = true;
    const m = /[#&]p=([^&]+)/.exec(location.hash); if (!m) return;
    const id = decodeURIComponent(m[1]); setTimeout(() => api.current?.focus(id), 900);
  }, [st.ready]);
  const [label, setLabel] = useState(0);
  useEffect(() => { setLabel(st.room); }, [st.room]);
  const g = groups[label];
  const cur = st.focus ? items.find((i) => i.id === st.focus) : null;
  const inRoom = cur ? groups[st.room]?.list || [] : [];
  const k = cur ? inRoom.findIndex((i) => i.id === cur.id) : -1;
  const go = (i: number) => { if (i < 0 || i >= groups.length) return; api.current?.goRoom(i); };
  const step = (d: number) => { const n = inRoom[(k + d + inRoom.length) % inRoom.length]; if (n) api.current?.focus(n.id); };
  const two = (n: number) => String(n).padStart(2, '0');
  // 売り場の説明は、しつらえに合わせて
  const DESC: Record<string, [string, string]> = {
    'industrial:forms': ['The newest pieces on hangers, on a scaffold rail hung over a concrete block.', 'いちばん新しい作品を、コンクリートの台の上に吊った足場パイプのレールに、ハンガーで。'],
    'atelier:forms': ['The newest pieces on white hangers, on a white rail over a plinth draped in cloth.', 'いちばん新しい作品を、白い布の台の上の白いレールに、白いハンガーで。'],
    'industrial:wall': ['Two tiers of scaffold pipe hung from the ceiling, against raw concrete.', '天井から吊った足場パイプの二段のレール。打ちっぱなしのコンクリートの前に。'],
    'industrial:outer': ['Jackets and coats on hangers, on a scaffold rail hung from the ceiling.', 'ジャケットとコートを、天井から吊った足場パイプのレールにハンガーで。'],
    'industrial:rack': ['A free-standing rack built from scaffold pipe and clamps.', '足場のパイプと継ぎ手で組んだ自立のラック。'],
    'atelier:table': ['Laid flat on a long table under white cloth, with old chairs painted white.', '白い布をかけた長い台に平置き。白く塗った古い椅子。'],
    'atelier:back': ['On a painted wall, each piece framed with masking tape and its record label.', '塗り壁に、マスキングテープの枠で一着ずつ。記録のラベルつき。'],
    'atelier:case': ['Small things in glass boxes on plinths draped in white cloth.', '白い布をかけた台の上の、ガラスの箱に一点ずつ。'],
    'industrial:caps': ['Caps and beanies on the shelves of open metal lockers.', '扉をあけた金属のロッカーの棚に、キャップとニット帽。'],
    'industrial:art': ['Framed works over a row of photocopied posters.', 'コピーで刷ったポスターの列の上に、額装の作品。'],
  };

  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const tipItem = tip ? items.find((i) => i.id === tip.id) : null;
  const pic = (i: ShopItem) => i.img || (i.pid ? cutout(i.pid) : '');
  const here = g?.list || [];
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => { strip.current?.scrollTo({ left: 0, behavior: 'smooth' }); }, [label]);

  return (
    <div className={`gr gr2 ${cur ? 'has-panel' : ''} ${st.walking ? 'walking' : ''}`} translate="no">
      <Safe fallback={<Fallback />}>
        {phone !== null && <Showroom3D rooms={rooms} props={props3d} apiRef={api} onState={setSt} onPick={(id) => { api.current?.focus(id); }} onHover={(id, x, y) => setTip(id ? { id, x, y } : null)} />}
      </Safe>
      {(st.lost || (slow && !st.ready)) && <Fallback />}
      {diag.length > 0 && <pre className="gr-diag">{diag.join('\n')}{'\n'}{typeof navigator !== 'undefined' ? navigator.userAgent : ''}</pre>}
      <div className={`gr-veil ${st.ready ? 'off' : ''}`}><em>Gallery Crypto</em><span>{t('Opening the showroom…', 'ショールームをひらいています…')}</span></div>

      <div className="gr-arhd"><ArHeader section={t('Showroom', 'ショールーム')} nav={[['/', 'Archive', 'アーカイブ'], ['/shop', 'Shop', 'ショップ'], ['/shop/rail', 'Rail', 'レール'], ['/shop/room', 'Showroom', 'ショールーム']]} /></div>

      {/* 区画の切り替え：文字だけのタブ */}
      <nav className={`g2-tabs ${cur ? 'dim' : ''}`} aria-label={t('Areas', 'エリア')}>
        {groups.map((r, i) => <button key={r.z} aria-current={i === st.room} onClick={() => go(i)}>{lang === 'ja' ? r.ja : r.en}<sup>{r.list.length}</sup></button>)}
        {st.ready && !cur && <button className="g2-walk" aria-pressed={!!st.walking} onClick={() => api.current?.walk?.(!st.walking)}>{st.walking ? t('Back to the tour', 'ツアーに戻る') : t('Walk', '歩く')}</button>}
      </nav>

      {g && !cur && (
        <div className="g2-intro" key={label}>
          <span>{two(label + 1)} / {two(groups.length)}</span>
          <h1>{lang === 'ja' ? g.ja : g.en}</h1>
          <p>{(() => { const d = DESC[`${g.style}:${g.dp}`]; return d ? (lang === 'ja' ? d[1] : d[0]) : lang === 'ja' ? g.dja : g.den; })()}</p>
        </div>
      )}

      {!cur && !st.walking && <button className="g2-arrow l" onClick={() => go(st.room - 1)} disabled={st.room === 0} aria-label={t('Previous area', '前の売り場')}>←</button>}
      {!cur && !st.walking && <button className="g2-arrow r" onClick={() => go(st.room + 1)} disabled={st.room >= groups.length - 1} aria-label={t('Next area', '次の売り場')}>→</button>}

      {/* いまの区画の商品：押すとその前まで近づく */}
      {!cur && !st.walking && here.length > 0 && (
        <div className="g2-strip" ref={strip} aria-label={t('Pieces in this area', 'この売り場の商品')}>
          {here.map((i) => (
            <button key={i.id} onClick={() => api.current?.focus(i.id)} onMouseEnter={() => setTip(null)}>
              <span className="g2-th">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={pic(i)} alt="" loading="lazy" /></span>
              <b>{i.title}</b>
              <em>{i.price}</em>
            </button>
          ))}
        </div>
      )}

      {/* マウスを重ねた商品の名前と価格 */}
      {tipItem && tip && !cur && (
        <div className="g2-tip" style={{ left: tip.x, top: tip.y }}>
          <span>{tipItem.code}</span><b>{tipItem.title}</b><em>{tipItem.price}</em>
        </div>
      )}

      {st.walking && !cur && (
        <>
          <Stick onMove={(x, y) => api.current?.stick?.(x, y)} />
          <p className="gr-hint">{phone ? t('Left stick to walk · drag to look around', '左のスティックで歩く · ドラッグで見回す') : t('WASD / arrows to walk · Shift to run · drag to look · Esc to go back', 'WASD・矢印で歩く · Shift で走る · ドラッグで見回す · Esc で戻る')}</p>
        </>
      )}

      {/* 商品のパネル：写真・名前・価格・カート・記録 */}
      <aside className={`g2-panel ${cur ? 'on' : ''}`} aria-hidden={!cur}>
        {cur && (
          <div key={cur.id}>
            <div className="g2-ptop">
              <span>{inRoom.length > 1 ? `${two(k + 1)} / ${two(inRoom.length)}` : ''}</span>
              <button onClick={() => api.current?.focus(null)} aria-label={t('Close', '閉じる')}>{t('Close', '閉じる')} ×</button>
            </div>
            <div className="g2-pic">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={pic(cur)} alt={cur.title} /></div>
            <p className="g2-code">{cur.code}{cur.buy === 'demo' ? ` · ${t('Sample', '見本')}` : ''}</p>
            <h2>{cur.title}</h2>
            <p className="g2-price">{cur.price}</p>
            {cur.group && items.filter((x) => x.group === cur.group).length > 1 && (
              <div className="g2-sw">
                {items.filter((x) => x.group === cur.group).map((x) => <a key={x.id} href={`/shop#p=${encodeURIComponent(x.id)}`} aria-current={x.id === cur.id} title={x.color} style={{ background: x.hex }} />)}
                <small>{cur.color}</small>
              </div>
            )}
            <div className="g2-buy">
              {cur.buy === 'stripe' && <BuyButton itemId={cur.id} />}
              {cur.buy !== 'sold' && <AddToCart line={lineOf({ ...cur, src: pic(cur) })} />}
              {cur.buy === 'sold' && <span className="g2-fine">{t('Sold', '売約済み')}</span>}
              {(cur.buy === 'demo' || cur.buy === 'local') && <p className="g2-fine">{t('Sample — not for sale. Sales open in 2027 (card / Apple Pay).', '見本のため購入はできません。販売は2027年から（カード／Apple Pay）。')}</p>}
            </div>
            <p className="g2-desc">{cur.sub}{cur.desc ? ` — ${cur.desc}` : ''}</p>
            <details className="g2-det" open>
              <summary>{t('Details', '詳細')}</summary>
              <dl>{[['Archive ID', cur.code] as [string, string], ...cur.facts.slice(0, 6)].map(([a2, b2]) => <div key={a2}><dt>{a2}</dt><dd>{b2}</dd></div>)}</dl>
            </details>
            <a className="g2-link" href={`/shop#p=${encodeURIComponent(cur.id)}`}>{t('View in the shop', 'ショップで見る')} →</a>
            {inRoom.length > 1 && (
              <div className="g2-step">
                <button onClick={() => step(-1)}>← {t('Previous', '前へ')}</button>
                <button onClick={() => step(1)}>{t('Next', '次へ')} →</button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

// 画面のスティック（スマホで歩く）：中心からのずれを -1〜1 で返す。離すと 0
function Stick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null), knob = useRef<HTMLElement>(null), id = useRef<number | null>(null);
  const set = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
    if (knob.current) knob.current.style.transform = `translate(${x * R * 0.55}px,${y * R * 0.55}px)`;
    onMove(Math.abs(x) < 0.12 ? 0 : x, Math.abs(y) < 0.12 ? 0 : y);
  };
  const end = () => { id.current = null; if (knob.current) knob.current.style.transform = ''; onMove(0, 0); };
  return (
    <div ref={ref} className="gr-stick" aria-hidden
      onPointerDown={(e) => { id.current = e.pointerId; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); set(e); }}
      onPointerMove={(e) => { if (id.current === e.pointerId) set(e); }}
      onPointerUp={end} onPointerCancel={end}>
      <i ref={knob} />
    </div>
  );
}
