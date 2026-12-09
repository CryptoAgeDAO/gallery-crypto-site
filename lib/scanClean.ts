'use client';
// 3Dスキャンの整形（ブラウザの中だけで処理）。Blender 用ツール「GC Scan」と同じ手順：
// 読み込み → 単位をそろえる → 床・台を消して真っすぐに → 浮いた破片を消す → 表面をならす → 実寸 → 床に置く → 軽くする → GLB
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type CleanOpts = {
  units: 'auto' | 'm' | 'cm' | 'mm';
  floor: boolean;
  keep: number; // いちばん大きな部分に対する割合。これより小さい破片を消す
  smooth: number; // 表面をならす強さ 0〜10
  heightCm: number; // 0 なら変えない
  widthCm: number; // 全体の横幅（0 なら高さと同じ比率）
  depthCm: number; // 奥行（0 なら高さ・横幅と同じ比率）
  tris: number; // 目標の三角形数
  maxTex: number;
  cut?: boolean; // トルソーの首・ハンガーのフック・スタンドの棒を切る
  holes?: boolean; // 小さな穴を埋める
  front?: boolean; // 肩幅の向きを左右にそろえ、正面を手前に（推定）
};
export const DEFAULT_OPTS: CleanOpts = { units: 'auto', floor: true, keep: 0.04, smooth: 2, heightCm: 0, widthCm: 0, depthCm: 0, tris: 150000, maxTex: 2048, cut: true, holes: true, front: true };
export const SCAN_ACCEPT = '.glb,.gltf,.obj,.mtl,.ply,.stl,.fbx,.jpg,.jpeg,.png,.webp,.bin';

export type Part = { pos: Float32Array; idx: Uint32Array; attrs: Record<string, THREE.BufferAttribute>; material: THREE.Material };
export type Scan = { parts: Part[]; name: string };
export type Step = (msg: [string, string]) => Promise<void>;
export type Result = { file: File; log: [string, string][]; tris: number; sizeCm: [number, number, number]; mb: number };

const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------- 読み込み
export async function loadScan(files: File[]): Promise<Scan> {
  const byName = new Map(files.map((f) => [f.name.toLowerCase(), f]));
  const main = files.find((f) => /\.(glb|gltf|obj|ply|stl|fbx)$/i.test(f.name));
  if (!main) throw new Error('3D_FILE');
  const urls: string[] = [];
  const url = (f: File) => { const u = URL.createObjectURL(f); urls.push(u); return u; };
  // OBJ の .mtl やテクスチャ、glTF の .bin を一緒に選んだときは名前で探す
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((u) => {
    if (u.startsWith('blob:') || u.startsWith('data:')) return u;
    const base = decodeURIComponent(u.split(/[\\/]/).pop() || '').toLowerCase();
    const f = byName.get(base);
    return f ? url(f) : u;
  });
  const ext = main.name.split('.').pop()!.toLowerCase();
  let root: THREE.Object3D;
  try {
    if (ext === 'glb' || ext === 'gltf') root = (await new GLTFLoader(mgr).loadAsync(url(main))).scene;
    else if (ext === 'obj') {
      const ol = new OBJLoader(mgr);
      const mtl = files.find((f) => /\.mtl$/i.test(f.name));
      if (mtl) { const m = await new MTLLoader(mgr).loadAsync(url(mtl)); m.preload(); ol.setMaterials(m); }
      root = await ol.loadAsync(url(main));
    } else if (ext === 'ply') {
      const g = await new PLYLoader(mgr).loadAsync(url(main));
      root = g.index ? new THREE.Mesh(g, baseMat(g)) : new THREE.Points(g);
    } else if (ext === 'stl') {
      const g = await new STLLoader(mgr).loadAsync(url(main));
      root = new THREE.Mesh(g, baseMat(g));
    } else root = await new FBXLoader(mgr).loadAsync(url(main));
  } finally {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 30000);
  }
  root.updateMatrixWorld(true);
  const parts: Part[] = [];
  let points = 0;
  root.traverse((o) => {
    if ((o as THREE.Points).isPoints) points++;
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g0 = (m.geometry as THREE.BufferGeometry).clone().applyMatrix4(m.matrixWorld);
    // 三角形がばらばら（STL など）・UV のないものは、同じ位置の点をつないでおく（軽量化と破片の判定のため）
    if (!g0.getAttribute('uv') && !(g0.groups.length > 1)) { g0.deleteAttribute('normal'); g0 = mergeVertices(g0, 1e-7); }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const groups = g0.groups.length && Array.isArray(m.material) ? g0.groups : [{ start: 0, count: g0.index ? g0.index.count : g0.attributes.position.count, materialIndex: 0 }];
    const full = g0.index ? (g0.index.array as ArrayLike<number>) : null;
    for (const gr of groups) {
      const idx = new Uint32Array(gr.count);
      for (let i = 0; i < gr.count; i++) idx[i] = full ? full[gr.start + i] : gr.start + i;
      const attrs: Record<string, THREE.BufferAttribute> = {};
      for (const k of ['uv', 'color']) {
        const a = g0.getAttribute(k) as THREE.BufferAttribute | undefined;
        if (a) attrs[k] = new THREE.BufferAttribute(new Float32Array(Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize))), a.itemSize);
      }
      const p = g0.attributes.position;
      const pos = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); }
      let mat = mats[gr.materialIndex ?? 0] || mats[0];
      if (attrs.color && !(mat as THREE.MeshStandardMaterial).map) mat = baseMat(g0);
      parts.push({ pos, idx, attrs, material: mat });
    }
  });
  if (!parts.length || parts.every((p) => p.idx.length < 3)) throw new Error(points ? 'POINTS' : 'NO_MESH');
  return { parts, name: main.name.replace(/\.[^.]+$/, '') };
}

function baseMat(g: THREE.BufferGeometry) {
  const col = !!g.getAttribute('color');
  return new THREE.MeshStandardMaterial({ color: col ? 0xffffff : 0x8a8a8a, vertexColors: col, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
}

// ---------------------------------------------------------------- 共通
export function bbox(parts: Part[]) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const used = usedVerts(p);
    for (let i = 0; i < used.length; i++) { const v = used[i]; for (let k = 0; k < 3; k++) { const c = p.pos[v * 3 + k]; if (c < lo[k]) lo[k] = c; if (c > hi[k]) hi[k] = c; } }
  }
  return { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}
function usedVerts(p: Part) { const s = new Uint8Array(p.pos.length / 3); for (let i = 0; i < p.idx.length; i++) s[p.idx[i]] = 1; const out: number[] = []; for (let i = 0; i < s.length; i++) if (s[i]) out.push(i); return out; }
function transform(parts: Part[], m: THREE.Matrix4) {
  const v = new THREE.Vector3();
  for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) { v.set(p.pos[i], p.pos[i + 1], p.pos[i + 2]).applyMatrix4(m); p.pos[i] = v.x; p.pos[i + 1] = v.y; p.pos[i + 2] = v.z; }
}
export const triCount = (s: Scan) => s.parts.reduce((n, p) => n + p.idx.length / 3, 0);

// ---------------------------------------------------------------- 単位
function units(s: Scan, u: CleanOpts['units']): [string, string] {
  const d = Math.max(...bbox(s.parts).size);
  const T = { m: 1, cm: 0.01, mm: 0.001 } as const;
  const pick = u !== 'auto' ? u : (Object.keys(T) as (keyof typeof T)[]).reduce((a, b) => (Math.abs(Math.log(d * T[a] / 0.6)) <= Math.abs(Math.log(d * T[b] / 0.6)) ? a : b));
  if (T[pick] !== 1) transform(s.parts, new THREE.Matrix4().makeScale(T[pick], T[pick], T[pick]));
  const cm = (d * T[pick] * 100).toFixed(1);
  return [`Units: ${pick}${u === 'auto' ? ' (auto)' : ''} — longest side ${cm} cm`, `単位：${pick}${u === 'auto' ? '（自動判定）' : ''} ― 最大辺 ${cm} cm`];
}

// ---------------------------------------------------------------- 床・台
function sample(parts: Part[], n: number) {
  const all: number[] = [];
  const total = parts.reduce((s, p) => s + p.pos.length / 3, 0);
  const step = Math.max(1, Math.floor(total / n));
  let c = 0;
  for (const p of parts) for (let i = 0; i < p.pos.length / 3; i++) if (c++ % step === 0) all.push(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]);
  return new Float32Array(all);
}
function fitPlane(P: Float32Array, thr: number, seed: number) {
  let rnd = seed * 9301 + 49297;
  const r = () => { rnd = (rnd * 9301 + 49297) % 233280; return rnd / 233280; };
  const n = P.length / 3;
  let best = { cnt: 0, nx: 0, ny: 1, nz: 0, d: 0 };
  for (let it = 0; it < 300; it++) {
    const a = Math.floor(r() * n) * 3, b = Math.floor(r() * n) * 3, c = Math.floor(r() * n) * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz); if (l < 1e-12) continue;
    nx /= l; ny /= l; nz /= l;
    const d = nx * P[a] + ny * P[a + 1] + nz * P[a + 2];
    let cnt = 0;
    for (let i = 0; i < P.length; i += 3) if (Math.abs(nx * P[i] + ny * P[i + 1] + nz * P[i + 2] - d) < thr) cnt++;
    if (cnt > best.cnt) best = { cnt, nx, ny, nz, d };
  }
  return best;
}
// 平面の当てはめ直し（内側の点の共分散の最小固有ベクトル）
function refinePlane(P: Float32Array, pl: { nx: number; ny: number; nz: number; d: number }, thr: number) {
  let cx = 0, cy = 0, cz = 0, n = 0;
  for (let i = 0; i < P.length; i += 3) if (Math.abs(pl.nx * P[i] + pl.ny * P[i + 1] + pl.nz * P[i + 2] - pl.d) < thr) { cx += P[i]; cy += P[i + 1]; cz += P[i + 2]; n++; }
  cx /= n; cy /= n; cz /= n;
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < P.length; i += 3) if (Math.abs(pl.nx * P[i] + pl.ny * P[i + 1] + pl.nz * P[i + 2] - pl.d) < thr) {
    const x = P[i] - cx, y = P[i + 1] - cy, z = P[i + 2] - cz;
    C[0] += x * x; C[1] += x * y; C[2] += x * z; C[4] += y * y; C[5] += y * z; C[8] += z * z;
  }
  C[3] = C[1]; C[6] = C[2]; C[7] = C[5];
  // 逆べき乗法で最小固有ベクトル
  const M = new THREE.Matrix3().fromArray(C).transpose();
  const eps = (C[0] + C[4] + C[8]) * 1e-9 + 1e-12;
  const Mi = M.clone(); Mi.elements[0] += eps; Mi.elements[4] += eps; Mi.elements[8] += eps; Mi.invert();
  const v = new THREE.Vector3(pl.nx, pl.ny, pl.nz);
  for (let k = 0; k < 30; k++) v.applyMatrix3(Mi).normalize();
  return { n: v, c: new THREE.Vector3(cx, cy, cz) };
}
function removeFloor(s: Scan): [string, string] {
  const P = sample(s.parts, 50000);
  const b = bbox(s.parts);
  const diag = Math.hypot(...b.size), thr = diag * 0.005;
  let pool = P;
  for (let attempt = 0; attempt < 6 && pool.length > 300; attempt++) {
    const pl = fitPlane(pool, thr, attempt + 1);
    if (!pl.cnt) break;
    const { n, c } = refinePlane(pool, pl, thr);
    let on = 0, pos = 0, neg = 0;
    for (let i = 0; i < P.length; i += 3) { const d = (P[i] - c.x) * n.x + (P[i + 1] - c.y) * n.y + (P[i + 2] - c.z) * n.z; if (Math.abs(d) < thr * 1.5) on++; else if (d > 0) pos++; else neg++; }
    const share = on / (P.length / 3), side = pos >= neg ? 1 : -1, oneSided = Math.max(pos, neg) / Math.max(1, pos + neg);
    if (share < 0.04) break;
    if (oneSided >= 0.97) {
      n.multiplyScalar(side);
      // 床と、その下にあるものの三角形を消す
      for (const p of s.parts) {
        const kill = new Uint8Array(p.pos.length / 3);
        for (let i = 0; i < kill.length; i++) { const d = ((p.pos[i * 3] - c.x) * n.x + (p.pos[i * 3 + 1] - c.y) * n.y + (p.pos[i * 3 + 2] - c.z) * n.z); if (d < thr * 2.5) kill[i] = 1; }
        p.idx = filterTris(p.idx, (a, b2, c2) => !(kill[a] || kill[b2] || kill[c2]));
      }
      const q = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
      transform(s.parts, new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z).premultiply(new THREE.Matrix4().makeRotationFromQuaternion(q)));
      const deg = Math.round(THREE.MathUtils.radToDeg(n.angleTo(new THREE.Vector3(0, 1, 0))));
      return [`Floor / table removed (${Math.round(share * 100)}% of the scan), straightened by ${deg}°`, `床・台を削除（全体の ${Math.round(share * 100)}%）・床が真下になるよう ${deg}° 補正`];
    }
    // この平面（服の一部など）を外して次を探す
    const next: number[] = [];
    for (let i = 0; i < pool.length; i += 3) if (Math.abs((pool[i] - c.x) * n.x + (pool[i + 1] - c.y) * n.y + (pool[i + 2] - c.z) * n.z) >= thr * 1.5) next.push(pool[i], pool[i + 1], pool[i + 2]);
    pool = new Float32Array(next);
  }
  return ['No floor found (left as is)', '床・台は見つかりませんでした（そのまま）'];
}
function filterTris(idx: Uint32Array, keep: (a: number, b: number, c: number) => boolean) {
  const out = new Uint32Array(idx.length); let n = 0;
  for (let i = 0; i < idx.length; i += 3) if (keep(idx[i], idx[i + 1], idx[i + 2])) { out[n++] = idx[i]; out[n++] = idx[i + 1]; out[n++] = idx[i + 2]; }
  return out.slice(0, n);
}

// ---------------------------------------------------------------- 溶接（テクスチャの継ぎ目で分かれた点を同じ点として扱う）
function weld(s: Scan) {
  const b = bbox(s.parts);
  const q = Math.max(...b.size) * 0.0004 || 1e-6;
  const map = new Map<string, number>();
  const ids: Int32Array[] = [];
  const cpos: number[] = [];
  for (const p of s.parts) {
    const id = new Int32Array(p.pos.length / 3);
    for (let i = 0; i < id.length; i++) {
      const k = `${Math.round(p.pos[i * 3] / q)},${Math.round(p.pos[i * 3 + 1] / q)},${Math.round(p.pos[i * 3 + 2] / q)}`;
      let w = map.get(k);
      if (w === undefined) { w = cpos.length / 3; map.set(k, w); cpos.push(p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]); }
      id[i] = w;
    }
    ids.push(id);
  }
  return { ids, count: cpos.length / 3, pos: new Float32Array(cpos) };
}

// ---------------------------------------------------------------- 破片
function keepMain(s: Scan, ratio: number): [string, string] {
  const W = weld(s);
  const par = new Int32Array(W.count).map((_, i) => i);
  const find = (x: number) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const uni = (a: number, b: number) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.idx.length; i += 3) { uni(id[p.idx[i]], id[p.idx[i + 1]]); uni(id[p.idx[i]], id[p.idx[i + 2]]); } });
  const size = new Map<number, number>();
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.idx.length; i += 3) { const r = find(id[p.idx[i]]); size.set(r, (size.get(r) || 0) + 1); } });
  const big = Math.max(...size.values());
  const keep = new Set([...size].filter(([, n]) => n >= big * ratio).map(([r]) => r));
  const dropped = size.size - keep.size;
  let dropTris = 0;
  s.parts.forEach((p, k) => {
    const id = W.ids[k]; const before = p.idx.length;
    p.idx = filterTris(p.idx, (a) => keep.has(find(id[a])));
    dropTris += (before - p.idx.length) / 3;
  });
  return [`Floating bits removed: ${dropped} (${dropTris.toLocaleString()} triangles) · kept ${keep.size} part(s)`, `浮いた破片を ${dropped} 個削除（三角形 ${dropTris.toLocaleString()}）・残した部分 ${keep.size}`];
}

// ---------------------------------------------------------------- 表面をならす（Taubin：縮まないならし方）
function smooth(s: Scan, strength: number): [string, string] | null {
  if (strength <= 0) return null;
  const W = weld(s);
  const nb: Set<number>[] = Array.from({ length: W.count }, () => new Set<number>());
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.idx.length; i += 3) { const a = id[p.idx[i]], b = id[p.idx[i + 1]], c = id[p.idx[i + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); } });
  // 縁（穴・裾・袖口）の点は動かさない
  const edgeCount = new Map<string, number>();
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.idx.length; i += 3) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) { const a = id[p.idx[i + u]], b = id[p.idx[i + v]]; const key = a < b ? `${a}_${b}` : `${b}_${a}`; edgeCount.set(key, (edgeCount.get(key) || 0) + 1); } });
  const border = new Uint8Array(W.count);
  for (const [k, n] of edgeCount) if (n === 1) { const [a, b] = k.split('_').map(Number); border[a] = border[b] = 1; }
  const P = W.pos, T = new Float32Array(P.length);
  const pass = (f: number) => {
    for (let i = 0; i < W.count; i++) {
      const ns = nb[i];
      if (border[i] || !ns.size) { T[i * 3] = P[i * 3]; T[i * 3 + 1] = P[i * 3 + 1]; T[i * 3 + 2] = P[i * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (const j of ns) { x += P[j * 3]; y += P[j * 3 + 1]; z += P[j * 3 + 2]; }
      const m = ns.size;
      T[i * 3] = P[i * 3] + f * (x / m - P[i * 3]); T[i * 3 + 1] = P[i * 3 + 1] + f * (y / m - P[i * 3 + 1]); T[i * 3 + 2] = P[i * 3 + 2] + f * (z / m - P[i * 3 + 2]);
    }
    P.set(T);
  };
  for (let it = 0; it < Math.round(strength); it++) { pass(0.5); pass(-0.53); }
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.pos.length / 3; i++) { const w = id[i]; p.pos[i * 3] = P[w * 3]; p.pos[i * 3 + 1] = P[w * 3 + 1]; p.pos[i * 3 + 2] = P[w * 3 + 2]; } });
  return [`Surface smoothed (strength ${strength})`, `表面のデコボコをならした（強さ ${strength}）`];
}

// ---------------------------------------------------------------- 向き・実寸・置く
export function rotateScan(s: Scan, axis: 'x' | 'y' | 'z', deg: number) {
  const m = new THREE.Matrix4();
  const r = THREE.MathUtils.degToRad(deg);
  if (axis === 'x') m.makeRotationX(r); else if (axis === 'y') m.makeRotationY(r); else m.makeRotationZ(r);
  transform(s.parts, m); ground(s);
}
// 実寸：高さ（着丈）・横幅・奥行をそれぞれ入れると、その方向ごとに合わせる。1つだけなら形の比率は変えない
// 着丈を「表面の長さ」で測る：肩のいちばん高い所（首の付け根）を通る縦の断面で、前身頃の表面をたどった長さ（m）。
// 布は伸び縮みしないので、平置きで測った着丈と同じになる。トルソーに着せても、ハンガーに掛けても変わらない。
// （高さで合わせると、トルソーでは胸の前に回り込む分だけ短く測れ、3Dが大きくなりすぎる）
export function surfaceLength(parts: Part[]): { m: number; x: number } | null {
  const b = bbox(parts);
  const [W, H] = b.size;
  if (W <= 0 || H <= 0) return null;
  // いちばん高い点のx（肩の首の付け根）。真ん中なら（後ろ衿など）少し横にずらす
  let top = -Infinity, x0 = 0;
  for (const p of parts) for (let i = 0; i < p.idx.length; i++) { const v = p.idx[i] * 3; if (p.pos[v + 1] > top) { top = p.pos[v + 1]; x0 = p.pos[v]; } }
  const cx = (b.lo[0] + b.hi[0]) / 2;
  if (Math.abs(x0 - cx) < W * 0.04) x0 = cx + W * 0.12;
  // 縦の断面 x = x0 と三角形の交わりを、表面に沿ってつなぐ（三角形ごとの線分は、交わる辺を共有して1本の線になる）
  const pt = new Map<number, [number, number]>(), adj = new Map<number, number[]>();
  const nv = Math.max(...parts.map((p) => p.pos.length / 3)) + 1;
  parts.forEach((p, pi) => {
    for (let t = 0; t < p.idx.length; t += 3) {
      const ids = [p.idx[t], p.idx[t + 1], p.idx[t + 2]], hit: number[] = [];
      for (let e = 0; e < 3; e++) {
        const i = ids[e], j = ids[(e + 1) % 3], a = i * 3, c = j * 3, xa = p.pos[a] - x0, xc = p.pos[c] - x0;
        if ((xa > 0) === (xc > 0) || xa === xc) continue;
        const key = (pi * nv + Math.min(i, j)) * nv + Math.max(i, j);
        if (!pt.has(key)) { const f = xa / (xa - xc); pt.set(key, [p.pos[a + 1] + f * (p.pos[c + 1] - p.pos[a + 1]), p.pos[a + 2] + f * (p.pos[c + 2] - p.pos[a + 2])]); }
        hit.push(key);
      }
      if (hit.length === 2) { for (const [u, v] of [[hit[0], hit[1]], [hit[1], hit[0]]]) { const l = adj.get(u) || []; l.push(v); adj.set(u, l); } }
    }
  });
  if (pt.size < 20) return null;
  const walk = (start: number, first: number) => {
    const path = [start]; let prev = start, cur = first; const seen = new Set([start]);
    while (cur !== undefined && !seen.has(cur)) {
      path.push(cur); seen.add(cur);
      const nx = (adj.get(cur) || []).find((k) => k !== prev && !seen.has(k));
      prev = cur; cur = nx as number;
    }
    return path.map((k) => pt.get(k)!);
  };
  // いちばん高い数点から、前（z が大きい方）へたどった道のうち、いちばん前側を通るものを使う
  const tops = [...pt.entries()].sort((p, q) => q[1][0] - p[1][0]).slice(0, 6);
  let best: [number, number][] | null = null, bestZ = -Infinity;
  for (const [k] of tops) for (const n of adj.get(k) || []) {
    let path = walk(k, n);
    // 裾（いちばん低い所）で止める
    let lo = 0; path.forEach((q, i) => { if (q[0] < path[lo][0]) lo = i; }); path = path.slice(0, lo + 1);
    const mz = path.reduce((s2, q) => s2 + q[1], 0) / path.length;
    if (path.length > 10 && (b.hi[1] - path[path.length - 1][0]) > H * 0.8 && mz > bestZ) { bestZ = mz; best = path; }
  }
  if (!best) return null;
  // スキャンの雑音でぎざぎざになった分を、表面に沿って約2cmの幅でならす（両端は動かさない）
  let raw = 0; for (let i = 1; i < best.length; i++) raw += Math.hypot(best[i][0] - best[i - 1][0], best[i][1] - best[i - 1][1]);
  const half = Math.max(1, Math.round((0.01 * (H > 5 ? 100 : 1)) / (raw / best.length)));
  const sm = best.map((_, i) => { const h = Math.min(half, i, best!.length - 1 - i); let y = 0, z = 0; for (let j = i - h; j <= i + h; j++) { y += best![j][0]; z += best![j][1]; } return [y / (2 * h + 1), z / (2 * h + 1)] as [number, number]; });
  let L = 0; for (let i = 1; i < sm.length; i++) L += Math.hypot(sm[i][0] - sm[i - 1][0], sm[i][1] - sm[i - 1][1]);
  return { m: L, x: x0 };
}

function realSize(s: Scan, H: number, W = 0, D = 0): [string, string] | null {
  const [w, h, d] = bbox(s.parts).size.map((v) => v * 100);
  if (!(H || W || D) || h <= 0) return null;
  // 着丈は表面の長さで合わせる（求められないときだけ、高さで合わせる）
  const sl = H ? surfaceLength(s.parts) : null;
  const ref = sl && sl.m * 100 > h * 0.9 && sl.m * 100 < h * 1.6 ? sl.m * 100 : h;
  const ky = H ? H / ref : 0, kx = W && w > 0 ? W / w : 0, kz = D && d > 0 ? D / d : 0;
  const known = [kx, ky, kz].filter((v) => v > 0);
  const base = known.reduce((a, b) => a + b, 0) / known.length;
  const sx = kx || base, sy = ky || base, sz = kz || base;
  transform(s.parts, new THREE.Matrix4().makeScale(sx, sy, sz));
  const f = (v: number) => v.toFixed(1);
  const how: [string, string] = H ? (ref !== h ? [` (length along the surface ${f(ref)} cm → ${f(H)} cm)`, `（着丈を表面の長さで ${f(ref)} → ${f(H)} cm に）`] : [' (by height)', '（高さで合わせました）']) : ['', ''];
  return [`Real size: W ${f(w)}→${f(w * sx)} · H ${f(h)}→${f(h * sy)} · D ${f(d)}→${f(d * sz)} cm${how[0]}`, `実寸：幅 ${f(w)}→${f(w * sx)}・高さ ${f(h)}→${f(h * sy)}・奥行 ${f(d)}→${f(d * sz)} cm${how[1]}`];
}
export function scaleScan(s: Scan, sx: number, sy: number, sz: number) {
  transform(s.parts, new THREE.Matrix4().makeScale(sx, sy, sz)); ground(s);
}
// 2点の実寸から、方向ごとの倍率を求める（最小二乗）。
// 各組の (dx,dy,dz) と実寸 L から dx²·a + dy²·b + dz²·c = L²（a=sx², b=sy², c=sz²）を解く。
// 組が少ない・方向が偏っているときは、そろって伸び縮みする1つの倍率にする。
export type Pair = { a: [number, number, number]; b: [number, number, number]; cm: number };
export function solvePairs(pairs: Pair[]): { sx: number; sy: number; sz: number; uniform: boolean; err: number[] } {
  const ok = pairs.filter((p) => p.cm > 0 && dist(p.a, p.b) > 1e-6);
  if (!ok.length) return { sx: 1, sy: 1, sz: 1, uniform: true, err: [] };
  const rows = ok.map((p) => { const d = [0, 1, 2].map((i) => (p.b[i] - p.a[i]) * 100); return { v: d.map((x) => x * x), L2: p.cm * p.cm }; });
  const uni = () => { const k = Math.sqrt(rows.reduce((n, r) => n + r.L2, 0) / rows.reduce((n, r) => n + r.v[0] + r.v[1] + r.v[2], 0)); return { sx: k, sy: k, sz: k }; };
  let out = uni(); let uniform = true;
  if (ok.length >= 3) {
    // 正規方程式 (VᵀV) x = Vᵀ L²
    const M = [0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((n, r) => n + r.v[i] * r.v[j], 0)));
    const y = [0, 1, 2].map((i) => rows.reduce((n, r) => n + r.v[i] * r.L2, 0));
    const x = solve3(M, y);
    if (x && x.every((v) => v > 0)) {
      const s3 = x.map(Math.sqrt), k = uni().sx;
      // 極端な値（方向の情報が足りない）は使わない
      if (s3.every((v) => v / k > 0.6 && v / k < 1.6)) { out = { sx: s3[0], sy: s3[1], sz: s3[2] }; uniform = false; }
    }
  }
  const err = rows.map((r) => Math.sqrt(r.v[0] * out.sx ** 2 + r.v[1] * out.sy ** 2 + r.v[2] * out.sz ** 2) - Math.sqrt(r.L2));
  return { ...out, uniform, err };
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function solve3(M: number[][], y: number[]): number[] | null {
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(M); if (Math.abs(D) < 1e-12) return null;
  return [0, 1, 2].map((c) => det(M.map((r, i) => r.map((v, j) => (j === c ? y[i] : v)))) / D);
}
export function ground(s: Scan) {
  const b = bbox(s.parts);
  transform(s.parts, new THREE.Matrix4().makeTranslation(-(b.lo[0] + b.hi[0]) / 2, -b.lo[1], -(b.lo[2] + b.hi[2]) / 2));
}
export const sizeCm = (s: Scan) => bbox(s.parts).size.map((v) => Math.round(v * 1000) / 10) as [number, number, number];


// ---------------------------------------------------------------- トルソーの首・ハンガー・スタンドを切る
// 高さ方向に輪切りにして幅を測る。いちばん上（下）に「細い柱」があり、そこから急に服の幅に広がるなら、その柱を切る。
// （キャップの頭頂のように少しずつ細くなる形は切らない）
function cutPosts(s: Scan): [string, string] | null {
  const b = bbox(s.parts);
  const H = b.size[1]; if (H <= 0) return null;
  const N = 100;
  const lo = new Float64Array(N * 2).fill(Infinity), hi = new Float64Array(N * 2).fill(-Infinity);
  for (const p of s.parts) for (let i = 0; i < p.idx.length; i++) {
    const v = p.idx[i] * 3, k = Math.min(N - 1, Math.max(0, Math.floor(((p.pos[v + 1] - b.lo[1]) / H) * N)));
    const x = p.pos[v], z = p.pos[v + 2];
    if (x < lo[k * 2]) lo[k * 2] = x; if (x > hi[k * 2]) hi[k * 2] = x;
    if (z < lo[k * 2 + 1]) lo[k * 2 + 1] = z; if (z > hi[k * 2 + 1]) hi[k * 2 + 1] = z;
  }
  const w = Array.from({ length: N }, (_, k) => (isFinite(lo[k * 2]) ? Math.max(hi[k * 2] - lo[k * 2], hi[k * 2 + 1] - lo[k * 2 + 1]) : 0));
  const W = Math.max(...w);
  const find = (from: number, dir: 1 | -1) => {
    // from から内側へ：細い（35% 未満）区間 → 4 区間以内に 60% 以上へ広がる
    let k = from; const narrow: number[] = [];
    while (k >= 0 && k < N && w[k] < W * 0.35) { narrow.push(k); k += dir; }
    if (narrow.length < 3) return null; // 3% 未満の高さなら柱ではない
    let j = k, steps = 0;
    while (j >= 0 && j < N && w[j] < W * 0.6 && steps < 5) { j += dir; steps++; }
    if (!(j >= 0 && j < N && w[j] >= W * 0.6)) return null;
    return k; // 切る位置（この区間から服）
  };
  const top = find(N - 1, -1), bot = find(0, 1);
  if (top === null && bot === null) return null;
  const yTop = top === null ? Infinity : b.lo[1] + ((top + 1) / N) * H;
  const yBot = bot === null ? -Infinity : b.lo[1] + (bot / N) * H;
  let n = 0;
  for (const p of s.parts) {
    const before = p.idx.length;
    p.idx = filterTris(p.idx, (a, c, d) => {
      const ys = [p.pos[a * 3 + 1], p.pos[c * 3 + 1], p.pos[d * 3 + 1]];
      return !(ys.every((y) => y > yTop) || ys.every((y) => y < yBot));
    });
    n += (before - p.idx.length) / 3;
  }
  const what: [string, string][] = [];
  if (top !== null) what.push(['the post above (mannequin neck / hanger hook)', '上の柱（トルソーの首・ハンガーのフック）']);
  if (bot !== null) what.push(['the post below (stand)', '下の柱（スタンドの棒）']);
  return [`Cut ${what.map((x) => x[0]).join(' and ')} — ${n.toLocaleString()} triangles`, `${what.map((x) => x[1]).join('と')}を切りました（三角形 ${n.toLocaleString()}）`];
}

// ---------------------------------------------------------------- 小さな穴を埋める（襟ぐり・裾・袖口のような大きな口はそのまま）
function fillHoles(s: Scan): [string, string] | null {
  const W = weld(s);
  const diag = Math.max(...bbox(s.parts).size);
  // 向きつきの辺 a→b のうち、逆向き b→a が無いものが縁
  const dir = new Map<string, [number, number, number]>(); // key a_b → [part, 元の頂点a, 元の頂点b]
  s.parts.forEach((p, k) => { const id = W.ids[k]; for (let i = 0; i < p.idx.length; i += 3) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) { const a = p.idx[i + u], c = p.idx[i + v]; dir.set(`${id[a]}_${id[c]}`, [k, a, c]); } });
  const next = new Map<number, { to: number; part: number; va: number }>();
  for (const [key, [k, a]] of dir) { const [x, y] = key.split('_').map(Number); if (!dir.has(`${y}_${x}`) && x !== y) next.set(x, { to: y, part: k, va: a }); }
  const seen = new Set<number>();
  let holes = 0, tris = 0;
  const add: Map<number, number[]> = new Map();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: { w: number; part: number; va: number }[] = [];
    let cur = start, ok = true;
    while (true) {
      const e = next.get(cur); if (!e || seen.has(cur)) { ok = e !== undefined && cur === start && loop.length > 0; break; }
      seen.add(cur); loop.push({ w: cur, part: e.part, va: e.va }); cur = e.to;
      if (loop.length > 80) { ok = false; break; }
    }
    if (!ok || loop.length < 3) continue;
    let per = 0;
    for (let i = 0; i < loop.length; i++) { const a = loop[i].w * 3, c = loop[(i + 1) % loop.length].w * 3; per += Math.hypot(W.pos[a] - W.pos[c], W.pos[a + 1] - W.pos[c + 1], W.pos[a + 2] - W.pos[c + 2]); }
    if (per > diag * 0.12) continue; // 大きな口（襟・裾・袖口）は残す
    const part = loop[0].part;
    if (loop.some((l) => l.part !== part)) continue;
    const arr = add.get(part) || [];
    for (let i = 1; i < loop.length - 1; i++) { arr.push(loop[0].va, loop[i + 1].va, loop[i].va); tris++; }
    add.set(part, arr); holes++;
  }
  for (const [k, arr] of add) { const p = s.parts[k]; const out = new Uint32Array(p.idx.length + arr.length); out.set(p.idx); out.set(arr, p.idx.length); p.idx = out; }
  if (!holes) return null;
  return [`Filled ${holes} small hole(s) (${tris} triangles)`, `小さな穴を ${holes} か所埋めました（三角形 ${tris}）`];
}

// ---------------------------------------------------------------- 正面を手前に（推定）
// 肩幅（いちばん広い向き）を左右にそろえ、衿の後ろが高い（前衿が深い）ことから前後を決める
function faceFront(s: Scan): [string, string] | null {
  const b = bbox(s.parts);
  let n = 0, mx = 0, mz = 0, sxx = 0, szz = 0, sxz = 0;
  const yb = b.lo[1] + b.size[1] * 0.6;
  for (const p of s.parts) for (let i = 0; i < p.pos.length; i += 9) { const y = p.pos[i + 1]; if (y < yb) continue; mx += p.pos[i]; mz += p.pos[i + 2]; n++; }
  if (n < 50) return null;
  mx /= n; mz /= n;
  for (const p of s.parts) for (let i = 0; i < p.pos.length; i += 9) { if (p.pos[i + 1] < yb) continue; const x = p.pos[i] - mx, z = p.pos[i + 2] - mz; sxx += x * x; szz += z * z; sxz += x * z; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz); // 肩の向き（x 軸からの角度）
  let rot = -ang;
  transform(s.parts, new THREE.Matrix4().makeRotationY(rot));
  // いちばん上 6% の点（後ろ衿）の奥行の位置：後ろが高いので、平均が後ろ寄り
  const b2 = bbox(s.parts), cz = (b2.lo[2] + b2.hi[2]) / 2, yt = b2.hi[1] - b2.size[1] * 0.06;
  let tz = 0, tn = 0;
  for (const p of s.parts) for (let i = 0; i < p.pos.length; i += 3) if (p.pos[i + 1] > yt) { tz += p.pos[i + 2] - cz; tn++; }
  const flip = tn > 10 && tz / tn > b2.size[2] * 0.03;
  if (flip) { transform(s.parts, new THREE.Matrix4().makeRotationY(Math.PI)); rot += Math.PI; }
  const deg = Math.round(((THREE.MathUtils.radToDeg(rot) % 360) + 540) % 360 - 180);
  if (Math.abs(deg) < 2) return ['Front already facing the camera', '正面はすでに手前向きでした'];
  return [`Turned ${deg}° so the front faces the camera (estimated from the collar)`, `正面が手前に来るよう ${deg}° 回しました（衿の高さから推定）`];
}

// ---------------------------------------------------------------- 軽くする
async function decimate(s: Scan, target: number): Promise<[string, string]> {
  const n0 = triCount(s);
  if (n0 <= target) return [`Triangles: ${n0.toLocaleString()} (no reduction needed)`, `三角形 ${n0.toLocaleString()}（減らす必要なし）`];
  const { MeshoptSimplifier: MS } = await import('meshoptimizer');
  await MS.ready;
  for (const p of s.parts) {
    if (p.idx.length < 30) continue;
    const want = Math.max(12, Math.floor((p.idx.length / 3) * (target / n0)) * 3);
    let [out] = MS.simplify(p.idx, p.pos, 3, want, 0.02, ['LockBorder']);
    if (out.length > want * 1.6) [out] = MS.simplify(p.idx, p.pos, 3, want, 0.02);
    p.idx = out;
  }
  return [`Lighter: ${n0.toLocaleString()} → ${triCount(s).toLocaleString()} triangles`, `軽量化：三角形 ${n0.toLocaleString()} → ${triCount(s).toLocaleString()}`];
}

// ---------------------------------------------------------------- 形にして書き出す
export function toObject(s: Scan): THREE.Group {
  const g = new THREE.Group(); g.name = s.name || 'GC_Scan';
  for (const p of s.parts) {
    if (!p.idx.length) continue;
    const used = usedVerts(p); const remap = new Int32Array(p.pos.length / 3).fill(-1); used.forEach((v, i) => (remap[v] = i));
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(used.length * 3); used.forEach((v, i) => { pos[i * 3] = p.pos[v * 3]; pos[i * 3 + 1] = p.pos[v * 3 + 1]; pos[i * 3 + 2] = p.pos[v * 3 + 2]; });
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    for (const [k, a] of Object.entries(p.attrs)) {
      const arr = new Float32Array(used.length * a.itemSize);
      used.forEach((v, i) => { for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = (a.array as Float32Array)[v * a.itemSize + c]; });
      geo.setAttribute(k, new THREE.BufferAttribute(arr, a.itemSize));
    }
    const idx = new Uint32Array(p.idx.length); for (let i = 0; i < p.idx.length; i++) idx[i] = remap[p.idx[i]];
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    // テクスチャは JPEG で書き出す（PNG より数倍軽い）
    const mt = p.material as THREE.MeshStandardMaterial;
    if (mt.map) mt.map.userData = { ...mt.map.userData, mimeType: 'image/jpeg' };
    const m = new THREE.Mesh(geo, p.material); m.name = 'scan';
    g.add(m);
  }
  return g;
}

export function exportGLB(obj: THREE.Object3D, maxTex: number): Promise<ArrayBuffer> {
  return new Promise((res, rej) => new GLTFExporter().parse(obj, (r) => res(r as ArrayBuffer), (e) => rej(e), { binary: true, maxTextureSize: maxTex, onlyVisible: true }));
}

// ---------------------------------------------------------------- まとめて
export async function cleanScan(s: Scan, o: CleanOpts, step: Step): Promise<Result> {
  const log: [string, string][] = [];
  const say = async (m: [string, string] | null) => { if (m) { log.push(m); await step(m); } await tick(); };
  await say([`Loaded: ${triCount(s).toLocaleString()} triangles in ${s.parts.length} part(s)`, `読み込み：三角形 ${triCount(s).toLocaleString()}・${s.parts.length} パーツ`]);
  await say(units(s, o.units));
  if (o.floor) await say(removeFloor(s));
  await say(keepMain(s, o.keep));
  if (o.cut !== false) { const c = cutPosts(s); if (c) { await say(c); await say(keepMain(s, o.keep)); } }
  if (o.holes !== false) await say(fillHoles(s));
  await say(smooth(s, o.smooth));
  if (o.front !== false) await say(faceFront(s));
  await say(realSize(s, o.heightCm, o.widthCm, o.depthCm));
  ground(s);
  await say(await decimate(s, o.tris));
  const buf = await exportGLB(toObject(s), o.maxTex);
  const mb = buf.byteLength / 1024 / 1024;
  const sz = sizeCm(s);
  await say([`Size: W ${sz[0]} × H ${sz[1]} × D ${sz[2]} cm · ${mb.toFixed(1)} MB`, `大きさ：幅 ${sz[0]} × 高さ ${sz[1]} × 奥行 ${sz[2]} cm ・ ${mb.toFixed(1)} MB`]);
  const file = new File([buf], `${s.name || 'scan'}_GC.glb`, { type: 'model/gltf-binary' });
  return { file, log, tris: triCount(s), sizeCm: sz, mb };
}
