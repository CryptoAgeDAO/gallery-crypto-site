'use client';
// 作品の3Dモデル（CLO 3D などから書き出した .glb）を、360度回して見るためのビューア
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useLang } from './Lang';

export type ModelInfo = { meshes: number; triangles: number; textures: number; size: [number, number, number] };
export type Light = 'studio' | 'day' | 'gallery';
// 外から使う：SNS 用の静止画と、一周回る動画
export type ViewerApi = {
  stills: (px: number) => Promise<Blob>; // 正面・斜め・横・後ろの 4 方向を 1 枚に
  turntable: (sec: number, px: number, onP?: (p: number) => void) => Promise<Blob>; // 一周の動画（mp4 か webm）
};

type Props = {
  src: string; // 公開URL、または blob: URL（アップロード前の確認）
  compact?: boolean;
  onInfo?: (i: ModelInfo) => void;
  onError?: (m: string) => void;
  onApi?: (a: ViewerApi) => void;
};

export default function ModelViewer({ src, compact, onInfo, onError, onApi }: Props) {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const api = useRef<{ reset: () => void; spin: (v: boolean) => void; light: (k: Light) => void; measure: (v: boolean) => void } | null>(null);
  const [pct, setPct] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const [spin, setSpin] = useState(true);
  const [light, setLight] = useState<Light>('studio');
  const dark = light === 'gallery';
  const [meas, setMeas] = useState(false);
  const [full, setFull] = useState(false);
  const [dims, setDims] = useState<[number, number, number] | null>(null);
  const [ar, setAr] = useState<'' | 'ios' | 'android'>('');
  const [arBusy, setArBusy] = useState(false);
  const modelRef = useRef<THREE.Object3D | null>(null);
  const cb = useRef({ onInfo, onError, onApi });
  cb.current = { onInfo, onError, onApi };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setState('loading');
    setPct(0);
    let alive = true;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgLight = new THREE.Color('#EFEDE8');
    const bgDark = new THREE.Color('#131211');
    scene.background = bgLight;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.8;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 100);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.6;

    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 6;
    key.shadow.bias = -0.0004;
    const rim = new THREE.DirectionalLight(0xfff1e2, 1.1);
    const fill = new THREE.DirectionalLight(0xe8eeff, 0.4);
    scene.add(key, rim, fill, new THREE.HemisphereLight(0xffffff, 0x7d776c, 0.3));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.18 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    let home = { pos: new THREE.Vector3(0, 1, 3), target: new THREE.Vector3() };
    const resize = () => {
      const w = el.clientWidth || 300;
      const h = el.clientHeight || 300;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const ink = new THREE.LineBasicMaterial({ color: 0x1a1917, depthTest: false, transparent: true, opacity: 0.85 });
    const msize = new THREE.Vector3(1, 1, 1);
    const measure = new THREE.Group();
    measure.visible = false;
    scene.add(measure);
    let model: THREE.Object3D | null = null;
    const loader = new GLTFLoader();
    loader.load(
      src,
      (gltf) => {
        if (!alive) return;
        model = gltf.scene;
        let meshes = 0, triangles = 0;
        const tex = new Set<THREE.Texture>();
        model.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          meshes++;
          m.castShadow = true;
          m.receiveShadow = true;
          const g = m.geometry as THREE.BufferGeometry;
          triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
          const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
          mats.forEach((mm) => {
            // 服の布は裏も見えるように（CLO の書き出しは片面のことが多い）
            mm.side = THREE.DoubleSide;
            ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((k) => {
              const tx = (mm as unknown as Record<string, THREE.Texture | null>)[k];
              if (tx) { tex.add(tx); tx.anisotropy = renderer.capabilities.getMaxAnisotropy(); }
            });
          });
        });
        // 大きさと位置をそろえる（足元を床に、中心を原点に）
        const b = new THREE.Box3().setFromObject(model);
        const size = b.getSize(new THREE.Vector3());
        const center = b.getCenter(new THREE.Vector3());
        model.position.sub(new THREE.Vector3(center.x, b.min.y, center.z));
        scene.add(model);
        modelRef.current = model;
        setDims([size.x * 100, size.y * 100, size.z * 100]);
        const r = Math.max(size.x, size.y, size.z) || 1;
        floor.scale.setScalar(r * 6);
        const target = new THREE.Vector3(0, size.y * 0.5, 0);
        // 縦・横どちらにも収まる距離（回したときに袖が切れないよう、幅は奥行きも含めた最大値で測る）
        const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
        const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
        const wide = Math.max(size.x, size.z);
        const dist = Math.max(size.y / 2 / Math.tan(vHalf), wide / 2 / Math.tan(hHalf)) * 1.3 + wide / 2;
        home = { pos: new THREE.Vector3(dist * 0.35, size.y * 0.6, dist), target };
        camera.near = r / 200;
        camera.far = r * 50;
        camera.updateProjectionMatrix();
        camera.position.copy(home.pos);
        controls.target.copy(target);
        controls.minDistance = r * 0.4;
        controls.maxDistance = r * 6;
        key.position.set(r * 1.5, r * 3, r * 2);
        Object.assign(key.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.1, far: r * 10 });
        key.shadow.camera.updateProjectionMatrix();
        rim.position.set(-r * 2, r * 1.5, -r * 2);
        fill.position.set(-r * 2, r * 0.5, r * 2);
        controls.update();
        // 寸法線（幅・高さ）
        measure.clear();
        ink.color.setHex(scene.background === bgDark ? 0xe8e4dc : 0x1a1917);
        msize.copy(size);
        const zf = size.z / 2 + r * 0.04, yW = size.y * 0.72, xH = size.x / 2 + r * 0.05, tk = r * 0.02;
        const seg = (pts: number[][]) => { const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))); const l = new THREE.LineSegments(g, ink); l.renderOrder = 10; measure.add(l); };
        seg([[-size.x / 2, yW, zf], [size.x / 2, yW, zf], [-size.x / 2, yW - tk, zf], [-size.x / 2, yW + tk, zf], [size.x / 2, yW - tk, zf], [size.x / 2, yW + tk, zf]]);
        seg([[xH, 0, zf], [xH, size.y, zf], [xH - tk, 0, zf], [xH + tk, 0, zf], [xH - tk, size.y, zf], [xH + tk, size.y, zf]]);
        const tag = (txt: string, at: number[]) => {
          const c = document.createElement('canvas'); c.width = 256; c.height = 72;
          const x = c.getContext('2d')!; x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(0, 0, 256, 72); x.fillStyle = '#1a1917'; x.font = '600 34px ui-monospace, Menlo, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 38);
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
          sp.scale.set(r * 0.15, r * 0.042, 1); sp.position.set(at[0], at[1], at[2]); sp.renderOrder = 11; measure.add(sp);
        };
        tag(`${Math.round(size.x * 100)} cm`, [0, yW + r * 0.05, zf]);
        tag(`${Math.round(size.y * 100)} cm`, [xH, size.y / 2, zf]);
        setState('ready');
        cb.current.onInfo?.({ meshes, triangles: Math.round(triangles), textures: tex.size, size: [size.x, size.y, size.z] });
      },
      (e) => {
        if (e.total) setPct(Math.round((e.loaded / e.total) * 100));
      },
      (err) => {
        if (!alive) return;
        const m = (err as Error)?.message || String(err);
        setMsg(m);
        setState('error');
        cb.current.onError?.(m);
      },
    );

    // 触ったら自動回転を止める
    const stop = () => { controls.autoRotate = false; setSpin(false); };
    renderer.domElement.addEventListener('pointerdown', stop);

    api.current = {
      reset: () => { camera.position.copy(home.pos); controls.target.copy(home.target); controls.update(); },
      spin: (v) => { controls.autoRotate = v; },
      // 照明：スタジオ（明るい）・自然光（窓からの暖かい光）・ギャラリー（暗い部屋にスポット）
      light: (k) => {
        const L = {
          studio: { bg: bgLight, env: 0.8, key: 1.8, kc: 0xffffff, rim: 1.1, fill: 0.4, fl: 0.18, exp: 1.0 },
          day: { bg: new THREE.Color('#F3EEE4'), env: 1.05, key: 2.4, kc: 0xfff0d8, rim: 0.5, fill: 0.55, fl: 0.24, exp: 1.08 },
          gallery: { bg: bgDark, env: 0.25, key: 3.2, kc: 0xfff4e6, rim: 1.6, fill: 0.08, fl: 0.45, exp: 1.0 },
        }[k];
        scene.background = L.bg; scene.environmentIntensity = L.env;
        key.intensity = L.key; key.color.setHex(L.kc); rim.intensity = L.rim; fill.intensity = L.fill;
        (floor.material as THREE.ShadowMaterial).opacity = L.fl; renderer.toneMappingExposure = L.exp;
        ink.color.setHex(k === 'gallery' ? 0xe8e4dc : 0x1a1917);
      },
      measure: (v) => { measure.visible = v; },
    };
    // 書き出し用：カメラを決めた角度に置いて描く
    // 正方形に収まる距離で、少し上から
    const shoot = (deg: number, px: number) => {
      const t = home.target, v = THREE.MathUtils.degToRad(camera.fov / 2), wide = Math.max(msize.x, msize.z);
      const flat = Math.max(msize.y / 2, wide / 2) / Math.tan(v) * 1.18 + wide / 2, a = THREE.MathUtils.degToRad(deg);
      camera.position.set(t.x + Math.sin(a) * flat, t.y + msize.y * 0.12, t.z + Math.cos(a) * flat);
      camera.lookAt(t);
      renderer.setSize(px, px, false); camera.aspect = 1; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const restore = () => { busy = false; resize(); camera.position.copy(home.pos); controls.target.copy(home.target); controls.update(); };
    let busy = false;
    cb.current.onApi?.({
      stills: async (px) => {
        busy = true;
        const out = document.createElement('canvas'); out.width = out.height = px * 2;
        const x = out.getContext('2d')!;
        [0, 35, 90, 180].forEach((deg, i) => { shoot(deg, px); x.drawImage(renderer.domElement, (i % 2) * px, Math.floor(i / 2) * px, px, px); });
        restore();
        return await new Promise<Blob>((res) => out.toBlob((b) => res(b!), 'image/jpeg', 0.92));
      },
      turntable: async (sec, px, onP) => {
        busy = true;
        const cv = renderer.domElement;
        const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));
        if (!type) { restore(); throw new Error('This browser cannot record video.'); }
        const stream = cv.captureStream(30);
        const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
        const done = new Promise<Blob>((res) => { rec.onstop = () => res(new Blob(chunks, { type: type.split(';')[0] })); });
        rec.start();
        const t0 = performance.now();
        await new Promise<void>((res) => {
          const step = () => {
            const p = Math.min(1, (performance.now() - t0) / (sec * 1000));
            shoot(p * 360, px); onP?.(p);
            if (p < 1) requestAnimationFrame(step); else res();
          };
          step();
        });
        rec.stop(); stream.getTracks().forEach((tr) => tr.stop());
        restore();
        return done;
      },
    });

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (busy) return; // 書き出し中は、書き出し側が描く
      controls.update();
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', stop);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.MeshStandardMaterial[];
        mats.forEach((mm) => { mm.map?.dispose(); mm.normalMap?.dispose(); mm.roughnessMap?.dispose(); mm.dispose(); });
      });
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      api.current = null;
    };
  }, [src]);

  // AR：iPhone / iPad は Quick Look（その場で USDZ に変換）、Android は Scene Viewer（公開URLの .glb）。どちらも実寸で置ける
  useEffect(() => {
    const a = document.createElement('a');
    const ios = !!a.relList?.supports?.('ar');
    if (ios) setAr('ios');
    else if (/Android/i.test(navigator.userAgent) && /^https:/.test(src)) setAr('android');
    else setAr('');
  }, [src]);

  const openAR = async () => {
    if (ar === 'android') {
      const page = location.href.split('#')[0];
      location.href = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(src)}&mode=ar_preferred&resizable=false#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(page)};end;`;
      return;
    }
    const m = modelRef.current; if (!m || arBusy) return;
    setArBusy(true);
    try {
      const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js');
      const data = await new USDZExporter().parseAsync(m, { quickLookCompatible: true });
      const url = URL.createObjectURL(new Blob([data], { type: 'model/vnd.usdz+zip' }));
      const a = document.createElement('a');
      a.rel = 'ar'; a.href = url + '#allowsContentScaling=0';
      a.appendChild(document.createElement('img')); // Quick Look は中に画像が必要
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setArBusy(false);
    }
  };

  // 全画面（iPhone の Safari でも使えるよう、CSS で画面いっぱいにする）
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    document.documentElement.classList.add('mv-lock');
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); document.documentElement.classList.remove('mv-lock'); };
  }, [full]);

  return (
    <div className={'mv' + (compact ? ' mv-compact' : '') + (dark ? ' mv-dark' : '') + (full ? ' mv-full' : '')}>
      <div className="mv-stage" ref={box} />
      {state === 'loading' && <p className="mv-busy">{t('Loading the 3D model…', '3Dモデルを読み込み中…')} {pct ? `${pct}%` : ''}</p>}
      {state === 'error' && (
        <p className="mv-busy">
          {t('Could not open this 3D file.', 'この3Dファイルを開けませんでした。')}
          <br />
          <small>{msg}</small>
        </p>
      )}
      {state === 'ready' && (
        <div className="mv-bar">
          <button type="button" aria-pressed={spin} onClick={() => { const v = !spin; setSpin(v); api.current?.spin(v); }}>
            {spin ? t('Pause', '停止') : t('Rotate', '回転')}
          </button>
          <button type="button" onClick={() => api.current?.reset()}>{t('Reset', 'リセット')}</button>
          <button type="button" title={t('Lighting', '照明')} onClick={() => { const k: Light = light === 'studio' ? 'day' : light === 'day' ? 'gallery' : 'studio'; setLight(k); api.current?.light(k); }}>
            {light === 'studio' ? t('Light: studio', '照明：スタジオ') : light === 'day' ? t('Light: daylight', '照明：自然光') : t('Light: gallery', '照明：ギャラリー')}
          </button>
          <button type="button" aria-pressed={meas} onClick={() => { const v = !meas; setMeas(v); api.current?.measure(v); }}>{t('Measure', '寸法線')}</button>
          <button type="button" aria-pressed={full} onClick={() => setFull(!full)}>{full ? t('Close', '閉じる') : t('Full screen', '全画面')}</button>
          {ar && (
            <button type="button" className="mv-ar" disabled={arBusy} onClick={openAR}>
              {arBusy ? t('Preparing AR…', 'AR を準備中…') : t('View in your room (AR)', 'AR で部屋に置く')}
            </button>
          )}
          <span className="mv-hint">{t('Drag to turn · pinch to zoom', 'ドラッグで回転・ピンチで拡大')}</span>
        </div>
      )}
      {state === 'ready' && dims && (
        <p className="mv-dims" title={t('Measured on the 3D model', '3Dモデルで測った大きさ')}>
          {t('W', '幅')} {Math.round(dims[0])} × {t('H', '高さ')} {Math.round(dims[1])} × {t('D', '奥行')} {Math.round(dims[2])} cm
        </p>
      )}
    </div>
  );
}
