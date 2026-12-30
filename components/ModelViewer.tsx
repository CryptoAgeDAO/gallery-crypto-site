'use client';
import { useT } from '@/components/LangContext';
import { createElement, useEffect, useState } from 'react';

// Served from this site (no outside CDN), with the Draco decoder the kit's compressed models need.
const SRC = '/vendor/model-viewer-3.5.0.min.js';
const DRACO = '/vendor/draco/';

// Google's <model-viewer>: drag to turn the piece, pinch to zoom, and on iPhone
// "View in your space" opens the USDZ in AR Quick Look.
export default function ModelViewer({ glb, usdz, poster, title }: { glb: string; usdz: string | null; poster: string | null; title: string }) {
  const t = useT();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const configure = () => {
      const MV = customElements.get('model-viewer') as unknown as { dracoDecoderLocation: string } | undefined;
      if (MV) MV.dracoDecoderLocation = DRACO;
      setReady(true);
    };
    if (customElements.get('model-viewer')) { configure(); return; }
    let s = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (!s) {
      s = document.createElement('script');
      s.type = 'module';
      s.src = SRC;
      document.head.appendChild(s);
    }
    customElements.whenDefined('model-viewer').then(configure);
  }, []);
  return (
    <div className="mv">
      {ready && createElement(
        'model-viewer',
        {
          src: glb,
          ...(usdz ? { 'ios-src': usdz } : {}),
          ...(poster ? { poster } : {}),
          alt: `3D model of ${title}`,
          'camera-controls': '',
          'auto-rotate': '',
          'auto-rotate-delay': '1500',
          'rotation-per-second': '18deg',
          'interaction-prompt': 'none',
          'touch-action': 'pan-y',
          'shadow-intensity': '0.9',
          'shadow-softness': '0.8',
          exposure: '1.05',
          'environment-image': 'neutral',
          ar: '',
          'ar-modes': 'webxr scene-viewer quick-look',
          style: { width: '100%', height: '100%', background: 'transparent', '--poster-color': 'transparent' },
        },
        createElement('button', { slot: 'ar-button', className: 'mv-ar' }, t("View in your space")),
      )}
      {!ready && poster && <img src={poster} alt="" className="mv-poster" />}
      <span className="mv-hint">{t("3D · drag to turn")}</span>
    </div>
  );
}
