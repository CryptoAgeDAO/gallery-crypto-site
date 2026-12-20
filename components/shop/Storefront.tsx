'use client';
// ショップ（EC 店舗の形）：告知バー → ヘッダー（全画面メニュー・検索・カート）→ 大きなスライドショー → 新着 → カテゴリ別 → 特集 → ショールームへの入口 → お問い合わせ → フッター。
// 商品をタップすると商品ページ（全画面）、カートは右から出る引き出し。サイトで公開した商品は自動で並ぶ。
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArFooter, ArHeader, ArIntro } from '../ArChrome';
import { LangToggle, useLang } from '../Lang';
import BuyButton from '../BuyButton';
import { PROJECTS, EVENTS0 } from '@/lib/hub';
import { supabase } from '@/lib/supabase';
import { PUBLIC_ITEM_COLUMNS, type Item } from '@/lib/types';
import { sfx } from '@/lib/sfx';
import type { ShopItem } from './types';
import { toShop } from './toShop';
import { demoItems } from './demo';
import { cutout } from './pieceArt';
import HangRail, { type RailItem } from './HangRail';
import { kindOf } from './pieceArt';
import { SERIES } from '@/lib/catalog';
import { useCart, AddToCart } from '../cart/Cart';
import { lineOf } from '../cart/lineOf';
import { withColors } from './withColors';

const LKEY = 'gc-shop-local';
type Cat = 'all' | 'new' | 's-paint' | 's-record' | 's-fade' | 's-thrash' | 's-objects' | 'line' | 'tour' | 'vintage' | 'used' | 'tops' | 'outer' | 'bottoms' | 'head' | 'acc' | 'caps' | 'art' | 'archive';
type P = ShopItem & { src: string; cat: Cat[]; n: number; yen: number; lottery?: string };
const CATS: { k: Cat; en: string; ja: string }[] = [
  { k: 'new', en: 'New arrivals', ja: '新着' },
  ...SERIES.map((x) => ({ k: `s-${x.key}` as Cat, en: x.name, ja: x.name })),
  { k: 'line', en: 'Sample line', ja: '見本ライン' },
  { k: 'tour', en: 'Tour merch', ja: 'ツアーマーチ' },
  { k: 'vintage', en: 'Vintage', ja: 'ヴィンテージ' },
  { k: 'used', en: 'Used', ja: '古着' },
  { k: 'tops', en: 'Tops', ja: 'トップス' },
  { k: 'outer', en: 'Outerwear', ja: 'アウター' },
  { k: 'bottoms', en: 'Pants & shorts', ja: 'パンツ・ショーツ' },
  { k: 'head', en: 'Headwear', ja: '帽子' },
  { k: 'acc', en: 'Accessories & stickers', ja: '小物・ステッカー' },
  { k: 'caps', en: 'Caps & collabs', ja: 'キャップ・コラボ' },
  { k: 'art', en: 'Art & objects', ja: 'アート・オブジェ' },
  { k: 'archive', en: 'Archive', ja: 'アーカイブ' },
];
const num = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0;

function catsOf(i: ShopItem): Cat[] {
  const p = PROJECTS.find((x) => x.id === i.pid);
  const c: Cat[] = [];
  if (i.line) { c.push('line', i.line); if (i.series) c.push(`s-${i.series}` as Cat); return c; }
  if (i.zone === 'rwa') c.push('caps');
  if (i.zone === 'art') c.push('art');
  if (i.zone === 'archive') c.push('archive', 'tops');
  if (p?.code.startsWith('GC-V')) c.push('vintage');
  if (p?.code.startsWith('GC-U')) c.push('used');
  if (p?.tour) c.push('tour');
  if (p?.draw) c.push(p.draw.kind === 'jacket' || p.draw.kind === 'denim' ? 'outer' : 'tops');
  if (i.buy === 'local' && i.zone === 'vintage') c.push('used', 'tops');
  return c;
}

export default function Storefront({ initial, saleOpen }: { initial: ShopItem[]; saleOpen: boolean }) {
  const { t, lang } = useLang();
  const J = lang === 'ja';
  const [real, setReal] = useState<ShopItem[]>(initial);
  const [local, setLocal] = useState<ShopItem[]>([]);
  const cartC = useCart(); const cart = cartC.lines.map((l) => l.id);
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState<string | null>(null);
  const [cat, setCat] = useState<Cat | null>(null); // カテゴリ一覧ページ
  const [sort, setSort] = useState<'new' | 'low' | 'high'>('new');
  const [sub, setSub] = useState<Cat | null>(null); // シリーズの中の種類（トップス・パンツ…）
  const [dense, setDense] = useState(false); // 一覧の列数（大きく／小さく）
  const [pid, setPid] = useState<string | null>(null); // 商品ページ
  const [slide, setSlide] = useState(0);
  const [play, setPlay] = useState(false); // 自動送りは使わない
  const [ann, setAnn] = useState(0);

  useEffect(() => { try { setLocal(JSON.parse(localStorage.getItem(LKEY) || '[]')); } catch { /* 無視 */ } }, []);
  useEffect(() => {
    const db = supabase();
    if (!db) return;
    const h = setInterval(async () => {
      const { data } = await db.from('items').select(PUBLIC_ITEM_COLUMNS).eq('published', true).order('serial', { ascending: false }).limit(60);
      if (data) setReal(((data as unknown) as Item[]).map((it) => toShop(it, saleOpen)));
    }, 20000);
    return () => clearInterval(h);
  }, [saleOpen]);
  // URL の #c=… / #p=… で一覧・商品ページを開く（戻るボタンでも戻れる）
  useEffect(() => {
    const read = () => { const h = new URLSearchParams(location.hash.slice(1)); setCat((h.get('c') as Cat) || null); setPid(h.get('p')); setSub(null); if (!h.get('p')) scrollTo({ top: 0 }); };
    read(); addEventListener('hashchange', read); return () => removeEventListener('hashchange', read);
  }, []);
  const nav = (c: Cat | null, p: string | null = null) => { const q = new URLSearchParams(); if (c) q.set('c', c); if (p) q.set('p', p); location.hash = q.toString(); setMenu(false); setSearch(null); if (!p) scrollTo({ top: 0 }); };

  const all: P[] = useMemo(() => {
    const lot = new Map<string, string>(); EVENTS0.filter((e) => e.kind === 'sale').forEach((e) => e.items.forEach((i) => lot.set('demo-' + i.id, J ? e.title[1] : e.title[0])));
    return [...local, ...real, ...(real.length ? [] : demoItems())].map((i, n) => ({ ...i, src: i.img || (i.pid ? cutout(i.pid) : ''), cat: ['all' as Cat, ...catsOf(i), ...(n < 6 ? ['new' as Cat] : [])], n, yen: num(i.price), lottery: lot.get(i.id) })).filter((i) => i.src);
  }, [local, real, J]);
  const byCat = (c: Cat) => all.filter((i) => i.cat.includes(c));
  // 色違いは一覧では1枚のカードにまとめ、色の点で切り替える
  const one = (xs: P[]) => { const seen = new Set<string>(); return xs.filter((x) => !x.group || (seen.has(x.group) ? false : (seen.add(x.group), true))); };
  const [pick, setPick] = useState<Record<string, string>>({});
  const product = all.find((i) => i.id === pid) || null;
  const rail = (i: P): RailItem => ({ ...i, kind: kindOf(i) });
  const railAll = useMemo(() => all.filter((i) => kindOf(i) === 'garment').slice(0, 14).map(rail), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  // 商品ページのレール：開いた一着と同じカテゴリのもの
  const railFor = useMemo(() => {
    if (!product) return [];
    // 同じ種類（服なら服、キャップならキャップ）を同じレールに
    const kd = kindOf(product);
    const same = product.tour ? all.filter((x) => x.tour) : all.filter((x) => x.id === product.id || (kindOf(x) === kd && (cat && cat !== 'all' && cat !== 'new' ? x.cat.includes(cat) : true)));
    const list = (same.length > 2 ? same : all).slice(0, 12);
    if (!list.some((x) => x.id === product.id)) list.unshift(product);
    return withColors(list, all, product.id).map(rail);
  }, [product, all, cat]); // eslint-disable-line react-hooks/exhaustive-deps

  // 告知バーとスライドショーの自動送り
  const ANN = [t('Drop 01 — sales open 2027', 'DROP 01 — 販売開始は2027年'), t('Every piece comes with a digital record', 'すべての商品にデジタル記録付き'), t('Card & Apple Pay checkout', 'カード・Apple Pay で決済')];
  useEffect(() => { if (!play) return; const h = setInterval(() => setAnn((a) => (a + 1) % 3), 3800); return () => clearInterval(h); }, [play]);
  const hero = useMemo(() => {
    const pick = (id: string) => all.find((i) => i.id === id) || all[0];
    return [
      { it: pick('demo-t1'), k: t('Tour merch', 'ツアーマーチ'), h: t('The On Record Tour — the back print is the shirt\'s own record', 'On Record Tour — 背中のプリントは、その一着の来歴'), c: 'tour' as Cat, bg: '#0d0d0e' },
      { it: pick('demo-r3'), k: t('New collab', '新作コラボ'), h: t('Numbered caps, recorded on chain', '番号入りのキャップ、記録はチェーンに'), c: 'caps' as Cat, bg: '#111' },
      { it: pick('demo-v3'), k: t('Vintage', 'ヴィンテージ'), h: t('One-of-one pieces, each with its history', '一点もの。それぞれに来歴を'), c: 'vintage' as Cat, bg: '#2b3a52' },
      { it: pick('demo-a1'), k: t('Art & objects', 'アート・オブジェ'), h: t('Prints and objects, one record per piece', '版画とオブジェも一点ずつ記録'), c: 'art' as Cat, bg: '#d9d4c7' },
    ].filter((s) => s.it);
  }, [all, t]);
  useEffect(() => { if (!play || !hero.length) return; const h = setInterval(() => setSlide((s) => (s + 1) % hero.length), 5200); return () => clearInterval(h); }, [play, hero.length]);
  // 商品ページを開いている間は後ろをスクロールさせない
  useEffect(() => { document.body.style.overflow = product || menu ? 'hidden' : ''; return () => { document.body.style.overflow = ''; }; }, [product, menu]);

  const add = (id: string) => { const p = all.find((x) => x.id === id); if (p) cartC.add(lineOf(p), true); };
  const catName = (c: Cat) => { const x = CATS.find((y) => y.k === c); return x ? (J ? x.ja : x.en) : t('All', 'すべて'); };

  // 一覧のカード（記録の書式）：番号・名前・説明・[分類]・価格。色違いは点で切り替え
  const tagOf = (p: P) => { const se = SERIES.find((x) => x.key === p.series); if (se) return se.name; const c = p.cat.find((k) => k !== 'all' && k !== 'new' && !k.startsWith('s-')); return c ? catName(c) : t('Piece', '作品'); };
  const Card = ({ p: p0 }: { p: P }) => { const p = (p0.group && pick[p0.group] && all.find((x) => x.id === pick[p0.group!])) || p0; return (
    <a className="ar-item sq-card" href={`#${cat ? `c=${cat}&` : ''}p=${encodeURIComponent(p.id)}`}>
      <span className={`mo-ph sq-ph ${p.img ? 'photo' : ''}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={p.src} alt="" loading="lazy" />
        {p.back && <img className="sq-back" src={p.back} alt="" loading="lazy" />}
        {p.lottery && <em className="ar-badge">{t('Lottery', '抽選')}</em>}
        {p.buy === 'sold' && <em className="ar-badge">{t('Sold', '売約済み')}</em>}
      </span>
      <span className="ar-id">{p.code}</span>
      <b>{p.title}</b>
      <span className="ar-sub">{p.sub}</span>
      {p.group && (() => { const sib = all.filter((x) => x.group === p.group); return sib.length > 1 ? (
        <span className="sq-dots" aria-label={t(`${sib.length} colours`, `${sib.length}色`)}>
          {sib.map((x) => <i key={x.id} role="button" aria-current={x.id === p.id} title={x.color} style={{ background: x.hex }} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPick((m) => ({ ...m, [p.group!]: x.id })); }} onMouseEnter={() => setPick((m) => ({ ...m, [p.group!]: x.id }))} />)}
        </span>
      ) : null; })()}
      <span className="ar-meta"><span>[{tagOf(p)}]</span>{p.buy === 'demo' && <span>[{t('Sample', '見本')}]</span>}<span className="ar-price">{p.price}</span></span>
    </a>
  ); };

  const found = search !== null && search.trim() ? all.filter((i) => (i.title + ' ' + i.sub + ' ' + i.code).toLowerCase().includes(search.trim().toLowerCase())) : [];
  // 件数つきのタブ（数のある分類だけ）
  const TABS: Cat[] = ['all', 'new', ...SERIES.map((x) => `s-${x.key}` as Cat), 'tour', 'vintage', 'used', 'tops', 'outer', 'bottoms', 'head', 'acc', 'caps', 'art', 'archive'];
  const cur: Cat = cat || 'all';
  const shown = search !== null && search.trim() ? found : one(byCat(cur).filter((i) => !sub || i.cat.includes(sub))).sort((a, b) => (sort === 'low' ? a.yen - b.yen : sort === 'high' ? b.yen - a.yen : a.n - b.n));
  const [face, setFace] = useState<'front' | 'back'>('front');
  useEffect(() => setFace('front'), [pid]);

  return (
    <div className="mo ar sq" translate="no">
      <ArHeader section={t('Shop', 'ショップ')} nav={[['/', 'Archive', 'アーカイブ'], ['/shop', 'Shop', 'ショップ'], ['/shop/rail', 'Rail', 'レール'], ['/shop/room', 'Showroom', 'ショールーム'], ['/proof', 'Provenance', '来歴']]} />
      <ArIntro kicker={t('Drop 01 · sales open 2027 · samples', 'DROP 01 · 販売開始は2027年 · 見本')} title={t('Shop', 'ショップ')} lead={t('Every piece is listed with its record number. The pieces shown are samples of the Gallery Crypto line and are not for sale yet; checkout will be by card or Apple Pay.', 'すべての商品を記録番号つきで並べています。表示しているのは Gallery Crypto のラインの見本で、まだ購入はできません。販売開始後のお支払いは、カードまたは Apple Pay です。')} />

      <section className="ar-list sq-list" id="pieces">
        <div className="ar-bar sq-bar">
          <h2 className="ar-h">{search !== null && search.trim() ? t('Search', '検索') : catName(cur)} <span>({shown.length})</span></h2>
          <div className="sq-tools">
            <input type="search" placeholder={t('Search', '検索')} value={search || ''} onChange={(e) => setSearch(e.target.value)} aria-label={t('Search pieces', '商品を検索')} />
            <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label={t('Sort', '並び替え')}>
              <option value="new">{t('Newest', '新着順')}</option>
              <option value="low">{t('Price ↑', '価格の安い順')}</option>
              <option value="high">{t('Price ↓', '価格の高い順')}</option>
            </select>
          </div>
          <div className="ar-tabs sq-tabs" role="tablist">
            {TABS.map((c) => { const n = one(byCat(c)).length; return n ? <a key={c} role="tab" aria-selected={cur === c && !search?.trim()} href={c === 'all' ? '#' : `#c=${c}`} onClick={(e) => { if (c === 'all') { e.preventDefault(); nav(null); } setSearch(null); }}>{catName(c)} <sup>({n})</sup></a> : null; })}
          </div>
          {cat && (['tops', 'outer', 'bottoms', 'head', 'acc'] as Cat[]).filter((c) => byCat(cur).some((i) => i.cat.includes(c))).length > 1 && (
            <div className="ar-tabs sq-sub">
              <button aria-selected={!sub} onClick={() => setSub(null)}>{t('All types', 'すべての種類')}</button>
              {(['tops', 'outer', 'bottoms', 'head', 'acc'] as Cat[]).filter((c) => byCat(cur).some((i) => i.cat.includes(c))).map((c) => <button key={c} aria-selected={sub === c} onClick={() => setSub(c)}>{catName(c)}</button>)}
            </div>
          )}
        </div>
        {shown.length ? <ul className="ar-grid">{shown.map((p) => <li key={p.id}><Card p={p} /></li>)}</ul> : <p className="ar-empty">{t('Nothing here yet.', 'まだありません。')}</p>}
      </section>

      <section className="ar-sec sq-ways">
        <h2 className="ar-h">{t('Other ways to see the pieces', 'ほかの見方')}</h2>
        <div className="sq-wayrows">
          <a href="/shop/rail"><span className="ar-id">01</span><b>{t('The rail', 'レール')}</b><span>{t('Every piece on one rack. Pull one out to read its record.', 'すべての服を一本のラックに。一着を引き出して記録を読む。')}</span><i>→</i></a>
          <a href="/shop/room"><span className="ar-id">02</span><b>{t('The showroom', 'ショールーム')}</b><span>{t('A white room in 3D. Walk the displays; each piece opens its record.', '白い3Dの部屋。陳列を歩いて回り、作品ごとに記録を開く。')}</span><i>→</i></a>
          <a href="/#events"><span className="ar-id">03</span><b>{t('Lottery & events', '抽選・イベント')}</b><span>{t('Fair draws you can verify.', '確かめられる公平な抽選。')}</span><i>→</i></a>
        </div>
      </section>

      <ArFooter />

      {/* 商品ページ：写真と記録カード */}
      {product && (
        <div className="mo-modal sq-pdp" role="dialog" aria-modal="true" aria-label={product.title} onClick={(e) => e.target === e.currentTarget && nav(cat)}>
          <div className="mo-sheet sq-sheet">
            <button className="mo-x" onClick={() => nav(cat)} aria-label={t('Close', '閉じる')}>×</button>
            <div className="sq-pic">
              <span className={`mo-ph ${product.img ? 'photo' : ''}`}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={face === 'back' && product.back ? product.back : product.src} alt={product.title} /></span>
              {product.back && <div className="ar-tabs sq-face"><button aria-selected={face === 'front'} onClick={() => setFace('front')}>{t('Front', '正面')}</button><button aria-selected={face === 'back'} onClick={() => setFace('back')}>{t('Back', '背中')}</button></div>}
            </div>
            <div className="sq-info">
              <p className="ar-kick">{product.code}{product.buy === 'demo' ? ` · ${t('Sample', '見本')}` : ''}</p>
              <h2 className="sq-title">{product.title}</h2>
              <p className="sq-price">{product.price}{product.color ? ` · ${product.color}` : ''}</p>
              <dl className="ar-rec">
                <div><dt>Archive ID</dt><dd>{product.code}</dd></div>
                <div><dt>{t('Category', '分類')}</dt><dd>[{tagOf(product)}]</dd></div>
                <div><dt>{t('Line', '説明')}</dt><dd>{product.sub}</dd></div>
                {product.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              <div className="ar-feat-act sq-buy">
                {product.buy === 'stripe' && <BuyButton itemId={product.id} />}
                {product.buy === 'sold' && <span className="ar-btn ghost">{t('Sold', '売約済み')}</span>}
                {product.buy !== 'sold' && <AddToCart line={lineOf(product)} />}
                {product.lottery && <a className="ar-btn ghost" href="/#events">{t('Enter the lottery', '抽選に申し込む')}</a>}
                {product.passport && <a className="ar-btn ghost" href={product.passport}>{t('Provenance passport', '来歴パスポート')}</a>}
              </div>
              {(product.buy === 'demo' || product.buy === 'local') && <p className="mo-fine">{t('Sample — not for sale. Sales open in 2027 (card / Apple Pay).', '見本のため購入はできません。販売は2027年から（カード／Apple Pay）。')}</p>}
              <p className="sq-desc">{J && product.pid ? PROJECTS.find((x) => x.id === product.pid)?.story[1] : product.desc}</p>
              <p className="mo-fine">{t('Each piece has its own record — photos, history and ownership — checkable on its passport page. Shipping and return terms will be published before sales open.', '一点ごとに写真・来歴・持ち主の記録があり、パスポートのページで確かめられます。配送と返品の条件は販売開始までに公開します。')}</p>
              {(() => { const rel = all.filter((x) => x.id !== product.id && x.cat.some((c) => c !== 'all' && c !== 'new' && product.cat.includes(c))).slice(0, 4); return rel.length ? (
                <div className="sq-rel"><h3 className="ar-h">{t('Related records', '関連する記録')}</h3><ul className="ar-grid sq-relgrid">{rel.map((p) => <li key={p.id}><Card p={p} /></li>)}</ul></div>
              ) : null; })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
