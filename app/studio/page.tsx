'use client';
// 試作アプリ：モックアップ／グラフィック／フォトスタジオ／ゴーストマネキン。ログイン不要・写真はこの端末の中だけで処理（どこにも送らない）。
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import GhostMannequin from '@/components/GhostMannequin';
import { LangToggle, tt, useLang } from '@/components/Lang';

const GraphicStudio = dynamic(() => import('@/components/GraphicStudio'), { ssr: false, loading: () => <p className="status">…</p> });
const PhotoStudio = dynamic(() => import('@/components/PhotoStudio'), { ssr: false, loading: () => <p className="status">…</p> });
const MockupStudio = dynamic(() => import('@/components/MockupStudio'), { ssr: false, loading: () => <p className="status">…</p> });

type Mode = 'mock' | 'graphic' | 'photo' | 'ghost';

export default function Studio() {
  useLang();
  const [mode, setMode] = useState<Mode>('mock');
  // #mock で開くとモックアップ（スマートスキャンの「モックアップで編集」から）
  useEffect(() => { const h = () => { if (location.hash === '#mock') setMode('mock'); }; h(); addEventListener('hashchange', h); return () => removeEventListener('hashchange', h); }, []);
  return (
    <main className="adm studio">
      <header className="studio-hd">
        <p className="studio-logo notranslate" translate="no">GALLERY CRYPTO <span>STUDIO</span></p>
        <LangToggle />
      </header>
      <p className="studio-lead">{tt(
        'A test version. Photos are processed on this device. Save results with the download buttons. 3D for a piece is made in the admin, on the piece itself.',
        '試作版です。写真はこの端末の中で処理します。できたものはダウンロードボタンで保存してください。作品の3Dは、管理画面の作品の3D欄でつくります。',
      )}</p>
      <div className="adm-tabs">
        <button aria-pressed={mode === 'mock'} onClick={() => setMode('mock')}>{tt('Mockup', 'モックアップ')}</button>
        <button aria-pressed={mode === 'graphic'} onClick={() => setMode('graphic')}>{tt('Graphic studio', 'グラフィック')}</button>
        <button aria-pressed={mode === 'photo'} onClick={() => setMode('photo')}>{tt('Photo studio', 'フォトスタジオ')}</button>
        <button aria-pressed={mode === 'ghost'} onClick={() => setMode('ghost')}>{tt('Ghost mannequin', 'ゴーストマネキン')}</button>
      </div>
      {mode === 'mock' ? (
        <MockupStudio />
      ) : mode === 'graphic' ? (
        <div className="sec">
          <h4>{tt('Graphic studio', 'グラフィックスタジオ')}</h4>
          <GraphicStudio />
        </div>
      ) : mode === 'photo' ? (
        <div className="sec">
          <h4>{tt('Photo studio', 'フォトスタジオ')}</h4>
          <PhotoStudio />
        </div>
      ) : (
        <GhostMannequin />
      )}
    </main>
  );
}
