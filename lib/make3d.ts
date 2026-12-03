'use client';
// 作品の3Dを「1ステップ」でつくる：
//  ① 写真のみ：正面（と背面）の写真から、服の形をふくらませた立体をつくる（端末内）
//  ② 写真＋スキャン：スキャンの形を自動で整え、色のないスキャンには写真の色を前後から貼る
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { autoBackground, loadLayer, type Layer } from '@/components/GhostMannequin';
import { buildGarment } from '@/components/garment3d';
import { cleanScan, DEFAULT_OPTS, exportGLB, loadScan, toObject, type Scan } from './scanClean';

export type Say = (m: [string, string]) => void;

const glb = (o: THREE.Object3D) => new Promise<ArrayBuffer>((res, rej) => new GLTFExporter().parse(o, (r) => res(r as ArrayBuffer), rej, { binary: true, maxTextureSize: 2048 }));

export async function layerOf(f: File): Promise<Layer> { const L = await loadLayer(f); autoBackground(L, 9); return L; }

function box(L: Layer) {
  let x0 = L.w, y0 = L.h, x1 = 0, y1 = 0;
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.mask[y * L.w + x] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < x0 ? null : { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// ① 写真のみ
export async function fromPhotos(front: File, back: File | null, heightCm: number, say: Say): Promise<File> {
  say(['Separating the garment from the background…', '写真から服を切り抜いています…']);
  const F = await layerOf(front), B = back ? await layerOf(back) : null;
  if (!box(F)) throw new Error('NO_GARMENT');
  say(['Building the 3D shape…', '立体をつくっています…']);
  const r = buildGarment(F, B, (heightCm || 70) / 100, 1);
  if (!r) throw new Error('NO_GARMENT');
  // 裏地用の内側の面（片面・裏向き）は GLB では表と重なって暗く見えるので外し、表を両面にする
  const inner: THREE.Object3D[] = [];
  r.group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const mt = m.material as THREE.Material; if (mt.side === THREE.BackSide) inner.push(m); else mt.side = THREE.DoubleSide; });
  inner.forEach((m) => m.parent?.remove(m));
  const buf = await glb(r.group);
  return new File([buf], 'photo-3d.glb', { type: 'model/gltf-binary' });
}

// ② 写真＋スキャン
export async function fromScan(scanFiles: File[], front: File | null, back: File | null, heightCm: number, say: Say): Promise<File> {
  const s = await loadScan(scanFiles);
  await cleanScan(s, { ...DEFAULT_OPTS, heightCm: heightCm || 0 }, async (m) => say(m));
  const textured = s.parts.some((p) => (p.material as THREE.MeshStandardMaterial).map || p.attrs.color);
  if (!textured && front) {
    say(['Painting the colours from your photos…', '写真の色をスキャンに貼っています…']);
    paint(s, await layerOf(front), back ? await layerOf(back) : null);
  }
  const buf = await exportGLB(toObject(s), 2048);
  return new File([buf], `${s.name || 'scan'}_3d.glb`, { type: 'model/gltf-binary' });
}

// 写真を前と後ろから投影して、頂点の色にする（スキャンの形 × 写真の色）
function paint(s: Scan, F: Layer, B: Layer | null) {
  const fb = box(F), bb = B ? box(B) : null;
  if (!fb) return;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of s.parts) for (let i = 0; i < p.idx.length; i++) { const v = p.idx[i] * 3; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.pos[v + k]); hi[k] = Math.max(hi[k], p.pos[v + k]); } }
  const W = hi[0] - lo[0] || 1, H = hi[1] - lo[1] || 1;
  const mean = (L: Layer) => { let r = 0, g = 0, b = 0, n = 0; const d = L.data.data; for (let i = 0; i < L.mask.length; i += 7) if (L.mask[i] > 127) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; n++; } return [r / n, g / n, b / n]; };
  const mF = mean(F), mB = B ? mean(B) : mF;
  // 服の中の点を探す（輪郭の外なら近くの服の色）
  const sample = (L: Layer, bx: NonNullable<ReturnType<typeof box>>, u: number, v: number, fall: number[]) => {
    const cx = Math.round(bx.x0 + u * (bx.w - 1)), cy = Math.round(bx.y0 + v * (bx.h - 1));
    for (let r = 0; r < 12; r += 3) for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= L.w || y >= L.h) continue;
      const k = y * L.w + x; if (L.mask[k] > 127) { const d = L.data.data; return [d[k * 4], d[k * 4 + 1], d[k * 4 + 2]]; }
    }
    return fall;
  };
  const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  for (const p of s.parts) {
    const n = p.pos.length / 3, nz = new Float32Array(n);
    // 頂点の向き（前向きか後ろ向きか）
    for (let i = 0; i < p.idx.length; i += 3) {
      const a = p.idx[i] * 3, b = p.idx[i + 1] * 3, c = p.idx[i + 2] * 3;
      const ux = p.pos[b] - p.pos[a], uy = p.pos[b + 1] - p.pos[a + 1], vx = p.pos[c] - p.pos[a], vy = p.pos[c + 1] - p.pos[a + 1];
      const z = ux * vy - uy * vx;
      nz[p.idx[i]] += z; nz[p.idx[i + 1]] += z; nz[p.idx[i + 2]] += z;
    }
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = (p.pos[i * 3] - lo[0]) / W, v = (hi[1] - p.pos[i * 3 + 1]) / H;
      const c = nz[i] >= 0 || !B || !bb ? sample(F, fb, u, v, mF) : sample(B, bb, 1 - u, v, mB);
      col[i * 3] = lin(c[0]); col[i * 3 + 1] = lin(c[1]); col[i * 3 + 2] = lin(c[2]);
    }
    p.attrs.color = new THREE.BufferAttribute(col, 3);
    p.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  }
}
