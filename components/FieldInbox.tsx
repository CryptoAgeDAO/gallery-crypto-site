'use client';
// 本登録：現場の仮登録（iPhone の /field）から、作品の下書きをつくる。
// 写真（元の写真と、実寸に補正した写真）と、現場で測った寸法を引き継ぎ、3D の「実物の着丈」に入れる。
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { tt } from '@/components/Lang';
import type { Item } from '@/lib/types';

type Draft = {
  id: string; no: string; photos: string[]; precise: { path: string; px_per_mm: number }[]; measures: { length_cm?: number; width_cm?: number };
  dealer: string; place: string; note: string; captured_at: string; status: string;
};

export default function FieldInbox({ blank, upload, onLinked }: { blank: Omit<Item, 'id' | 'serial' | 'created_at'>; upload: (f: File[]) => Promise<string[]>; onLinked: (item: Item, lengthCm?: number) => void }) {
  const db = supabase()!;
  const [list, setList] = useState<Draft[] | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [st, setSt] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await db.from('field_drafts').select('*').eq('status', 'draft').order('captured_at', { ascending: false }).limit(60);
    if (error) { setList([]); if (!/field_drafts|schema cache/.test(error.message)) setSt(error.message); return; }
    const rows = (data as Draft[]) || [];
    setList(rows);
    const first = rows.map((d) => d.precise?.[0]?.path || d.photos[0]).filter(Boolean);
    if (first.length) {
      const { data: urls } = await db.storage.from('field').createSignedUrls(first, 3600);
      const m: Record<string, string> = {};
      (urls || []).forEach((u) => { if (u.path && u.signedUrl) m[u.path] = u.signedUrl; });
      setThumbs(m);
    }
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const link = async (d: Draft) => {
    try {
      setSt(tt(`Registering ${d.no}…`, `${d.no} を本登録しています…`));
      // 元の写真が先（色がきれい）、実寸に補正した写真をそのあとに
      const files: File[] = [];
      for (const [i, path] of [...d.photos, ...(d.precise || []).map((p) => p.path)].entries()) {
        const { data, error } = await db.storage.from('field').download(path);
        if (error || !data) throw error || new Error('download');
        files.push(new File([data], `${d.no}-${i + 1}.jpg`, { type: 'image/jpeg' }));
      }
      const photos = await upload(files);
      const date = d.captured_at.slice(0, 10);
      const m = d.measures || {};
      const size = [m.length_cm ? tt(`length ${m.length_cm} cm`, `着丈 ${m.length_cm} cm`) : '', m.width_cm ? tt(`chest ${m.width_cm} cm`, `身幅 ${m.width_cm} cm`) : ''].filter(Boolean).join(' · ');
      const prov = [tt(`Field record ${d.no}`, `仮登録 ${d.no}`), date, d.place, size, d.note].filter(Boolean).join(' · ');
      const { data: item, error } = await db.from('items').insert({ ...blank, photos, dealer: d.dealer, prov, published: false }).select('*').single();
      if (error) throw error;
      await db.from('field_drafts').update({ status: 'linked', item_id: (item as Item).id }).eq('id', d.id);
      setSt(tt(`${d.no} is now a draft piece. Add the 3D scan below.`, `${d.no} を作品の下書きにしました。下で3Dのスキャンを入れてください。`));
      onLinked(item as Item, m.length_cm);
      load();
    } catch (e) {
      setSt(tt('Error: ', 'エラー：') + ((e as Error)?.message || String(e)));
    }
  };
  const dismiss = async (d: Draft) => { await db.from('field_drafts').update({ status: 'void' }).eq('id', d.id); load(); };

  if (!list || !list.length) return null;
  return (
    <div className="sec">
      <h4>{tt('From the field (iPhone)', '仮登録から本登録')}</h4>
      <p>{tt('Pieces registered on the iPhone at the market. Registering copies the photos and the measured length into a draft piece; then add the 3D scan.', '買付の現場でiPhoneから仮登録した作品です。「本登録する」で写真と測った寸法を作品の下書きに引き継ぎ、そのあと3Dのスキャンを入れます。')}</p>
      <div className="fi-list">
        {list.map((d) => {
          const th = thumbs[d.precise?.[0]?.path || d.photos[0]];
          return (
            <div key={d.id} className="fi-row">
              {th ? <img src={th} alt="" /> : <span className="fi-noimg" />}
              <div>
                <b>{d.no}</b>
                <span>{d.dealer || tt('No dealer', 'ディーラー未入力')}{d.place ? ` · ${d.place}` : ''} · {d.captured_at.slice(0, 10)}</span>
                <span>{d.measures?.length_cm ? tt(`Length ${d.measures.length_cm} cm`, `着丈 ${d.measures.length_cm} cm`) : tt('No length measured', '着丈は未計測')}{d.measures?.width_cm ? ` · ${tt('chest', '身幅')} ${d.measures.width_cm} cm` : ''}{d.precise?.length ? ` · ${tt('true-scale photo', '実寸の写真あり')}` : ''}</span>
              </div>
              <button className="btn primary" onClick={() => link(d)}>{tt('Register', '本登録する')}</button>
              <button className="btn" onClick={() => dismiss(d)}>{tt('Dismiss', '外す')}</button>
            </div>
          );
        })}
      </div>
      {st && <p className="status">{st}</p>}
    </div>
  );
}
