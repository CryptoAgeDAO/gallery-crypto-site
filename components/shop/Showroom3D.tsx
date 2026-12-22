'use client';
// ショールーム（2026.12 作り直し）：白いギャラリーの回廊に、売り場ごとの「区画（ベイ）」が横に並ぶ。
// 区画は細い白い仕切りで分かれ、奥の壁に小さな見出し。手前の通路を横に移動して、区画から区画へ。
// 陳列（DP）は、回る台・壁の面出し・アーカイブの壁（記録番号つきのラベル）・ガラスの小箱など。
// どの商品にも、番号と価格の小さなラベルが付く。マウスを重ねると少し持ち上がり、押すと近づいて詳細が出る。
// 中央の台のスキャンは、この端末に保存した .glb を立体のまま。管理画面で置いた 3D オブジェクトも読み込む。
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildPillow as buildGarment } from '../pillow3d';
import { layerOf, bboxOf } from './garmentLayer';
import { isPhone } from '@/lib/device';
import { loadImage } from '@/lib/imgQueue';
import { getModel } from '@/lib/modelStore';
import type { GalleryApi, GState } from './Gallery3D';

export type DP = 'forms' | 'scan' | 'wall' | 'outer' | 'table' | 'rack' | 'back' | 'caps' | 'case' | 'art';
export type SPiece = { id: string; title: string; code?: string; price?: string; glbUrl?: string; kind: 'garment' | 'cap' | 'art'; tex: string; back?: string; heightM?: number; glbKey?: string };
export type Style = 'gallery' | 'atelier' | 'industrial';
export type SRoom = { key: string; dp: DP; pieces: SPiece[]; title?: string; style?: Style };
export type SProp = { id: string; url: string; room: string; dx: number; dz: number; ry: number; h: number };

const BAY = 11, H = 4.6, BACK = -3.2, FRONT = 8.2, PART = 0.9; // 区画の幅・天井・奥の壁・手前の壁・仕切りの手前端
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
let SMALL_TEX = false;
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, rep?: [number, number]) {
  if (SMALL_TEX && Math.max(w, h) >= 1024) { w = Math.round(w / 2); h = Math.round(h / 2); }
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
}
const loadTex = async (src: string): Promise<THREE.Texture | null> => {
  const im = await loadImage(src); if (!im) return null;
  try {
    const max = isPhone() ? 256 : 768, k = Math.min(1, max / Math.max(im.naturalWidth || max, im.naturalHeight || max));
    const c = document.createElement('canvas'); c.width = Math.max(2, Math.round((im.naturalWidth || max) * k)); c.height = Math.max(2, Math.round((im.naturalHeight || max) * k));
    c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  } catch { return null; }
};
const SANS = '"Archivo", "Helvetica Neue", Helvetica, Arial, sans-serif';

export default function Showroom3D({ rooms, props = [], apiRef, onState, onPick, onHover, paused = false }: {
  rooms: SRoom[]; props?: SProp[]; apiRef: React.MutableRefObject<GalleryApi | null>; onState: (s: GState) => void; onPick: (id: string) => void;
  onHover?: (id: string | null, x: number, y: number) => void; paused?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const cb = useRef({ onState, onPick, onHover, paused }); cb.current = { onState, onPick, onHover, paused };

  useEffect(() => {
    const el = host.current; if (!el) return;
    let alive = true;
    const mobile = isPhone(); SMALL_TEX = mobile;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: mobile ? 'default' : 'high-performance' }); }
    catch { cb.current.onState({ room: 0, focus: null, moving: false, ready: true, lost: true }); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.2 : 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (!mobile) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
    el.appendChild(renderer.domElement);
    const report = (m: string) => { try { dispatchEvent(new CustomEvent('gc-3d-error', { detail: m })); } catch { /* 無視 */ } };
    renderer.debug.onShaderError = (gl, prog, vs, fs) => { report('shader: ' + (gl.getProgramInfoLog(prog) || '') + ' ' + (gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || '')); };
    renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); cb.current.onState({ room: 0, focus: null, moving: false, ready: true, lost: true }); });

    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf4f3f1);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
    const camera = new THREE.PerspectiveCamera(mobile ? 56 : 42, 1, 0.05, 300);

    // ---- 材質：白い壁、明るい灰色のコンクリートの床、細いクロームと黒 ----
    const wallM = new THREE.MeshStandardMaterial({ color: 0xf7f6f3, roughness: 0.96 });
    const floorT = canvasTex(1024, 1024, (g, w, h) => {
      g.fillStyle = '#d9d7d2'; g.fillRect(0, 0, w, h);
      let sd = 7; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
      for (let i = 0; i < 26000; i++) { const v = 196 + r() * 40; g.fillStyle = `rgba(${v},${v - 2},${v - 6},${r() * 0.18})`; g.fillRect(r() * w, r() * h, 2, 2); }
      for (let i = 0; i < 60; i++) { const x = r() * w, y = r() * h, rr = 40 + r() * 160, gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(255,255,255,${0.05 + r() * 0.05})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
    }, [8, 4]);
    const floorM = new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.32, metalness: 0.02 });
    const white = new THREE.MeshStandardMaterial({ color: 0xfcfbf9, roughness: 0.55 });
    const black = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.5 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 1, roughness: 0.16 });
    const hSilver = new THREE.MeshStandardMaterial({ color: 0xb9bcc2, roughness: 0.22, metalness: 1 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.02, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
    const glow = (c: number) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
    const shadowT = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const washT = canvasTex(256, 256, (g, w, h) => { const gr = g.createRadialGradient(w / 2, 0, 0, w / 2, 0, h); gr.addColorStop(0, 'rgba(255,248,236,.85)'); gr.addColorStop(0.5, 'rgba(255,248,236,.25)'); gr.addColorStop(1, 'rgba(255,248,236,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = scene) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = !mobile; b.receiveShadow = !mobile; p.add(b); return b; };
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material, p: THREE.Object3D = scene) => { const l = a.distanceTo(b); const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 12), m); c.position.copy(a).lerp(b, 0.5); c.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); c.castShadow = !mobile; p.add(c); return c; };
    const softShadow = (x: number, z: number, w: number, d: number, o = 0.5, p: THREE.Object3D = scene) => { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: shadowT, transparent: true, opacity: o, depthWrite: false })); s.rotation.x = -Math.PI / 2; s.position.set(x, 0.004, z); p.add(s); };

    // ---- 建物：白い回廊。区画は x = i*BAY を中心に横へ並ぶ ----
    const nb = Math.max(1, rooms.length), X0 = -BAY / 2 - 1.5, X1 = (nb - 1) * BAY + BAY / 2 + 1.5, LEN = X1 - X0, CX = (X0 + X1) / 2;
    const obs: { b: [number, number, number, number] }[] = [];
    { const f = new THREE.Mesh(new THREE.PlaneGeometry(LEN, FRONT - BACK), floorM); f.rotation.x = -Math.PI / 2; f.position.set(CX, 0, (FRONT + BACK) / 2); f.receiveShadow = !mobile; scene.add(f);
      (floorM.map as THREE.Texture).repeat.set(LEN / 6, (FRONT - BACK) / 6); }
    box(LEN, H, 0.2, wallM, CX, H / 2, BACK - 0.1).castShadow = false;
    box(LEN, H, 0.2, wallM, CX, H / 2, FRONT + 0.1).castShadow = false;
    box(0.2, H, FRONT - BACK, wallM, X0 - 0.1, H / 2, (FRONT + BACK) / 2).castShadow = false;
    box(0.2, H, FRONT - BACK, wallM, X1 + 0.1, H / 2, (FRONT + BACK) / 2).castShadow = false;
    { const c = new THREE.Mesh(new THREE.PlaneGeometry(LEN, FRONT - BACK), new THREE.MeshStandardMaterial({ color: 0xfbfaf8, roughness: 1 })); c.rotation.x = Math.PI / 2; c.position.set(CX, H, (FRONT + BACK) / 2); scene.add(c); }
    // 幅木の影（壁と床のさかいに、細い黒の線）
    box(LEN, 0.06, 0.02, new THREE.MeshStandardMaterial({ color: 0xdedad3, roughness: 0.9 }), CX, 0.03, BACK + 0.005).castShadow = false;
    for (let i = 0; i < nb; i++) {
      const x = i * BAY;
      // 天井の光の線（区画ごとに2本）と、奥の壁を上から照らす光
      for (const dz of [-1.6, 2.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(BAY * 0.62, 0.02, 0.07), glow(0xfffaf0)); l.position.set(x, H - 0.012, dz); scene.add(l); }
      { const w = new THREE.Mesh(new THREE.PlaneGeometry(BAY * 0.9, H), new THREE.MeshBasicMaterial({ map: washT, transparent: true, opacity: 0.55, depthWrite: false })); w.position.set(x, H / 2, BACK + 0.012); scene.add(w); }
      // 仕切り（区画の右端）
      if (i < nb - 1) { const px = x + BAY / 2; box(0.16, H, PART - BACK, wallM, px, H / 2, (PART + BACK) / 2).castShadow = false; obs.push({ b: [px - 0.08, px + 0.08, BACK, PART] }); }
    }
    // 光：やわらかい全体光と、いまの区画を上から照らす影つきの光（カメラについてくる）
    scene.add(new THREE.HemisphereLight(0xffffff, 0xe7e2da, 0.9));
    const key = new THREE.DirectionalLight(0xfff6ea, 1.5); key.position.set(2, 8, 6); scene.add(key); scene.add(key.target);
    if (!mobile) { key.castShadow = true; key.shadow.mapSize.set(2048, 2048); const s = key.shadow.camera as THREE.OrthographicCamera; s.left = -7; s.right = 7; s.top = 7; s.bottom = -7; s.near = 1; s.far = 30; key.shadow.bias = -0.0004; key.shadow.radius = 4; }
    const fill = new THREE.DirectionalLight(0xffffff, 0.35); fill.position.set(-6, 4, 8); scene.add(fill);

    // ---- 文字の板（区画の見出し・商品のラベル） ----
    const textPlate = (w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, bg?: string) => {
      const t = canvasTex(Math.round(w * 1000), Math.round(h * 1000), (g, W, H2) => { if (bg) { g.fillStyle = bg; g.fillRect(0, 0, W, H2); } else g.clearRect(0, 0, W, H2); draw(g, W, H2); });
      return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: !bg, toneMapped: false }));
    };
    // 商品のラベル：番号（灰）・名前・価格。壁や台の手前に小さく
    const label = (parent: THREE.Object3D, p: SPiece, x: number, y: number, z: number, ry = 0, tilt = 0) => {
      const m = textPlate(0.3, 0.1, (g, W, H2) => {
        g.fillStyle = '#8a8883'; g.font = `500 ${H2 * 0.17}px ${SANS}`; g.fillText((p.code || '').toUpperCase(), W * 0.06, H2 * 0.3);
        g.fillStyle = '#141414'; g.font = `500 ${H2 * 0.21}px ${SANS}`; let tt = p.title; while (g.measureText(tt).width > W * 0.88 && tt.length > 4) tt = tt.slice(0, -2); if (tt !== p.title) tt += '…'; g.fillText(tt, W * 0.06, H2 * 0.58);
        g.fillStyle = '#141414'; g.font = `400 ${H2 * 0.19}px ${SANS}`; g.fillText(p.price || '', W * 0.06, H2 * 0.84);
      }, '#ffffff');
      m.position.set(x, y, z); m.rotation.set(-tilt, ry, 0); m.userData.id = p.id; parent.add(m); hits.push(m);
      return m;
    };
    // ---- 商品を置く ----
    const hits: THREE.Object3D[] = [];
    const spots = new Map<string, { look: THREE.Vector3; pos: THREE.Vector3; room: number }>();
    const stops: { pos: THREE.Vector3; look: THREE.Vector3 }[] = [];
    const spinners: THREE.Object3D[] = [], slowSpin: THREE.Object3D[] = [];
    const swayers: { o: THREE.Object3D; ph: number }[] = [];
    const queue: (() => Promise<void>)[] = [];
    let built3D = 0; const MAX3D = mobile ? 3 : 40;

    // 服：まず平らな絵を出し、順番に立体に置き換える。親の原点が肩の上の中央、高さ h（m）
    // ハンガー：服の中に腕が隠れ、首元から金具が出てレールに掛かる。パンツはクリップ式
    const tube = (pts: THREE.Vector3[], r: number, mat: THREE.Material, seg = 24) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 8, false), mat);
    // ハンガー：白い綿の布でくるんだもの（肩の広い型と、パンツ用のまっすぐな型）＋細い銀の金具
    const clothTex = canvasTex(256, 256, (g, W, H) => {
      g.fillStyle = '#f4f2ed'; g.fillRect(0, 0, W, H);
      let sd = 11; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
      for (let i = 0; i < 70; i++) { const x = r() * W, y = r() * H, l = 20 + r() * 70, a = (r() - 0.5) * 0.6; g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,.06)' : 'rgba(255,255,255,.5)'; g.lineWidth = 1 + r() * 2.5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 8, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
      for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.035})`; g.fillRect(r() * W, r() * H, 1, 1); }
    });
    clothTex.wrapS = clothTex.wrapT = THREE.RepeatWrapping; clothTex.repeat.set(9, 9);
    const hCloth = new THREE.MeshStandardMaterial({ color: 0xffffff, map: clothTex, roughness: 0.96, metalness: 0 });
    const extrude = (sh: THREE.Shape, depth: number, bevel: number) => { const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 18 }); g.translate(0, 0, -depth / 2); return g; };
    const hangerOf = (w: number, clip: boolean, drop: number) => {
      const hg = new THREE.Group();
      const top = clip ? -drop + 0.03 : -drop + 0.014; // 金具の付け根
      // 金具：細い銀。付け根からまっすぐ上がり、レールの上を回って後ろへ
      const hook: THREE.Vector3[] = [V(0, top - 0.01, 0), V(0, -0.025, 0.004), V(0, 0.004, 0.022)];
      for (let t = 0; t <= 1.0001; t += 0.125) { const a = t * Math.PI * 1.15; hook.push(V(0, 0.02 + Math.sin(a) * 0.024, Math.cos(a) * 0.024)); }
      hg.add(tube(hook, 0.0034, hSilver, 40));
      if (clip) {
        // パンツ用：まっすぐな棒を白い布でくるんだ帯。腰の上にかかる
        const bw = Math.max(0.34, w * 1.08), bh = 0.06, sh = new THREE.Shape();
        sh.moveTo(-bw / 2, -bh / 2); sh.lineTo(bw / 2, -bh / 2); sh.lineTo(bw / 2, bh / 2); sh.lineTo(-bw / 2, bh / 2); sh.closePath();
        const m = new THREE.Mesh(extrude(sh, 0.01, 0.005), hCloth); m.position.set(0, top - bh / 2 - 0.004, 0.012); m.castShadow = !mobile; hg.add(m);
      } else {
        // 肩の広いハンガー：中央が山になり、肩先は幅広。布でくるんだ柔らかい角
        const hw = Math.min(0.47, w * 0.98) / 2, s2 = new THREE.Shape();
        s2.moveTo(0, 0);
        s2.quadraticCurveTo(0.03, 0, 0.05, -0.008); s2.quadraticCurveTo(hw * 0.55, -0.04, hw - 0.02, -0.074);
        s2.quadraticCurveTo(hw + 0.004, -0.08, hw, -0.1); s2.quadraticCurveTo(hw - 0.004, -0.114, hw - 0.022, -0.11);
        s2.quadraticCurveTo(hw * 0.55, -0.085, 0.05, -0.056); s2.quadraticCurveTo(0.02, -0.05, 0, -0.05);
        s2.quadraticCurveTo(-0.02, -0.05, -0.05, -0.056); s2.quadraticCurveTo(-hw * 0.55, -0.085, -hw + 0.022, -0.11);
        s2.quadraticCurveTo(-hw + 0.004, -0.114, -hw, -0.1); s2.quadraticCurveTo(-hw - 0.004, -0.08, -hw + 0.02, -0.074);
        s2.quadraticCurveTo(-hw * 0.55, -0.04, -0.05, -0.008); s2.quadraticCurveTo(-0.03, 0, 0, 0);
        const m = new THREE.Mesh(extrude(s2, 0.022, 0.006), hCloth); m.position.set(0, top, -0.032); m.castShadow = !mobile; hg.add(m); // 服の後ろ寄りに（首元の山だけがのぞく）
      }
      return hg;
    };
    const garment = (parent: THREE.Object3D, p: SPiece, h0: number, ri: number, face: THREE.Vector3, dist: number, hanger = true, clip = false) => {
      // 採寸した服は、その実物の高さで（パンツが床に着かないよう上限あり）
      const h = p.heightM ? Math.min(1.25, Math.max(0.2, p.heightM)) : h0;
      const g0 = new THREE.Group(); parent.add(g0);
      const drop = hanger ? 0.1 : 0; // レールから服の上端まで
      const g = new THREE.Group(); g.position.y = -drop + (clip ? 0.035 : 0); g0.add(g); // パンツは布の帯に腰をかける
      const hw0 = clip ? Math.min(0.4, h * 0.36) : Math.max(0.34, Math.min(0.46, h * 0.56));
      const hgr = hanger ? hangerOf(hw0, clip, drop) : null; if (hgr) g0.add(hgr);
      const flat = new THREE.Mesh(new THREE.PlaneGeometry(h * 1.09, h), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.4, roughness: 0.9, side: THREE.DoubleSide }));
      flat.position.y = -h * 0.5 - h * 0.02; flat.userData.id = p.id; g.add(flat); hits.push(flat);
      loadTex(p.tex).then((t) => {
        if (!t || !alive) return; (flat.material as THREE.MeshStandardMaterial).map = t; (flat.material as THREE.MeshStandardMaterial).needsUpdate = true;
        // 絵の余白を除いて、服の上端がハンガーの位置に来るように板の大きさと位置を合わせる
        try {
          const im = t.image as HTMLImageElement | HTMLCanvasElement; const W = 80, H = Math.max(8, Math.round(80 * (im.height / im.width)));
          const c = document.createElement('canvas'); c.width = W; c.height = H; const cg = c.getContext('2d', { willReadFrequently: true })!; cg.drawImage(im, 0, 0, W, H);
          const d = cg.getImageData(0, 0, W, H).data; let y0 = H, y1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 100) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (y1 > y0) { const f0 = y0 / H, f1 = (y1 + 1) / H, PH = h / (f1 - f0), PW = PH * (im.width / im.height); flat.geometry.dispose(); flat.geometry = new THREE.PlaneGeometry(PW, PH); flat.position.y = f0 * PH - PH / 2; }
          // ハンガーの幅を、服の肩幅に合わせる（タンクトップなど肩の細い服で、ハンガーがはみ出さないように）
          if (y1 > y0 && hgr && !clip) {
            const ry = Math.min(H - 1, Math.round(y0 + (y1 - y0) * 0.1)); let l = -1, r = -1; for (let x = 0; x < W; x++) if (d[(ry * W + x) * 4 + 3] > 100) { if (l < 0) l = x; r = x; }
            if (r > l) { const shoulderM = ((r - l + 1) / (y1 - y0 + 1)) * h; hgr.scale.x = Math.max(0.45, Math.min(1, (shoulderM * 0.92) / (hw0 * 0.88))); }
          }
        } catch { /* 無視 */ }
      });
      const look = new THREE.Vector3(); g.updateWorldMatrix(true, false);
      // CLO 3D などで作った作品の3Dがあれば、それをそのまま吊るす（大きさは実物のまま。極端なときだけ h に合わせる）
      if (p.glbUrl) {
        new GLTFLoader().load(p.glbUrl, (gltf) => {
          if (!alive) return;
          const o = gltf.scene, bx = new THREE.Box3().setFromObject(o), sz = bx.getSize(new THREE.Vector3()), c = bx.getCenter(new THREE.Vector3());
          const k = sz.y > 0.25 && sz.y < 1.6 ? 1 : h / Math.max(0.001, sz.y);
          o.scale.setScalar(k); o.position.set(-c.x * k, -bx.max.y * k, -c.z * k);
          o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) { me.userData.id = p.id; me.castShadow = !mobile; hits.push(me); } });
          g.add(o); flat.visible = false;
        }, undefined, () => report('model: ' + p.id));
      } else
      queue.push(async () => {
        if (!alive || built3D >= MAX3D) return;
        const F = await layerOf(p.tex); if (!F || !alive) return;
        const B = p.back ? await layerOf(p.back) : null; if (!bboxOf(F)) return;
        // 吊るした服の薄さで
        const r = buildGarment(F, B, h, 0.42, mobile ? 512 : 1024); if (!r || !alive) return;
        const bx = new THREE.Box3().setFromObject(r.group), c = bx.getCenter(new THREE.Vector3());
        r.group.position.set(-c.x, -bx.max.y, -c.z);
        r.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.userData.id = p.id; m.castShadow = !mobile; hits.push(m); const mm = m.material as THREE.MeshStandardMaterial; if (mm.side === THREE.BackSide) mm.color.setHex(0x8d877e); } });
        g.add(r.group); flat.visible = false; built3D++;
      });
      g.getWorldPosition(look); look.y -= h * 0.5;
      spots.set(p.id, { look: look.clone(), pos: look.clone().add(face.clone().multiplyScalar(dist)).setY(Math.max(1.3, look.y + 0.15)), room: ri });
      return g0;
    };
    // 平らな商品（帽子・小物・アート）：絵の板。少し傾けて影を落とす
    const flatPiece = (parent: THREE.Object3D, p: SPiece, w: number, ri: number, face: THREE.Vector3, dist: number, tilt = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.92), new THREE.MeshStandardMaterial({ transparent: true, alphaTest: 0.35, roughness: 0.7 }));
      m.rotation.x = -tilt; m.position.y = w * 0.46 * Math.cos(tilt); m.userData.id = p.id; m.castShadow = !mobile; parent.add(m); hits.push(m);
      loadTex(p.tex).then((t) => { if (t && alive) { (m.material as THREE.MeshStandardMaterial).map = t; (m.material as THREE.MeshStandardMaterial).needsUpdate = true; } });
      const look = new THREE.Vector3(); m.getWorldPosition(look);
      spots.set(p.id, { look: look.clone(), pos: look.clone().add(face.clone().multiplyScalar(dist)).setY(Math.max(1.2, look.y + 0.35)), room: ri });
      return m;
    };

    // たたんだ服の山（飾り。押せない）。服の絵の胸のあたりを上面に
    const foldStack = (parent: THREE.Object3D, p: SPiece, x: number, y: number, z: number, cnt: number) => {
      loadTex(p.tex).then((t) => {
        if (!t || !alive) return;
        const top = t.clone(); top.repeat.set(0.42, 0.36); top.offset.set(0.29, 0.38); top.needsUpdate = true;
        const side = t.clone(); side.repeat.set(0.02, 0.02); side.offset.set(0.4, 0.14); side.needsUpdate = true;
        const sm = new THREE.MeshStandardMaterial({ map: side, roughness: 0.95 }), tm = new THREE.MeshStandardMaterial({ map: top, roughness: 0.9 });
        for (let i = 0; i < cnt; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.3), i === cnt - 1 ? [sm, sm, tm, sm, sm, sm] : sm); f.position.set(x, y + 0.025 + i * 0.051, z); parent.add(f); }
      });
    };

    // 押したときに近づく位置・マウスで持ち上げる対象
    const lift = new Map<string, THREE.Object3D>();
    const rockers: { o: THREE.Object3D; ph: number }[] = [];
    const grp = (x: number, z: number, ry = 0, y = 0, p: THREE.Object3D = scene) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; p.add(g); return g; };
    const FACE = V(0, 0, 1);
    const scanSlots: { g: THREE.Group; p: SPiece; ri: number }[] = [];
    const spread = (n: number, span: number) => (n <= 1 ? [0] : Array.from({ length: n }, (_, k) => -span / 2 + (k * span) / (n - 1)));
    // 区画の見出し：奥の壁の左上に、番号と名前（小さく、細く）
    const bayTitle = (x: number, n: number, title: string) => {
      const m = textPlate(3.2, 0.5, (g, W, H2) => {
        g.fillStyle = '#9a9893'; g.font = `500 ${H2 * 0.2}px ${SANS}`; g.fillText(String(n).padStart(2, '0'), 0, H2 * 0.3);
        g.fillStyle = '#141414'; g.font = `500 ${H2 * 0.34}px ${SANS}`; g.fillText(title.toUpperCase(), 0, H2 * 0.8);
      });
      m.position.set(x - BAY / 2 + 0.9 + 1.6, 3.85, BACK + 0.02); scene.add(m);
    };


    // ════ 売り場の「しつらえ」：gallery（白・シンプル）／ atelier（白い布・塗り壁・マスキングテープ・トルソー）／ industrial（足場パイプ・コンクリート・マネキン・ロッカー・コピーのポスター） ════
    let RAIL: THREE.Material = chrome;
    const paint = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.82 });
    const galv = new THREE.MeshStandardMaterial({ color: 0xaeb2b6, metalness: 0.85, roughness: 0.42 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0xf6f4ef, roughness: 1, side: THREE.DoubleSide });
    const linenT = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#e6ddcc'; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(120,100,70,${0.05 + Math.random() * 0.05})`; g.fillRect(0, y, w, 1); } for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.06})`; g.fillRect(x, 0, 1, h); } }, [3, 3]);
    const linen = new THREE.MeshStandardMaterial({ map: linenT, roughness: 0.95 });
    const dummyM = new THREE.MeshStandardMaterial({ color: 0xeeece7, roughness: 0.55 });
    const tapeM = new THREE.MeshStandardMaterial({ color: 0xdccca6, roughness: 1 });
    const lockerM = new THREE.MeshStandardMaterial({ color: 0x8c9592, roughness: 0.5, metalness: 0.35 });
    const concreteT = canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#b9b6b0'; g.fillRect(0, 0, w, h);
      let sd = 3; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
      for (let i = 0; i < 30000; i++) { const v = 150 + r() * 80; g.fillStyle = `rgba(${v},${v - 2},${v - 5},${r() * 0.22})`; g.fillRect(r() * w, r() * h, 2, 2); }
      for (let i = 0; i < 40; i++) { const x = r() * w, y = r() * h, rr = 30 + r() * 120, gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, `rgba(90,88,84,${0.06 + r() * 0.06})`); gr.addColorStop(1, 'rgba(90,88,84,0)'); g.fillStyle = gr; g.fillRect(x - rr, y - rr, rr * 2, rr * 2); }
      g.strokeStyle = 'rgba(70,68,64,.28)'; g.lineWidth = 1.5; for (let x = 0; x <= w; x += w / 8) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); // 型枠の目地
      for (let x = w / 16; x < w; x += w / 8) for (const y of [h / 4, (h * 3) / 4]) { g.fillStyle = 'rgba(60,58,55,.4)'; g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill(); } // セパ穴
    });
    const plasterT = canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#f5f3ee'; g.fillRect(0, 0, w, h);
      let sd = 5; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
      for (let i = 0; i < 260; i++) { const x = r() * w, y = r() * h, l = 60 + r() * 220, a = (r() - 0.5) * 0.9; g.strokeStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.025 + r() * 0.04})`; g.lineWidth = 6 + r() * 22; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } // 刷毛の跡
      for (let i = 0; i < 12; i++) { const x = r() * w, y0 = r() * h * 0.6; g.strokeStyle = 'rgba(0,0,0,.035)'; g.lineWidth = 2 + r() * 3; g.beginPath(); g.moveTo(x, y0); g.lineTo(x + (r() - 0.5) * 6, y0 + 40 + r() * 160); g.stroke(); } // 塗料の垂れ
    });
    const finish = (x0: number, style: Style) => {
      if (style === 'gallery') return;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(BAY - 0.2, H), new THREE.MeshStandardMaterial({ map: style === 'industrial' ? concreteT : plasterT, roughness: 0.95 }));
      m.position.set(x0, H / 2, BACK + 0.008); m.receiveShadow = !mobile; scene.add(m);
    };
    // 白い布をかけた台：天板に布、まわりに波打つ裾
    const drape = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, z: number) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
      const top = new THREE.Mesh(new RoundedBoxGeometry(w + 0.04, 0.05, d + 0.04, 3, 0.02), cloth); top.position.y = h; top.castShadow = top.receiveShadow = !mobile; g.add(top);
      const per: [number, number][] = []; const N = 120;
      for (let i = 0; i < N; i++) { const t = i / N, L = 2 * (w + d), q = t * L; let px: number, pz: number; if (q < w) { px = -w / 2 + q; pz = d / 2; } else if (q < w + d) { px = w / 2; pz = d / 2 - (q - w); } else if (q < 2 * w + d) { px = w / 2 - (q - w - d); pz = -d / 2; } else { px = -w / 2; pz = -d / 2 + (q - 2 * w - d); } per.push([px, pz]); }
      const V2 = 10, pos: number[] = [], idx: number[] = [];
      for (let j = 0; j <= V2; j++) { const v = j / V2, y = h - v * (h - 0.01), flare = 0.025 + v * v * 0.09; for (let i = 0; i <= N; i++) { const [px, pz] = per[i % N], len = Math.hypot(px, pz) || 1, f = flare + Math.sin(i * 0.9 + j * 0.2) * 0.018 * v + Math.sin(i * 0.37) * 0.012 * v; pos.push(px + (px / len) * f, y, pz + (pz / len) * f); } }
      for (let j = 0; j < V2; j++) for (let i = 0; i < N; i++) { const a2 = j * (N + 1) + i, b2 = a2 + N + 1; idx.push(a2, b2, a2 + 1, a2 + 1, b2, b2 + 1); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
      const sk = new THREE.Mesh(geo, cloth); sk.castShadow = !mobile; g.add(sk);
      return g;
    };
    // 仕立て用のトルソー（麻の胴体・黒い一本脚・三本の足）。服は胸の前に着せる
    const dressForm = (parent: THREE.Object3D, p: SPiece, ri: number, x: number, z: number, ry: number, base = 0) => {
      const g = grp(x, z, ry, base, parent);
      rod(V(0, 0.02, 0), V(0, 1.02, 0), 0.016, black, g);
      for (let k = 0; k < 3; k++) { const a2 = (k / 3) * Math.PI * 2; rod(V(0, 0.06, 0), V(Math.cos(a2) * 0.28, 0.01, Math.sin(a2) * 0.28), 0.012, black, g); }
      const prof = [[0.0, 0], [0.13, 0.0], [0.15, 0.08], [0.13, 0.2], [0.14, 0.32], [0.17, 0.46], [0.18, 0.54], [0.14, 0.6], [0.06, 0.64], [0.05, 0.7], [0.0, 0.7]].map(([r2, y]) => new THREE.Vector2(r2, y));
      const bust = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), linen); bust.scale.set(0.95, 1, 0.55); bust.position.y = 1.0; bust.castShadow = !mobile; g.add(bust);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshStandardMaterial({ color: 0x6b4b2e, roughness: 0.6 })); knob.position.y = 1.72; g.add(knob);
      const a = grp(0, 0.15, 0, 1.66, g); // 胴体（奥行き ±0.11m）より手前に着せる
      const gm = garment(a, p, 0.8, ri, FACE, 2.4, false); lift.set(p.id, gm);
      return g;
    };
    // 顔のないマネキン（つや消しの白）。服は胸の前に
    const mannequin = (parent: THREE.Object3D, p: SPiece, ri: number, x: number, z: number, ry: number, base: number) => {
      const g = grp(x, z, ry, base, parent);
      const m = dummyM;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 16), m); head.scale.set(0.9, 1.15, 1); head.position.y = 1.74; g.add(head);
      rod(V(0, 1.58, 0), V(0, 1.66, 0), 0.045, m, g);
      const tp = [[0.0, 0], [0.16, 0.0], [0.17, 0.12], [0.14, 0.26], [0.16, 0.4], [0.2, 0.52], [0.19, 0.58], [0.06, 0.62], [0, 0.62]].map(([r2, y]) => new THREE.Vector2(r2, y));
      const torso = new THREE.Mesh(new THREE.LatheGeometry(tp, 24), m); torso.scale.set(1.05, 1, 0.62); torso.position.y = 0.96; torso.castShadow = !mobile; g.add(torso);
      for (const sx of [-1, 1]) { rod(V(sx * 0.09, 0.96, 0), V(sx * 0.1, 0.06, 0.01), 0.055, m, g); const ft = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.24), m); ft.position.set(sx * 0.1, 0.03, 0.06); g.add(ft); rod(V(sx * 0.2, 1.5, 0), V(sx * 0.26, 0.86, 0.04), 0.035, m, g); }
      const a = grp(0, 0.16, 0, 1.56, g); const gm = garment(a, p, 0.78, ri, FACE, 2.5, false); lift.set(p.id, gm);
      return g;
    };
    // 足場のパイプ（亜鉛めっき）と継ぎ手
    const pipe = (a2: THREE.Vector3, b2: THREE.Vector3, p2: THREE.Object3D) => rod(a2, b2, 0.024, galv, p2);
    const clamp = (pt: THREE.Vector3, p2: THREE.Object3D) => box(0.075, 0.075, 0.075, galv, pt.x, pt.y, pt.z, p2);
    // マスキングテープの枠（壁に、少しゆがんで）
    const tapeFrame = (wall2: THREE.Object3D, x: number, y: number, w: number, h: number) => {
      const strip = (cx: number, cy: number, len: number, vert: boolean, rot: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(vert ? 0.045 : len, vert ? len : 0.045), tapeM); m.position.set(cx, cy, 0.006); m.rotation.z = rot; wall2.add(m); };
      const j = () => (Math.random() - 0.5) * 0.02;
      strip(x, y + h / 2, w + 0.12, false, j()); strip(x, y - h / 2, w + 0.1, false, j()); strip(x - w / 2, y, h + 0.12, true, j()); strip(x + w / 2, y, h + 0.1, true, j());
    };
    // 白く塗った古い椅子
    const whiteChair = (parent: THREE.Object3D, x: number, z: number, ry: number) => {
      const g = grp(x, z, ry, 0, parent);
      box(0.44, 0.04, 0.42, paint, 0, 0.46, 0, g);
      for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) box(0.035, 0.46, 0.035, paint, lx, 0.23, lz, g);
      for (const lx of [-0.19, 0.19]) box(0.035, 0.5, 0.035, paint, lx, 0.73, -0.19, g);
      for (const yy of [0.74, 0.9]) box(0.42, 0.05, 0.025, paint, 0, yy, -0.19, g);
    };
    // コピー機で刷ったようなポスター（白黒の粗い網点と太い文字）。どこかの作品の写しではない
    const WORDS = ['ARCHIVE', 'NO. 01', 'TOKYO', 'ON RECORD', 'GALLERY CRYPTO', '1 OF 1', 'PROVENANCE', 'YOUTH', 'NOISE', '2027'];
    const poster = (wall2: THREE.Object3D, x: number, y: number, k: number, w = 0.42, h = 0.6) => {
      const t = canvasTex(420, 600, (g, W2, H2) => {
        let sd = 17 + k * 31; const r = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
        g.fillStyle = '#efeee9'; g.fillRect(0, 0, W2, H2);
        const kind = k % 3;
        if (kind === 0) { for (let yy = 0; yy < H2; yy += 8) for (let xx = 0; xx < W2; xx += 8) { const v = Math.sin(xx * 0.012 + k) * Math.cos(yy * 0.01 - k) * 0.5 + 0.5; g.fillStyle = '#151515'; g.beginPath(); g.arc(xx, yy, 3.6 * v, 0, Math.PI * 2); g.fill(); } }
        if (kind === 1) { g.fillStyle = '#151515'; g.fillRect(0, 0, W2, H2 * 0.62); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(239,238,233,${r() * 0.5})`; g.fillRect(r() * W2, r() * H2 * 0.62, 2, 2); } }
        if (kind === 2) { g.fillStyle = '#151515'; for (let i = 0; i < 7; i++) g.fillRect(0, 40 + i * 70, W2 * (0.3 + r() * 0.7), 26); }
        g.fillStyle = kind === 1 ? '#151515' : '#151515'; g.font = `800 ${W2 * 0.13}px ${SANS}`; const wd = WORDS[k % WORDS.length];
        g.fillText(wd, 18, H2 - 40); g.font = `500 ${W2 * 0.04}px ${SANS}`; g.fillText('GALLERY CRYPTO · TOKYO', 20, H2 - 16);
        for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(r() * W2, r() * H2, 1, 1); } // コピーのざらつき
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 })); m.position.set(x, y, 0.004 + k * 0.0004); m.rotation.z = (((k * 37) % 7) - 3) * 0.006; wall2.add(m);
      for (const [tx, ty] of [[-w / 2 + 0.03, h / 2 - 0.02], [w / 2 - 0.03, h / 2 - 0.02]]) { const tp2 = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.03), tapeM); tp2.position.set(x + tx, y + ty, 0.008 + k * 0.0004); tp2.rotation.z = (k % 2 ? 0.3 : -0.3); wall2.add(tp2); }
    };
    // 特別な陳列。できたときは見る位置を返す。null ならふつうの陳列へ
    const styled = (room: SRoom, ri: number, B: THREE.Group, wall: THREE.Group, x0: number): { look: THREE.Vector3; pos: THREE.Vector3 } | null => {
      const st = room.style || 'gallery', ps = room.pieces, n = ps.length;
      if (st === 'atelier' && room.dp === 'forms') { // トルソーを白い布の台に
        const xs = spread(n, Math.min(6, 2.4 * (n - 1)));
        ps.forEach((p, k) => { const h0 = k % 2 ? 0.32 : 0.18; drape(B, 1.1, h0, 1.0, xs[k], -1.0 - (k % 2) * 0.3); dressForm(B, p, ri, xs[k], -1.0 - (k % 2) * 0.3, (k - (n - 1) / 2) * -0.18, h0 + 0.025); label(B, p, xs[k] + 0.42, h0 + 0.055, -0.5 - (k % 2) * 0.3, 0, Math.PI / 2 - 0.2); obs.push({ b: [x0 + xs[k] - 0.6, x0 + xs[k] + 0.6, -1.6 - (k % 2) * 0.3, -0.45 - (k % 2) * 0.3] }); });
        whiteChair(B, -3.9, -1.9, 0.5);
        return { look: V(x0, 1.15, -1.2), pos: V(x0, 1.6, 4.4) };
      }
      if (st === 'industrial' && room.dp === 'forms') { // マネキンの群れを、コンクリートの台に
        const blk = box(Math.max(3.2, 1.2 * n + 0.8), 0.28, 1.6, new THREE.MeshStandardMaterial({ map: concreteT, roughness: 0.9 }), 0, 0.14, -1.1, B);
        const xs = spread(n, Math.min(4.4, 1.1 * (n - 1)));
        ps.forEach((p, k) => { mannequin(B, p, ri, xs[k], -1.1 + ((k * 7) % 3 - 1) * 0.28, ((k * 5) % 5 - 2) * 0.12, 0.28); label(B, p, xs[k], 0.2, -0.29, 0); });
        obs.push({ b: [x0 - (blk.geometry as THREE.BoxGeometry).parameters.width / 2, x0 + (blk.geometry as THREE.BoxGeometry).parameters.width / 2, -1.9, -0.3] });
        return { look: V(x0, 1.2, -1.2), pos: V(x0, 1.55, 4.4) };
      }
      if (st === 'industrial' && (room.dp === 'outer' || room.dp === 'wall')) { // 天井から吊った足場パイプのレール。アウターは手前にマネキン2体
        const isOuter = room.dp === 'outer';
        const onDummy = isOuter ? ps.slice(0, Math.min(2, n)) : [];
        const rest = ps.slice(onDummy.length), rows = !isOuter && rest.length > 5 ? 2 : 1, per = Math.ceil(rest.length / rows);
        const span = Math.min(onDummy.length ? 6.0 : 8.4, 1.0 * Math.max(1, per - 1) + 1.4), z = -2.1, rx = onDummy.length ? 1.3 : 0;
        for (let r = 0; r < rows; r++) {
          const y = rows === 1 ? 2.45 : r === 0 ? 3.55 : 2.15, zr = z + (rows === 2 && r === 1 ? 0.55 : 0);
          pipe(V(rx - span / 2, y, zr), V(rx + span / 2, y, zr), B);
          for (const ex of [-span / 2 + 0.3, 0, span / 2 - 0.3]) { pipe(V(rx + ex, y, zr), V(rx + ex, H, zr), B); clamp(V(rx + ex, y, zr), B); }
          const row = rest.slice(r * per, (r + 1) * per), xs = spread(row.length, span - 1.0);
          row.forEach((p, k) => { const a = grp(rx + xs[k], zr, 0, y, B); swayers.push({ o: a, ph: k * 1.3 + r }); lift.set(p.id, garment(a, p, rows === 2 ? 0.8 : 1.02, ri, FACE, 2.6)); label(B, p, rx + xs[k], rows === 2 && r === 0 ? 0.04 : 0.04, zr + 0.4 + r * 0.25, 0, Math.PI / 2); });
        }
        if (onDummy.length) { box(2.3, 0.22, 1.0, new THREE.MeshStandardMaterial({ map: concreteT, roughness: 0.9 }), -2.9, 0.11, -0.6, B); onDummy.forEach((p, k) => { mannequin(B, p, ri, -3.35 + k * 0.95, -0.6, 0.3 - k * 0.35, 0.22); label(B, p, -3.35 + k * 0.95, 0.16, -0.09, 0); }); obs.push({ b: [x0 - 4.1, x0 - 1.7, -1.1, -0.1] }); }
        if (!isOuter) for (let k = 0; k < 3; k++) poster(wall, 4.1 + (k % 2) * 0.48, 2.5 - Math.floor(k / 2) * 0.66, ri * 5 + k);
        return { look: V(x0, rows === 2 ? 2.4 : 1.75, -2), pos: V(x0, rows === 2 ? 2.1 : 1.75, 4.8) };
      }
      if (st === 'industrial' && room.dp === 'rack') { // 足場パイプで組んだ自立のラック
        const L = Math.min(6.4, 0.6 * Math.max(1, n - 1) + 1.2), g0 = grp(0, -1.0, 0, 0, B);
        for (const ex of [-L / 2, L / 2]) { pipe(V(ex, 0, 0), V(ex, 1.95, 0), g0); pipe(V(ex, 0.03, -0.4), V(ex, 0.03, 0.4), g0); clamp(V(ex, 1.85, 0), g0); clamp(V(ex, 0.03, 0), g0); }
        pipe(V(-L / 2 - 0.1, 1.85, 0), V(L / 2 + 0.1, 1.85, 0), g0); pipe(V(-L / 2, 0.25, 0), V(L / 2, 0.25, 0), g0);
        softShadow(x0, -1.0, L + 1, 1.6, 0.4);
        const xs = spread(n, L - 0.9);
        ps.forEach((p, k) => { const a = grp(xs[k], 0.03, 0, 1.83, g0); swayers.push({ o: a, ph: k }); lift.set(p.id, garment(a, p, 1.05, ri, FACE, 2.6, true, true)); label(B, p, xs[k], 0.06, -0.1, 0, Math.PI / 2 - 0.25); });
        obs.push({ b: [x0 - L / 2, x0 + L / 2, -1.45, -0.55] });
        for (let k = 0; k < 4; k++) poster(wall, 3.6 + (k % 2) * 0.48, 2.3 - Math.floor(k / 2) * 0.66, ri * 5 + k);
        return { look: V(x0, 1.0, -1.0), pos: V(x0, 1.6, 5.0) };
      }
      if (st === 'industrial' && room.dp === 'caps') { // 灰緑の金属ロッカー。扉をあけた棚に帽子
        const per = 3, cols = Math.max(2, Math.ceil(Math.min(n, 15) / per)), LW = 0.62, x1 = -((cols - 1) * LW) / 2;
        for (let c = 0; c < cols; c++) {
          const lx = x1 + c * LW, g0 = grp(lx, BACK + 0.32, 0, 0, B);
          box(LW - 0.02, 1.95, 0.02, lockerM, 0, 0.975, -0.29, g0); box(0.02, 1.95, 0.6, lockerM, -LW / 2 + 0.01, 0.975, 0, g0); box(0.02, 1.95, 0.6, lockerM, LW / 2 - 0.01, 0.975, 0, g0); box(LW - 0.02, 0.02, 0.6, lockerM, 0, 1.95, 0, g0); box(LW - 0.02, 0.08, 0.6, lockerM, 0, 0.04, 0, g0);
          const door = new THREE.Group(); door.position.set(-LW / 2 + 0.02, 0, 0.3); door.rotation.y = -1.9 - (c % 2) * 0.25; g0.add(door);
          const dm = new THREE.Mesh(new THREE.BoxGeometry(LW - 0.04, 1.86, 0.02), lockerM); dm.position.set((LW - 0.04) / 2, 0.99, 0); dm.castShadow = !mobile; door.add(dm);
          for (let v = 0; v < 5; v++) box(0.3, 0.012, 0.004, black, (LW - 0.04) / 2, 1.7 - v * 0.03, 0.012, door);
          for (let r = 0; r < per; r++) { const idx2 = c * per + r, p = ps[idx2]; const y = 0.55 + r * 0.5; box(LW - 0.06, 0.015, 0.56, lockerM, 0, y, 0, g0); if (!p) continue; const h0 = grp(0, 0.02, 0, y + 0.01, g0); lift.set(p.id, flatPiece(h0, p, 0.42, ri, FACE, 1.6, 0.1)); label(g0, p, 0, y - 0.06, 0.3); }
        }
        for (let k = 0; k < 3; k++) poster(wall, cols * LW / 2 + 0.6 + (k % 2) * 0.48, 1.9 - Math.floor(k / 2) * 0.66, ri * 5 + k);
        return { look: V(x0, 1.2, BACK), pos: V(x0, 1.45, 2.6) };
      }
      if (st === 'industrial' && room.dp === 'art') { // コピーのポスターを壁一面に貼り、その中に作品の額
        for (let k = 0; k < 7; k++) poster(wall, -3.6 + k * 1.2, 0.72 + ((k * 13) % 5) * 0.02, ri * 7 + k); // 額の下の腰の高さに、横一列に貼る
        return null; // 額はふつうの陳列で、ポスターの上に
      }
      if (st === 'atelier' && room.dp === 'back') { // 塗り壁にマスキングテープの枠。白いハンガーで一着ずつ
        const per = Math.min(4, Math.ceil(n / 2)), rows = n > per ? 2 : 1;
        ps.forEach((p, k) => {
          const r = Math.floor(k / per), c = k % per, cnt = Math.min(per, n - r * per), xs = spread(cnt, Math.min(7, 2.0 * (cnt - 1))), y = rows === 1 ? 2.75 : r === 0 ? 3.45 : 2.0;
          tapeFrame(wall, xs[c], y - 0.5, 1.2, 1.18);
          box(0.025, 0.06, 0.06, paint, xs[c], y + 0.02, 0.03, wall);
          const a = grp(xs[c], 0.07, 0, y, wall); swayers.push({ o: a, ph: k }); lift.set(p.id, garment(a, p, 0.78, ri, FACE, 2.4));
          label(wall, p, xs[c] + 0.42, y - 0.98, 0.01);
        });
        return { look: V(x0, rows === 1 ? 2.1 : 2.35, BACK), pos: V(x0, rows === 1 ? 1.8 : 2.15, 4.4) };
      }
      if (st === 'atelier' && room.dp === 'table') { // 白い布をかけた長い台に平置き。白い椅子
        const cnt = Math.min(n, 8), cols = Math.ceil(cnt / (cnt > 4 ? 2 : 1)), L = Math.max(3.2, 0.92 * cols + 1.3), Dp = cnt > 4 ? 1.75 : 1.15;
        drape(B, L, 0.76, Dp, 0, -0.9);
        ps.slice(0, cnt).forEach((p, k) => { const r = cnt > 4 ? Math.floor(k / cols) : 0, c = k % cols, rc = Math.min(cols, cnt - r * cols), xs = spread(rc, Math.max(0, 0.92 * (rc - 1))), z = cnt > 4 ? (r === 0 ? -1.3 : -0.48) : -0.95; const h0 = grp(xs[c], z, ((k * 7) % 5 - 2) * 0.04, 0.79, B); lift.set(p.id, flatPiece(h0, p, 0.74, ri, V(0, 1.1, 1).normalize(), 1.5, Math.PI / 2)); label(B, p, xs[c] + 0.3, 0.792, z + 0.36, 0, Math.PI / 2); });
        whiteChair(B, -L / 2 - 0.6, -0.4, 0.9); whiteChair(B, L / 2 + 0.6, -1.2, -1.2);
        obs.push({ b: [x0 - L / 2, x0 + L / 2, -0.9 - Dp / 2, -0.9 + Dp / 2] });
        return { look: V(x0, 0.7, -1.0), pos: V(x0, 2.55, 3.0) };
      }
      if (st === 'atelier' && room.dp === 'case') { // 白い布をかけた台に、ガラスの箱
        const cnt = Math.min(n, 6), xs = spread(cnt, Math.min(7, 1.35 * (cnt - 1))), hs = [0.92, 1.06, 0.84, 1.0, 0.9, 1.04];
        ps.slice(0, cnt).forEach((p, k) => {
          const ph = hs[k], pz = -1.1 + (k % 2) * 0.45; drape(B, 0.58, ph, 0.58, xs[k], pz);
          const gc = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 0.56), glass); gc.position.set(xs[k], ph + 0.3, pz); B.add(gc);
          const h0 = grp(xs[k], pz, 0, ph + 0.03, B); rockers.push({ o: h0, ph: k * 1.7 }); lift.set(p.id, flatPiece(h0, p, 0.42, ri, FACE, 1.4, 0));
          label(B, p, xs[k], ph + 0.06, pz + 0.35, 0, Math.PI / 2 - 0.3); obs.push({ b: [x0 + xs[k] - 0.4, x0 + xs[k] + 0.4, pz - 0.4, pz + 0.4] });
        });
        return { look: V(x0, 1.05, -1.1), pos: V(x0, 1.75, 3.2) };
      }
      if (st === 'atelier') RAIL = paint; // そのほかのアトリエの売り場：金具を白く塗る
      if (st === 'industrial') RAIL = galv;
      return null;
    };
    rooms.forEach((room, ri) => {
      const ps = room.pieces, n = ps.length, x0 = ri * BAY;
      const B = grp(x0, 0); // 区画の原点（床の中央、奥の壁は z=BACK）
      const wall = grp(0, BACK + 0.02, 0, 0, B); // 奥の壁の面
      let stopLook = V(x0, 1.45, BACK + 1), stopPos = V(x0, 1.7, 3.4);
      RAIL = chrome; finish(x0, room.style || 'gallery');
      const sp0 = styled(room, ri, B, wall, x0);
      if (sp0) { stops[ri] = { pos: mobile ? sp0.pos.clone().setZ(Math.min(FRONT - 0.6, sp0.pos.z + 2.0)) : sp0.pos, look: sp0.look }; return; }
      switch (room.dp) {
        case 'forms': case 'scan': { // 回る台：高さの違う白い円柱の上で、ゆっくり回る
          const isScan = room.dp === 'scan';
          const xs = spread(n, Math.min(6.4, 2.6 * (n - 1))), hs = [0.26, 0.5, 0.34, 0.42];
          ps.forEach((p, k) => {
            const ph = hs[k % hs.length] + (n % 2 && k === (n - 1) / 2 ? 0.12 : 0), pz = -1.0 - (k % 2) * 0.35;
            const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, ph, 64), white); base.position.set(xs[k], ph / 2, pz); base.castShadow = base.receiveShadow = !mobile; B.add(base);
            if (isScan) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.625, 0.012, 8, 96), glow(0xfff3dc)); ring.rotation.x = Math.PI / 2; ring.position.set(xs[k], 0.015, pz); B.add(ring); }
            softShadow(x0 + xs[k], pz, 1.8, 1.8, 0.35);
            const turn = grp(xs[k], pz, 0, ph, B); spinners.push(turn);
            if (isScan) { const s = grp(0, 0, 0, 0, turn); scanSlots.push({ g: s, p, ri }); lift.set(p.id, s); }
            else { rod(V(0, 0, 0), V(0, 1.5, 0), 0.012, RAIL, turn); rod(V(-0.12, 1.5, 0), V(0.12, 1.5, 0), 0.01, RAIL, turn); const a = grp(0, 0, 0, 1.52, turn); lift.set(p.id, garment(a, p, 0.82, ri, FACE, 2.6)); }
            label(B, p, xs[k], ph * 0.55, pz + 0.63, 0);
            obs.push({ b: [x0 + xs[k] - 0.62, x0 + xs[k] + 0.62, pz - 0.62, pz + 0.62] });
          });
          stopLook = V(x0, 0.95, -1.2); stopPos = V(x0, 1.65, 4.6);
          break;
        }
        case 'wall': case 'back': { // 壁の面出し：2段。アーカイブの壁（back）は白い板の上に一着ずつ、記録番号のラベル
          const archive = room.dp === 'back';
          const per = Math.min(5, Math.ceil(n / 2)), rows = n > per ? 2 : 1;
          ps.forEach((p, k) => {
            const r = Math.floor(k / per), c = k % per, cnt = Math.min(per, n - r * per), xs = spread(cnt, Math.min(7.2, 1.75 * (cnt - 1)));
            const y = rows === 1 ? 2.75 : r === 0 ? 3.45 : 2.0;
            if (archive) { const pn = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.2, 0.03), white); pn.position.set(xs[c], y - 0.48, 0.015); pn.castShadow = !mobile; wall.add(pn); }
            rod(V(xs[c], y, 0), V(xs[c], y, 0.26), 0.008, RAIL, wall); rod(V(xs[c] - 0.16, y, 0.26), V(xs[c] + 0.16, y, 0.26), 0.008, RAIL, wall);
            const a = grp(xs[c], 0.26, 0, y, wall); swayers.push({ o: a, ph: k * 1.1 });
            lift.set(p.id, garment(a, p, rows === 1 ? 0.95 : 0.78, ri, FACE, 2.4));
            label(wall, p, xs[c] + (archive ? 0.42 : 0.0), y - (rows === 1 ? 1.12 : 0.96) - (archive ? -0.05 : 0), archive ? 0.035 : 0.01);
          });
          stopLook = V(x0, rows === 1 ? 2.1 : 2.35, BACK); stopPos = V(x0, rows === 1 ? 1.8 : 2.15, 4.4);
          break;
        }
        case 'outer': { // 長い壁のレール：間をあけて一列。手前に試着用の大きな鏡
          const span = Math.min(8.4, 1.0 * Math.max(1, n - 1) + 1.2), y = 2.45;
          rod(V(-span / 2, y, 0.42), V(span / 2, y, 0.42), 0.016, RAIL, wall);
          for (const ex of [-span / 2, span / 2]) rod(V(ex, y, 0), V(ex, y, 0.42), 0.012, RAIL, wall);
          const xs = spread(n, span - 1.0);
          ps.forEach((p, k) => { const a = grp(xs[k], 0.42, 0, y, wall); swayers.push({ o: a, ph: k * 1.3 }); lift.set(p.id, garment(a, p, 1.05, ri, FACE, 2.6)); label(wall, p, xs[k], 0.5, 0.012); });
          box(9.2, 0.02, 0.5, white, 0, 0.42, 0.25, wall); // 下の細い台（ラベルを置く）
          stopLook = V(x0, 1.7, BACK); stopPos = V(x0, 1.75, 5.2);
          break;
        }
        case 'rack': { // 自立のクロームのラック：パンツはクリップ式のハンガー
          const L = Math.min(6.4, 0.6 * Math.max(1, n - 1) + 1.2), g0 = grp(0, -1.0, 0, 0, B);
          for (const ex of [-L / 2, L / 2]) { rod(V(ex, 0.02, 0), V(ex, 1.85, 0), 0.02, RAIL, g0); rod(V(ex, 0.02, -0.32), V(ex, 0.02, 0.32), 0.02, RAIL, g0); }
          rod(V(-L / 2, 1.85, 0), V(L / 2, 1.85, 0), 0.016, RAIL, g0);
          softShadow(x0, -1.0, L + 1, 1.6, 0.4);
          const xs = spread(n, L - 0.9);
          ps.forEach((p, k) => { const a = grp(xs[k], 0.02, 0, 1.83, g0); swayers.push({ o: a, ph: k }); lift.set(p.id, garment(a, p, 1.05, ri, FACE, 2.6, true, true)); });
          ps.forEach((p, k) => label(B, p, xs[k], 0.06, -0.1, 0, Math.PI / 2 - 0.25));
          obs.push({ b: [x0 - L / 2, x0 + L / 2, -1.35, -0.65] });
          stopLook = V(x0, 1.0, -1.0); stopPos = V(x0, 1.6, 5.0);
          break;
        }
        case 'table': { // 平置き：長い白い台に、柄が見えるように二列で平らに。両端にたたんだ山
          const cnt = Math.min(n, 8), cols = Math.ceil(cnt / (cnt > 4 ? 2 : 1)), L = Math.max(3.2, 0.92 * cols + 1.5), Dp = cnt > 4 ? 1.75 : 1.15;
          const tb = new THREE.Mesh(new RoundedBoxGeometry(L, 0.78, Dp, 4, 0.03), white); tb.position.set(0, 0.39, -0.9); tb.castShadow = tb.receiveShadow = !mobile; B.add(tb);
          softShadow(x0, -0.9, L + 0.8, Dp + 0.9, 0.4);
          ps.slice(0, cnt).forEach((p, k) => {
            const r = cnt > 4 ? Math.floor(k / cols) : 0, c = k % cols, xs = spread(Math.min(cols, cnt - r * cols), Math.max(0, 0.92 * (Math.min(cols, cnt - r * cols) - 1)));
            const z = cnt > 4 ? (r === 0 ? -1.3 : -0.48) : -0.95;
            const h0 = grp(xs[c], z, 0, 0.785, B); lift.set(p.id, flatPiece(h0, p, 0.74, ri, V(0, 1.1, 1).normalize(), 1.5, Math.PI / 2));
            label(B, p, xs[c] + 0.3, 0.787, z + 0.36, 0, Math.PI / 2);
          });
          if (ps[0]) foldStack(B, ps[0], -L / 2 + 0.28, 0.78, -0.9, 5); if (ps[1]) foldStack(B, ps[1], L / 2 - 0.28, 0.78, -0.9, 4);
          obs.push({ b: [x0 - L / 2, x0 + L / 2, -0.9 - Dp / 2, -0.9 + Dp / 2] });
          stopLook = V(x0, 0.7, -1.0); stopPos = V(x0, 2.55, 3.0);
          break;
        }
        case 'case': { // ガラスの小箱：高さの違う白い台に、一点ずつ
          const cnt = Math.min(n, 6), xs = spread(cnt, Math.min(7, 1.35 * (cnt - 1))), hs = [0.95, 1.1, 0.85, 1.02, 0.9, 1.08];
          ps.slice(0, cnt).forEach((p, k) => {
            const ph = hs[k], pz = -1.1 + (k % 2) * 0.45;
            box(0.62, ph, 0.62, white, xs[k], ph / 2, pz, B);
            const gc = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.56, 0.6), glass); gc.position.set(xs[k], ph + 0.28, pz); B.add(gc);
            
            const h0 = grp(xs[k], pz, 0, ph + 0.02, B); rockers.push({ o: h0, ph: k * 1.7 });
            lift.set(p.id, flatPiece(h0, p, 0.44, ri, FACE, 1.4, 0));
            label(B, p, xs[k], ph - 0.12, pz + 0.312, 0);
            softShadow(x0 + xs[k], pz, 1.1, 1.1, 0.35); obs.push({ b: [x0 + xs[k] - 0.31, x0 + xs[k] + 0.31, pz - 0.31, pz + 0.31] });
          });
          // 残りは奥の壁の細い棚に
          const rest = ps.slice(cnt, cnt + 6), xr = spread(rest.length, Math.min(7, 1.1 * (rest.length - 1)));
          if (rest.length) box(Math.min(8, 1.1 * rest.length + 0.8), 0.03, 0.28, white, 0, 2.2, 0.14, wall);
          rest.forEach((p, k) => { const h0 = grp(xr[k], 0.14, 0, 2.215, wall); lift.set(p.id, flatPiece(h0, p, 0.34, ri, FACE, 1.6, 0)); label(wall, p, xr[k], 2.08, 0.3); });
          stopLook = V(x0, 1.05, -1.1); stopPos = V(x0, 1.75, 3.2);
          break;
        }
        case 'caps': { // 帽子：奥の壁の灰色の板に、小さな白い棚の格子。一段ずつ少し前へ傾けて
          { const pn = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.0, 0.04), new THREE.MeshStandardMaterial({ color: 0xe4e1dc, roughness: 0.9 })); pn.position.set(0, 1.0 + Math.max(0, Math.ceil(Math.min(n, 15) / Math.min(5, Math.max(3, Math.ceil(n / 3)))) - 1) * 0.41, 0.02); pn.receiveShadow = !mobile; wall.add(pn); }
          const per = Math.min(5, Math.max(3, Math.ceil(n / 3))), rows = Math.ceil(Math.min(n, 15) / per);
          ps.slice(0, 15).forEach((p, k) => {
            const r = Math.floor(k / per), c = k % per, cnt = Math.min(per, n - r * per), xs = spread(cnt, Math.min(5.2, 1.15 * (cnt - 1)));
            const y = 1.0 + (rows - 1 - r) * 0.82;
            box(0.74, 0.025, 0.36, white, xs[c], y, 0.18, wall);
            const h0 = grp(xs[c], 0.18, 0, y + 0.015, wall); lift.set(p.id, flatPiece(h0, p, 0.56, ri, FACE, 1.6, 0.12));
            label(wall, p, xs[c], y - 0.1, 0.345);
          });
          stopLook = V(x0, 1.15 + (rows - 1) * 0.41, BACK); stopPos = V(x0, 1.25 + (rows - 1) * 0.41, 2.6);
          break;
        }
        case 'art': { // 額装：白いマットに細い黒の額。上から光
          const xs = spread(n, Math.min(7, 3 * (n - 1)));
          ps.forEach((p, k) => {
            const fw = 1.5, fh = 1.5, g0 = grp(xs[k], 0.03, 0, 2.15, wall);
            box(fw + 0.08, fh + 0.08, 0.05, black, 0, 0, 0, g0); box(fw, fh, 0.052, white, 0, 0, 0.002, g0);
            const pic = new THREE.Mesh(new THREE.PlaneGeometry(fw * 0.66, fh * 0.66), new THREE.MeshStandardMaterial({ roughness: 0.8 })); pic.position.set(0, 0, 0.03); pic.userData.id = p.id; g0.add(pic); hits.push(pic); lift.set(p.id, g0);
            loadTex(p.tex).then((t) => { if (t && alive) { (pic.material as THREE.MeshStandardMaterial).map = t; (pic.material as THREE.MeshStandardMaterial).needsUpdate = true; } });
            const look = new THREE.Vector3(); pic.getWorldPosition(look); spots.set(p.id, { look, pos: look.clone().add(V(0, -0.35, 3.2)), room: ri });
            label(wall, p, xs[k] + fw / 2 + 0.25, 1.45, 0.01);
          });
          stopLook = V(x0, 1.95, BACK); stopPos = V(x0, 1.75, 3.4);
          break;
        }
      }
      stops[ri] = { pos: mobile ? stopPos.clone().setZ(Math.min(FRONT - 0.6, stopPos.z + 2.0)) : stopPos, look: stopLook };
    });
    // 管理画面で置いたオブジェクト（.glb）：売り場の陳列の中心から dx・dz ずらし、高さ h(m) にして床に立てる
    if (props.length) {
      const pl = new GLTFLoader();
      for (const pr of props) {
        const ri = rooms.findIndex((r) => r.key === pr.room); const st = stops[ri]; if (!st) continue;
        pl.load(pr.url, (gltf) => {
          if (!alive) return;
          const o = gltf.scene, bx = new THREE.Box3().setFromObject(o), sz = bx.getSize(new THREE.Vector3()), c = bx.getCenter(new THREE.Vector3());
          const k = Math.max(0.05, pr.h || 1) / Math.max(0.001, sz.y);
          const g = new THREE.Group(); o.scale.setScalar(k); o.position.set(-c.x * k, -bx.min.y * k, -c.z * k); g.add(o);
          g.position.set(st.look.x + (pr.dx || 0), 0, st.look.z + (pr.dz || 0)); g.rotation.y = ((pr.ry || 0) * Math.PI) / 180;
          o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) { me.castShadow = !mobile; me.receiveShadow = !mobile; } });
          scene.add(g);
        }, undefined, () => report('object: ' + pr.url.split('/').pop()));
      }
    }
    // スキャンした立体を読み込む（この端末の IndexedDB から）。高さは測った着丈に合わせる
    if (scanSlots.length) {
      const loader = new GLTFLoader();
      for (const s of scanSlots) {
        const key = s.p.glbKey;
        if (!key) { const a = new THREE.Group(); a.position.set(0, 1.45, 0); s.g.add(a); rod(V(0, 0, 0), V(0, 1.45, 0), 0.015, chrome, s.g); garment(a, s.p, 0.8, s.ri, V(0, 0, 1), 2.4, false); continue; } // 立体がない古いスキャンは、絵から立体にして
        getModel(key).then((buf) => {
          if (!buf || !alive) return;
          loader.parse(buf, '', (gltf) => {
            if (!alive) return;
            const o = gltf.scene, bx = new THREE.Box3().setFromObject(o), sz = bx.getSize(new THREE.Vector3()), c = bx.getCenter(new THREE.Vector3());
            const k = (s.p.heightM || 0.75) / Math.max(0.01, sz.y); o.scale.setScalar(k); o.position.set(-c.x * k, -bx.min.y * k + 0.02, -c.z * k);
            o.traverse((m) => { const me = m as THREE.Mesh; if (me.isMesh) { me.userData.id = s.p.id; me.castShadow = !mobile; hits.push(me); const mm = me.material as THREE.MeshStandardMaterial; if (mm) { mm.roughness = 0.85; mm.metalness = 0; } } });
            s.g.add(o);
          }, () => undefined);
        }).catch(() => undefined);
      }
    }

    // 立体化を順番に（画面を止めないよう、1着ずつ間をあけて）
    (async () => { await new Promise((r) => setTimeout(r, 400)); for (const job of queue) { if (!alive) return; await job(); await new Promise((r) => setTimeout(r, 30)); } })();

    // ---- カメラ：区画から区画へ横に移動。ドラッグで見回し、ホイール／ピンチで寄る ----
    let room = 0, focus: string | null = null;
    const cur = { pos: stops[0]?.pos.clone() || V(0, 1.7, 6), look: stops[0]?.look.clone() || V(0, 1.4, 0) };
    const goal = { pos: cur.pos.clone(), look: cur.look.clone() };
    let yaw = 0, pitch = 0, zoom = 1, moving = false, walking = false;
    const emit = (ready = true) => cb.current.onState({ room, focus, moving, ready, walking });
    let stopWalkFn: () => void = () => undefined;
    const goRoom = (i: number) => { if (!stops[i]) return; stopWalkFn(); room = i; focus = null; goal.pos.copy(stops[i].pos); goal.look.copy(stops[i].look); yaw = pitch = 0; zoom = 1; moving = true; emit(); };
    const doFocus = (id: string | null) => {
      if (!id) { focus = null; goRoom(room); return; }
      const s = spots.get(id); if (!s) return; stopWalkFn();
      room = s.room; focus = id; goal.pos.copy(s.pos); goal.look.copy(s.look); yaw = pitch = 0; zoom = 1; moving = true; emit();
    };

    // ---- 歩く：キーボード（WASD・矢印、Shift で走る）か、スマホは画面のスティック ----
    const EYE = 1.65, R0 = 0.32;
    let hd = 0, pt = 0;
    const me = V(0, 0, 5), keys = new Set<string>(), stick = { x: 0, y: 0 };
    const free = (x: number, z: number) => {
      if (x < X0 + 0.5 || x > X1 - 0.5 || z < BACK + 0.5 || z > FRONT - 0.5) return false;
      for (const o of obs) if (x > o.b[0] - R0 && x < o.b[1] + R0 && z > o.b[2] - R0 && z < o.b[3] + R0) return false;
      return true;
    };
    const startWalk = () => {
      if (walking) return;
      const p = camera.position, d = camera.getWorldDirection(new THREE.Vector3());
      me.set(p.x, 0, p.z); hd = Math.atan2(-d.x, -d.z); pt = Math.max(-0.5, Math.min(0.5, Math.asin(Math.max(-1, Math.min(1, d.y)))));
      if (!free(me.x, me.z)) me.z = Math.min(FRONT - 0.8, Math.max(PART + 0.6, me.z));
      walking = true; focus = null; moving = false; yaw = pitch = 0; zoom = 1; emit();
    };
    const stopWalk = () => {
      if (!walking) return; walking = false; keys.clear(); stick.x = stick.y = 0;
      const d = camera.getWorldDirection(new THREE.Vector3());
      cur.pos.copy(camera.position); cur.look.copy(camera.position).addScaledVector(d, 3); goal.pos.copy(cur.pos); goal.look.copy(cur.look);
      room = Math.max(0, Math.min(nb - 1, Math.round(me.x / BAY)));
    };
    stopWalkFn = stopWalk;
    const stepWalk = (dt: number) => {
      let f = 0, s = 0, turn = 0;
      if (keys.has('w') || keys.has('arrowup')) f += 1; if (keys.has('s') || keys.has('arrowdown')) f -= 1;
      if (keys.has('a')) s -= 1; if (keys.has('d')) s += 1;
      if (keys.has('arrowleft') || keys.has('q')) turn += 1; if (keys.has('arrowright') || keys.has('e')) turn -= 1;
      f -= stick.y; s += stick.x; hd += turn * 1.9 * dt;
      const sp = keys.has('shift') ? 4.4 : 2.3, fx = -Math.sin(hd), fz = -Math.cos(hd), rx = Math.cos(hd), rz = -Math.sin(hd);
      let mx = fx * f + rx * s, mz = fz * f + rz * s; const m = Math.hypot(mx, mz); if (m > 1) { mx /= m; mz /= m; }
      const nx = me.x + mx * sp * dt, nz = me.z + mz * sp * dt;
      if (free(nx, nz)) { me.x = nx; me.z = nz; } else if (free(nx, me.z)) me.x = nx; else if (free(me.x, nz)) me.z = nz;
      const r2 = Math.max(0, Math.min(nb - 1, Math.round(me.x / BAY))); if (r2 !== room) { room = r2; emit(); }
    };
    const camWalk = () => { camera.position.set(me.x, EYE, me.z); camera.lookAt(me.x - Math.sin(hd) * Math.cos(pt), EYE + Math.sin(pt), me.z - Math.cos(hd) * Math.cos(pt)); };
    apiRef.current = { goRoom, focus: doFocus, walk: (on: boolean) => { if (on) startWalk(); else { stopWalk(); goRoom(room); } }, stick: (x: number, y: number) => { stick.x = x; stick.y = y; if ((x || y) && !walking) startWalk(); } };

    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let drag: { x: number; y: number; yaw: number; pitch: number; hd: number; pt: number; moved: boolean } | null = null;
    const pinch = new Map<number, { x: number; y: number }>(); let pd0 = 0, z0 = 1;
    let hover: string | null = null;
    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    const pickAt = (cx: number, cy: number) => {
      const r = dom.getBoundingClientRect(); ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
      const h = ray.intersectObjects(hits, false).find((x) => x.object.visible && x.object.userData.id && (x.object.parent?.visible ?? true));
      return h ? (h.object.userData.id as string) : null;
    };
    dom.addEventListener('pointerdown', (e) => { pinch.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pinch.size === 2) { const [a, b] = [...pinch.values()]; pd0 = Math.hypot(a.x - b.x, a.y - b.y); z0 = zoom; drag = null; return; } drag = { x: e.clientX, y: e.clientY, yaw, pitch, hd, pt, moved: false }; });
    dom.addEventListener('pointermove', (e) => {
      if (pinch.has(e.pointerId)) pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.size === 2) { const [a, b] = [...pinch.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); zoom = Math.max(0.45, Math.min(1.35, z0 * (pd0 / Math.max(1, d)))); return; }
      if (drag && walking) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true; hd = drag.hd - dx * 0.005; pt = Math.max(-0.6, Math.min(0.6, drag.pt - dy * 0.004)); }
      else if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true; yaw = Math.max(-0.9, Math.min(0.9, drag.yaw - dx * 0.004)); pitch = Math.max(-0.4, Math.min(0.4, drag.pitch - dy * 0.003)); }
      else if (e.pointerType === 'mouse') {
        const id = pickAt(e.clientX, e.clientY); dom.style.cursor = id ? 'pointer' : 'grab';
        if (id !== hover) hover = id;
        const r = dom.getBoundingClientRect(); cb.current.onHover?.(id, e.clientX - r.left, e.clientY - r.top);
      }
    });
    dom.addEventListener('pointerleave', () => { hover = null; cb.current.onHover?.(null, 0, 0); });
    const up = (e: PointerEvent) => {
      pinch.delete(e.pointerId);
      const d = drag; drag = null; if (!d || d.moved) return;
      const id = pickAt(e.clientX, e.clientY); if (id) { hover = null; cb.current.onHover?.(null, 0, 0); cb.current.onPick(id); }
    };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', (e) => { pinch.delete(e.pointerId); drag = null; });
    dom.addEventListener('wheel', (e) => { e.preventDefault(); if (walking) return; zoom = Math.max(0.45, Math.min(1.35, zoom * (1 + e.deltaY * 0.001))); }, { passive: false });
    const MOVE = new Set(['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'shift']);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (k === 'escape' && walking) { stopWalk(); goRoom(room); return; }
      if (k === 'escape' && focus) { doFocus(null); return; }
      if (walking && (MOVE.has(k) || k === 'arrowleft' || k === 'arrowright')) { keys.add(k); e.preventDefault(); return; }
      if (focus) return;
      if (MOVE.has(k) && k !== 'shift') { startWalk(); keys.add(k); e.preventDefault(); return; }
      if (e.key === 'ArrowRight') goRoom(Math.min(stops.length - 1, room + 1)); if (e.key === 'ArrowLeft') goRoom(Math.max(0, room - 1));
    };
    const keyUp = (e: KeyboardEvent) => { keys.delete(e.key.toLowerCase()); };
    const blur = () => keys.clear();
    addEventListener('keydown', onKey); addEventListener('keyup', keyUp); addEventListener('blur', blur);

    const size = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    size(); const ro = new ResizeObserver(size); ro.observe(el);

    let raf = 0, prev = performance.now(), first = true, shiftK = 0; const t0 = prev;
    const tmp = new THREE.Vector3(), dir = new THREE.Vector3();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min(0.05, (now - prev) / 1000); prev = now; const t = (now - t0) / 1000;
      const k = 1 - Math.pow(0.004, dt);
      if (walking) { stepWalk(dt); camWalk(); } else {
        if (reduce) { cur.pos.copy(goal.pos); cur.look.copy(goal.look); }
        cur.pos.lerp(goal.pos, k); cur.look.lerp(goal.look, k);
        if (moving && cur.pos.distanceTo(goal.pos) < 0.06) { moving = false; emit(); }
        dir.copy(cur.look).sub(cur.pos); const dist = dir.length(); dir.normalize();
        dir.applyAxisAngle(V(0, 1, 0), yaw); const side = V(0, 1, 0).cross(dir).normalize(); dir.applyAxisAngle(side, -pitch);
        tmp.copy(cur.pos).addScaledVector(dir, dist * (1 - zoom));
        camera.position.copy(tmp); camera.lookAt(tmp.clone().addScaledVector(dir, Math.max(0.5, dist * zoom)));
      }
      // 詳細パネルが右に出ている間は、絵を左へずらして、商品がパネルの横に来るように
      if (!mobile) { const want = focus ? 0.13 : 0; shiftK += (want - shiftK) * Math.min(1, dt * 5); const w = el.clientWidth, h = el.clientHeight; if (Math.abs(shiftK) > 0.001) camera.setViewOffset(w, h, w * shiftK, 0, w, h); else if (camera.view) camera.clearViewOffset(); }
      // 影の光は、いま見ている区画の上へ
      const lx = walking ? me.x : cur.look.x; key.position.set(lx + 2.5, 8, 5); key.target.position.set(lx, 0, -1.2);
      if (!reduce) {
        spinners.forEach((s, i) => { s.rotation.y = t * 0.32 + i * 1.7; });
        rockers.forEach((s) => { s.o.rotation.y = Math.sin(t * 0.5 + s.ph) * 0.45; });
        swayers.forEach((s) => { s.o.rotation.z = Math.sin(t * 1.1 + s.ph) * 0.015; s.o.rotation.y = Math.sin(t * 0.6 + s.ph) * 0.06; });
      }
      // マウスを重ねた商品を、少し前へ持ち上げる
      lift.forEach((o, id) => { const on = id === hover || id === focus ? 1 : 0; const s = o.userData.lift ?? 0; const ns = s + (on - s) * Math.min(1, dt * 8); o.userData.lift = ns; o.scale.setScalar(1 + ns * 0.05); });
      if (cb.current.paused && !moving && !walking && !first) return;
      renderer.render(scene, camera);
      if (first) { first = false; emit(true); const gl = renderer.getContext(); const e = gl.getError(); if (e) report('gl error ' + e); if (!renderer.info.render.calls) report('nothing drawn'); }
    };
    loop();

    return () => {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('keydown', onKey); removeEventListener('keyup', keyUp); removeEventListener('blur', blur); apiRef.current = null;
      scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const mm = m.material as THREE.Material | THREE.Material[]; (Array.isArray(mm) ? mm : [mm]).forEach((x) => { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); }); } });
      pm.dispose(); renderer.dispose(); renderer.domElement.remove();
    };
  }, [rooms, props]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={host} className="gr-3d" />;
}
