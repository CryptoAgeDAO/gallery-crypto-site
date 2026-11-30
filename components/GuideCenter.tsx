'use client';
// 管理画面「ガイド」：3D制作ガイドの動画を、章ごとに飛びながら見る。動画は非公開の保存先（guides）に一度だけ上げる
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { GUIDES, guidePath, mmss, type Guide } from '@/lib/guides';
import { GUIDES_SQL } from '@/lib/guidesSql';
import { tt } from './Lang';

export default function GuideCenter() {
  const db = supabase()!;
  const [have, setHave] = useState<Set<string> | null>(null);
  const [missing, setMissing] = useState(false);
  const [cur, setCur] = useState<Guide>(GUIDES[0]);
  const [url, setUrl] = useState('');
  const [st, setSt] = useState('');
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);
  const vid = useRef<HTMLVideoElement>(null);

  const load = useCallback(async () => {
    const { data, error } = await db.storage.from('guides').list('', { limit: 100 });
    if (error) { if (/not found|bucket/i.test(error.message)) setMissing(true); else setSt(error.message); setHave(new Set()); return; }
    setMissing(false);
    setHave(new Set((data || []).map((f) => f.name)));
  }, [db]);
  useEffect(() => { load(); }, [load]);

  // 選んだガイドの動画（1時間有効の署名つきURL）
  useEffect(() => {
    setUrl(''); setAt(0);
    if (!have?.has(guidePath(cur))) return;
    db.storage.from('guides').createSignedUrl(guidePath(cur), 3600).then(({ data }) => setUrl(data?.signedUrl || ''));
  }, [cur, have, db]);

  const setup = async () => {
    setSt(tt('Setting up…', '準備中…'));
    const { data } = await db.auth.getSession();
    const r = await fetch('/api/admin/setup-events', { method: 'POST', headers: { authorization: `Bearer ${data.session?.access_token || ''}` } });
    const j = await r.json().catch(() => ({}));
    if (r.ok) { setSt(tt('Ready — add the videos below', '準備できました — 下で動画を追加してください')); setTimeout(load, 800); }
    else setSt(tt('Automatic setup failed: ', '自動セットアップに失敗しました：') + (j.error || r.status) + tt(' — copy the setup code and run it in Supabase.', ' — セットアップのコードを Supabase の SQL エディタで実行してください。'));
  };

  // 動画をまとめて選ぶ → ファイル名でどのガイドか判断して上げる
  const upload = async (files: FileList | null, only?: Guide) => {
    if (!files?.length) return;
    setBusy(true);
    let n = 0;
    const skipped: string[] = [];
    for (const f of Array.from(files)) {
      const g = only || GUIDES.find((x) => x.file.test(f.name));
      if (!g) { skipped.push(f.name); continue; }
      if (f.size > 50 * 1024 * 1024) { skipped.push(`${f.name} (> 50 MB)`); continue; }
      setSt(tt(`Uploading ${f.name}…`, `${f.name} をアップロード中…`));
      const { error } = await db.storage.from('guides').upload(guidePath(g), f, { contentType: 'video/mp4', upsert: true, cacheControl: '3600' });
      if (error) { setSt(tt('Error: ', 'エラー：') + error.message); setBusy(false); return; }
      n++;
    }
    setBusy(false);
    setSt(tt(`${n} video(s) added`, `${n} 本の動画を追加しました`) + (skipped.length ? tt(` · not matched: ${skipped.join(', ')}`, ` ・ 対応するガイドがなかったもの：${skipped.join('、')}`) : ''));
    load();
  };

  const jump = (s: number) => { const v = vid.current; if (!v) return; v.currentTime = s; v.play().catch(() => {}); };
  const chapterNow = cur.chapters.reduce((k, c, i) => (at >= c[0] ? i : k), 0);

  return (
    <div className="gd">
      {missing ? (
        <div className="sec">
          <p>{tt('One-time setup is needed to keep the guide videos (private, admins only).', 'ガイド動画を置く場所（非公開・管理者だけ）を、最初の1回だけ準備します。')}</p>
          <div className="row" style={{ justifyContent: 'flex-start' }}>
            <button type="button" className="btn primary" onClick={setup}>{tt('Prepare (once)', '準備する（1回だけ）')}</button>
            <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(GUIDES_SQL); setSt(tt('Setup code copied', 'セットアップのコードをコピーしました')); } catch { setSt(tt('Could not copy', 'コピーできませんでした')); } }}>{tt('Copy setup code', 'セットアップのコードをコピー')}</button>
          </div>
        </div>
      ) : (
        <div className="gd-wrap">
          <nav className="gd-list" aria-label={tt('Guides', 'ガイド')}>
            {GUIDES.map((g) => (
              <button key={g.id} type="button" aria-pressed={cur.id === g.id} onClick={() => setCur(g)}>
                <i>{g.no}</i>
                <b>{g.title}</b>
                <span>{g.tool} · {g.min.toFixed(0)} {tt('min', '分')}{have && !have.has(guidePath(g)) ? tt(' · no video yet', ' ・ 動画未登録') : ''}</span>
              </button>
            ))}
            <label className={'btn gd-bulk' + (busy ? ' is-busy' : '')}>
              {tt('Add videos (select all .mp4 at once)', '動画を追加（.mp4 をまとめて選べます）')}
              <input type="file" accept="video/mp4" multiple hidden disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
            </label>
          </nav>

          <section className="gd-main">
            <h3>{cur.no} · {cur.title}</h3>
            <p className="gd-sub">{cur.sub}</p>
            {url ? (
              <video ref={vid} key={url} src={url} controls playsInline preload="metadata" onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} />
            ) : (
              <div className="gd-empty">
                {have === null ? tt('Loading…', '読み込み中…') : have.has(guidePath(cur)) ? tt('Loading…', '読み込み中…') : (
                  <>
                    <p>{tt('This video has not been added yet.', 'この動画はまだ登録されていません。')}</p>
                    <label className="btn primary">
                      {tt('Choose the .mp4 for this guide', 'このガイドの .mp4 を選ぶ')}
                      <input type="file" accept="video/mp4" hidden disabled={busy} onChange={(e) => { upload(e.target.files, cur); e.target.value = ''; }} />
                    </label>
                  </>
                )}
              </div>
            )}
            <ol className="gd-ch">
              {cur.chapters.map(([s, l], i) => (
                <li key={s}>
                  <button type="button" disabled={!url} aria-current={url && i === chapterNow ? 'step' : undefined} onClick={() => jump(s)}>
                    <span>{mmss(s)}</span>{l}
                  </button>
                </li>
              ))}
            </ol>
            {cur.kit && <p className="gd-kit"><a className="btn" href={cur.kit.href} download>{tt('Download: ', 'ダウンロード：')}{cur.kit.label}</a></p>}
            {have && have.has(guidePath(cur)) && (
              <p className="gd-kit">
                <label className="chip">{tt('Replace this video', 'この動画を差し替える')}<input type="file" accept="video/mp4" hidden disabled={busy} onChange={(e) => { upload(e.target.files, cur); e.target.value = ''; }} /></label>
              </p>
            )}
          </section>
        </div>
      )}
      {st && <p className="status">{st}</p>}
    </div>
  );
}
