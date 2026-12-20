'use client';
// レールのページ：白い売り場に一本のレール。押した一着が真ん中に寄り、ほかはぼける。
// サイトで公開した商品は自動でレールに掛かる（20秒ごとに取り直し）。商品がまだないときは見本を掛ける。
import { useEffect, useMemo, useState } from 'react';
import { useLang } from '../Lang';
import { ArFooter, ArHeader } from '../ArChrome';
import { supabase } from '@/lib/supabase';
import { PUBLIC_ITEM_COLUMNS, type Item } from '@/lib/types';
import type { ShopItem } from './types';
import { toShop } from './toShop';
import { demoItems } from './demo';
import { cutout, kindOf } from './pieceArt';
import HangRail, { type RailItem } from './HangRail';
import { withColors } from './withColors';

export const toRail = (i: ShopItem): RailItem => ({ ...i, src: i.img || (i.pid ? cutout(i.pid) : ''), kind: kindOf(i) });

export default function RailPage({ initial, saleOpen }: { initial: ShopItem[]; saleOpen: boolean }) {
  const { t } = useLang();
  const [real, setReal] = useState<ShopItem[]>(initial);
  const [local, setLocal] = useState<ShopItem[]>([]);
  const [fid, setFid] = useState<string | null>(null);
  useEffect(() => { try { setLocal(JSON.parse(localStorage.getItem('gc-shop-local') || '[]')); } catch { /* 無視 */ } }, []);
  useEffect(() => {
    const db = supabase(); if (!db) return;
    const h = setInterval(async () => {
      const { data } = await db.from('items').select(PUBLIC_ITEM_COLUMNS).eq('published', true).order('serial', { ascending: false }).limit(60);
      if (data) setReal(((data as unknown) as Item[]).map((it) => toShop(it, saleOpen)));
    }, 20000);
    return () => clearInterval(h);
  }, [saleOpen]);
  // #p=… で一着を開く（戻るボタンでレールに戻れる）
  useEffect(() => {
    const read = () => { const m = /[#&]p=([^&]+)/.exec(location.hash); setFid(m ? decodeURIComponent(m[1]) : null); };
    read(); addEventListener('hashchange', read); return () => removeEventListener('hashchange', read);
  }, []);
  const focus = (id: string | null) => { if (id) location.hash = 'p=' + encodeURIComponent(id); else { history.replaceState(null, '', location.pathname + location.search); setFid(null); } };
  // 服を先に、キャップ・アートは後ろに
  const pool = useMemo(() => [...local, ...real, ...(real.length ? [] : demoItems())].map(toRail).filter((i) => i.src), [local, real]);
  const items = useMemo(() => {
    // レールに掛けるのは服だけ（キャップ・アートはショールームの棚と壁に）。開いている服の色違いは隣に
    const g = pool.filter((i) => i.kind === 'garment');
    return withColors((g.length >= 3 ? g : pool).slice(0, 16), pool, fid);
  }, [pool, fid]);

  return (
    <div className="rp mo ar" translate="no">
      <ArHeader section={t('Rail', 'レール')} nav={[['/', 'Archive', 'アーカイブ'], ['/shop', 'Shop', 'ショップ'], ['/shop/rail', 'Rail', 'レール'], ['/shop/room', 'Showroom', 'ショールーム']]} />
      <div className="ar-bar rp-bar"><h1 className="ar-h">{t('The rail', 'レール')} <span>({items.length})</span></h1><span className="rp-hintx">{t('Pull a piece off the rail to read its record', '一着をレールから外すと、記録が読めます')}</span></div>
      <div className="rp-stage"><HangRail solid items={items} focusId={fid} onFocus={focus} /></div>
      <section className="ar-list rp-list" aria-label={t('Records on the rail', 'レールの記録')}>
        <table className="rp-table">
          <thead><tr><th>Archive ID</th><th>{t('Title', 'タイトル')}</th><th>{t('Line', '説明')}</th><th>{t('Price', '価格')}</th></tr></thead>
          <tbody>{items.map((i) => <tr key={i.id} aria-current={i.id === fid} onClick={() => focus(i.id)}><td>{i.code}</td><td>{i.title}</td><td>{i.sub}</td><td>{i.price}</td></tr>)}</tbody>
        </table>
      </section>
      <ArFooter />
    </div>
  );
}
