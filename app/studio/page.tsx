'use client';
// 試作アプリ：写真から3D／ゴーストマネキン。ログイン不要・写真はこの端末の中だけで処理（どこにも送らない）。
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import GhostMannequin from '@/components/GhostMannequin';
import { LangToggle, tt, useLang } from '@/components/Lang';

const PatternLab = dynamic(() => import('@/components/PatternLab'), { ssr: false, loading: () => <p className="status">…</p> });
const GraphicStudio = dynamic(() => import('@/components/GraphicStudio'), { ssr: false, loading: () => <p className="status">…</p> });
const PhotoStudio = dynamic(() => import('@/components/PhotoStudio'), { ssr: false, loading: () => <p className="status">…</p> });
const AIImport = dynamic(() => import('@/components/AIImport'), { ssr: false, loading: () => <p className="status">…</p> });
const SmartScan = dynamic(() => import('@/components/SmartScan'), { ssr: false, loading: () => <p className="status">…</p> });
const MockupStudio = dynamic(() => import('@/components/MockupStudio'), { ssr: false, loading: () => <p className="status">…</p> });
const PhotoTo3D = dynamic(() => import('@/components/PhotoTo3D'), { ssr: false, loading: () => <p className="status">…</p> });
const ScanClean = dynamic(() => import('@/components/ScanClean'), { ssr: false, loading: () => <p className="status">…</p> });

type Mode = 'mock' | 'scan' | 'clean' | 'pattern' | 'graphic' | 'photo' | 'ai' | '3d' | 'ghost';

export default function Studio() {
  useLang();
  const [mode, setMode] = useState<Mode>('scan');
  // #mock で開くとモックアップ（スマートスキャンの「モックアップで編集」から）
  useEffect(() => { const h = () => { if (location.hash === '#mock') setMode('mock'); else if (location.hash === '#pattern') setMode('pattern'); else if (location.hash === '#scan') setMode('scan'); }; h(); addEventListener('hashchange', h); return () => removeEventListener('hashchange', h); }, []);
  return (
    <main className="adm studio">
      <header className="studio-hd">
        <p className="studio-logo notranslate" translate="no">GALLERY CRYPTO <span>STUDIO</span></p>
        <LangToggle />
      </header>
      <p className="studio-lead">{tt(
        'A test version. Photos are processed on this device. Only “Make 3D with AI” (Photo to 3D tab) sends the cut-out garment image to the 3D AI. Save results with the download buttons.',
        '試作版です。写真はこの端末の中で処理します。「写真から3D」タブの「AIで3Dをつくる」を押したときだけ、切り抜いた服の画像を3D AIに送ります。できたものはダウンロードボタンで保存してください。',
      )}</p>
      <div className="adm-tabs">
        <button aria-pressed={mode === 'scan'} onClick={() => setMode('scan')}>{tt('Smart scan', 'スマートスキャン')}</button>
        <button aria-pressed={mode === 'clean'} onClick={() => setMode('clean')}>{tt('Scan clean-up', 'スキャン整形')}</button>
        <button aria-pressed={mode === 'mock'} onClick={() => setMode('mock')}>{tt('Mockup', 'モックアップ')}</button>
        <button aria-pressed={mode === 'pattern'} onClick={() => setMode('pattern')}>{tt('Pattern maker', 'パターン')}</button>
        <button aria-pressed={mode === 'graphic'} onClick={() => setMode('graphic')}>{tt('Graphic studio', 'グラフィック')}</button>
        <button aria-pressed={mode === 'photo'} onClick={() => setMode('photo')}>{tt('Photo studio', 'フォトスタジオ')}</button>
        <button aria-pressed={mode === 'ai'} onClick={() => setMode('ai')}>{tt('AI import', 'AI取り込み')}</button>
        <button aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>{tt('Photo to 3D', '写真から3D')}</button>
        <button aria-pressed={mode === 'ghost'} onClick={() => setMode('ghost')}>{tt('Ghost mannequin', 'ゴーストマネキン')}</button>
      </div>
      {mode === 'clean' ? (
        <div className="sec">
          <h4>{tt('Scan clean-up — scan file → GLB for the site', 'スキャン整形 ― スキャンファイル → サイト用 GLB')}</h4>
          <ScanClean />
        </div>
      ) : mode === 'mock' ? (
        <MockupStudio />
      ) : mode === 'scan' ? (
        <SmartScan />
      ) : mode === 'pattern' ? (
        <div className="sec">
          <h4>{tt('Pattern lab — measure, draft, sew in 3D', 'パターンラボ ― 採寸・型紙・3D縫製')}</h4>
          <PatternLab />
        </div>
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
      ) : mode === 'ai' ? (
        <div className="sec">
          <h4>{tt('AI import', 'AI取り込み')}</h4>
          <AIImport />
        </div>
      ) : mode === '3d' ? (
        <div className="sec">
          <h4>{tt('Photo to 3D', '写真から3D')}</h4>
          <PhotoTo3D />
        </div>
      ) : (
        <GhostMannequin />
      )}
    </main>
  );
}
