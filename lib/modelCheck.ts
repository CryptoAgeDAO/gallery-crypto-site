'use client';
// 3Dモデルの品質チェック（公開前の自動点検）。.glb を読み、重さ・大きさ・向き・穴・面の傷み・色・テクスチャを調べて、直し方を返す
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type Level = 'ok' | 'warn' | 'bad';
export type CheckItem = { key: string; level: Level; label: [string, string]; detail: [string, string]; fix?: [string, string] };
export type CheckReport = { items: CheckItem[]; score: number; stats: { mb: number; tris: number; meshes: number; materials: number; maxTex: number; sizeCm: [number, number, number]; holes: number; bigOpenings: number; nonManifold: number; degenerate: number } };

const MB = 1024 * 1024;

export async function checkModel(src: File | Blob | string): Promise<CheckReport> {
  const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
  const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) => new GLTFLoader().parse(buf, '', res as never, rej));
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const mb = buf.byteLength / MB;
  let tris = 0, meshes = 0, degenerate = 0, noNormals = 0, vColors = 0, textured = 0, tinted = 0;
  const mats = new Set<THREE.Material>();
  let maxTex = 0, texBytes = 0;
  const texSeen = new Set<THREE.Texture>();
  // 穴・縁・非多様体の辺は、同じ位置の点をまとめてから数える
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const diag = Math.max(size.x, size.y, size.z) || 1;
  const q = diag * 0.0004;
  const key = new Map<string, number>(); const P: number[] = [];
  const edges = new Map<string, number>();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    meshes++;
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position; if (!pos) return;
    if (!g.attributes.normal) noNormals++;
    if (g.attributes.color) vColors++;
    (Array.isArray(m.material) ? m.material : [m.material]).forEach((mt) => {
      mats.add(mt);
      const mm = mt as THREE.MeshStandardMaterial;
      if (mm.map) textured++;
      // 既定のグレー・白（色の指定なし）以外なら、素材の色がある
      if (mm.color) { const c = mm.color, neutral = Math.max(Math.abs(c.r - c.g), Math.abs(c.g - c.b), Math.abs(c.r - c.b)) < 0.03, l = (c.r + c.g + c.b) / 3; if (!neutral || !((l > 0.18 && l < 0.32) || l > 0.95)) tinted++; }
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
        const t = mm[k]; if (!t || texSeen.has(t)) continue; texSeen.add(t);
        const im = t.image as { width?: number; height?: number } | undefined;
        if (im?.width && im.height) { maxTex = Math.max(maxTex, im.width, im.height); texBytes += im.width * im.height * 4; }
      }
    });
    const ids = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const k = `${Math.round(v.x / q)},${Math.round(v.y / q)},${Math.round(v.z / q)}`;
      let id = key.get(k); if (id === undefined) { id = P.length / 3; key.set(k, id); P.push(v.x, v.y, v.z); }
      ids[i] = id;
    }
    const n = g.index ? g.index.count : pos.count;
    const at = (i: number) => (g.index ? g.index.getX(i) : i);
    for (let i = 0; i + 2 < n; i += 3) {
      tris++;
      const a = ids[at(i)], b = ids[at(i + 1)], c = ids[at(i + 2)];
      if (a === b || b === c || a === c) { degenerate++; continue; }
      for (const [x, y] of [[a, b], [b, c], [c, a]]) { const e = x < y ? `${x}_${y}` : `${y}_${x}`; edges.set(e, (edges.get(e) || 0) + 1); }
    }
  });
  // 縁の辺をつないで「口」を数える：小さい口＝穴、大きい口＝襟・裾・袖口
  let nonManifold = 0;
  const adj = new Map<number, number[]>();
  for (const [e, c] of edges) {
    if (c > 2) nonManifold++;
    if (c !== 1) continue;
    const [a, b] = e.split('_').map(Number);
    (adj.get(a) || adj.set(a, []).get(a)!).push(b);
    (adj.get(b) || adj.set(b, []).get(b)!).push(a);
  }
  const seen = new Set<number>();
  let holes = 0, bigOpenings = 0;
  for (const s of adj.keys()) {
    if (seen.has(s)) continue;
    let per = 0; const stack = [s]; seen.add(s);
    while (stack.length) {
      const x = stack.pop()!;
      for (const y of adj.get(x)!) {
        if (x < y) per += Math.hypot(P[x * 3] - P[y * 3], P[x * 3 + 1] - P[y * 3 + 1], P[x * 3 + 2] - P[y * 3 + 2]);
        if (!seen.has(y)) { seen.add(y); stack.push(y); }
      }
    }
    if (per < diag * 0.12) holes++; else bigOpenings++;
  }
  const cm = [size.x * 100, size.y * 100, size.z * 100] as [number, number, number];
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const items: CheckItem[] = [];
  const push = (it: CheckItem) => items.push(it);

  // 重さ
  push(mb > 50
    ? { key: 'size', level: 'bad', label: ['File size', 'ファイルの重さ'], detail: [`${r1(mb)} MB — over the 50 MB limit`, `${r1(mb)} MB ― 上限の 50MB を超えています`], fix: ['Run “Clean up a 3D scan” with fewer triangles (e.g. 100,000).', '「3Dスキャンを整える」で三角形の数を減らしてください（例：10万）。'] }
    : mb > 15
      ? { key: 'size', level: 'warn', label: ['File size', 'ファイルの重さ'], detail: [`${r1(mb)} MB — slow on phones`, `${r1(mb)} MB ― スマホでは開くのに時間がかかります`], fix: ['Aim for under 15 MB: fewer triangles or 2048 px textures.', '15MB 以下が目安です。三角形を減らすか、テクスチャを 2048px にしてください。'] }
      : { key: 'size', level: 'ok', label: ['File size', 'ファイルの重さ'], detail: [`${r1(mb)} MB`, `${r1(mb)} MB`] });
  // 三角形
  push(tris > 600000
    ? { key: 'tris', level: 'warn', label: ['Triangles', '三角形の数'], detail: [`${tris.toLocaleString()} — heavy to turn on phones`, `${tris.toLocaleString()} ― スマホで回すと重くなります`], fix: ['100k–200k is enough for the site.', 'サイト用は 10万〜20万で十分です。'] }
    : tris < 2000
      ? { key: 'tris', level: 'warn', label: ['Triangles', '三角形の数'], detail: [`${tris.toLocaleString()} — very coarse`, `${tris.toLocaleString()} ― かなり粗い形です`] }
      : { key: 'tris', level: 'ok', label: ['Triangles', '三角形の数'], detail: [tris.toLocaleString(), tris.toLocaleString()] });
  // 大きさ（実寸）
  const big = Math.max(...cm);
  push(big < 8 || big > 300
    ? { key: 'scale', level: 'bad', label: ['Real size', '実寸'], detail: [`${cm.map(Math.round).join(' × ')} cm — the units look wrong`, `${cm.map(Math.round).join(' × ')} cm ― 単位がずれているようです`], fix: ['Clean it up again with the right units (m / cm / mm) and the measured height.', '単位（m・cm・mm）と実物の高さを入れて、もう一度整えてください。'] }
    : big < 15 || big > 220
      ? { key: 'scale', level: 'warn', label: ['Real size', '実寸'], detail: [`${cm.map(Math.round).join(' × ')} cm — unusual for clothing`, `${cm.map(Math.round).join(' × ')} cm ― 服としては珍しい大きさです`], fix: ['Check it against the tape measure.', 'メジャーの寸法と見比べてください。'] }
      : { key: 'scale', level: 'ok', label: ['Real size', '実寸'], detail: [`W ${Math.round(cm[0])} × H ${Math.round(cm[1])} × D ${Math.round(cm[2])} cm`, `幅 ${Math.round(cm[0])} × 高さ ${Math.round(cm[1])} × 奥行 ${Math.round(cm[2])} cm`] });
  // 向き（服は横幅か高さが一番大きく、奥行が一番小さいのが普通）
  push(cm[2] > Math.max(cm[0], cm[1]) * 1.15
    ? { key: 'up', level: 'warn', label: ['Orientation', '向き'], detail: ['Deeper than it is wide or tall — it may be lying down or turned sideways', '奥行が幅や高さより大きく、寝ている・横を向いている可能性があります'], fix: ['Use the turn buttons (X ±90° / Y ±90°) in the scan clean-up.', 'スキャン整形の「回す」ボタン（X ±90°・Y ±90°）で直してください。'] }
    : { key: 'up', level: 'ok', label: ['Orientation', '向き'], detail: ['Upright', '立っています'] });
  // 穴
  push(holes > 20
    ? { key: 'holes', level: 'warn', label: ['Holes', '穴'], detail: [`${holes} small holes`, `小さな穴が ${holes} か所`], fix: ['Clean it up with “Fill small holes” on, or scan the missing areas again.', '「小さな穴を埋める」をオンにして整え直すか、抜けた所をもう一度スキャンしてください。'] }
    : { key: 'holes', level: 'ok', label: ['Holes', '穴'], detail: [holes ? `${holes} small (fine)` : 'None', holes ? `小さな穴 ${holes}（問題なし）` : 'なし'] });
  // 面の傷み
  const broken = nonManifold + degenerate;
  push(broken > Math.max(200, tris * 0.01)
    ? { key: 'mesh', level: 'warn', label: ['Surface', '面の状態'], detail: [`${nonManifold.toLocaleString()} tangled edges, ${degenerate.toLocaleString()} collapsed triangles`, `絡まった辺 ${nonManifold.toLocaleString()}・つぶれた三角形 ${degenerate.toLocaleString()}`], fix: ['Run it through the scan clean-up — it welds and tidies the surface.', 'スキャン整形に通すと、点をつなぎ直して面を整えます。'] }
    : { key: 'mesh', level: 'ok', label: ['Surface', '面の状態'], detail: ['Clean', 'きれい'] });
  // 色・テクスチャ
  push(!textured && !vColors && !tinted
    ? { key: 'color', level: 'warn', label: ['Colour', '色'], detail: ['No texture or colours — it will show in plain grey', 'テクスチャも色もなく、グレー一色で表示されます'], fix: ['Export the scan with its texture (GLB / OBJ + images).', 'スキャンアプリからテクスチャ付き（GLB、または OBJ と画像）で書き出してください。'] }
    : maxTex > 4096
      ? { key: 'color', level: 'warn', label: ['Texture', 'テクスチャ'], detail: [`${maxTex} px — more than phones need`, `${maxTex}px ― スマホには大きすぎます`], fix: ['2048 px is enough; the scan clean-up shrinks it.', '2048px で十分です。スキャン整形で縮められます。'] }
      : { key: 'color', level: 'ok', label: [textured ? 'Texture' : 'Colour', textured ? 'テクスチャ' : '色'], detail: [textured ? `${maxTex} px` : vColors ? 'Vertex colours' : 'Material colour', textured ? `${maxTex}px` : vColors ? '頂点カラー' : '素材の色'] });
  // 部品の数（多いと表示が遅い）
  push(meshes > 60
    ? { key: 'parts', level: 'warn', label: ['Parts', '部品の数'], detail: [`${meshes} separate parts — slower to draw`, `${meshes} 個に分かれていて、表示が遅くなります`], fix: ['Export as a single object (CLO: “Single object”).', '1つのオブジェクトとして書き出してください（CLO なら「単一オブジェクト」）。'] }
    : { key: 'parts', level: 'ok', label: ['Parts', '部品の数'], detail: [`${meshes} · materials ${mats.size}`, `${meshes} ・ 素材 ${mats.size}`] });
  if (noNormals) push({ key: 'normals', level: 'ok', label: ['Shading', '陰影'], detail: ['Normals are computed when shown', '表示のときに自動で計算します'] });
  void texBytes;

  const score = Math.max(0, 100 - items.reduce((n, i) => n + (i.level === 'bad' ? 35 : i.level === 'warn' ? 10 : 0), 0));
  root.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
  return { items, score, stats: { mb, tris, meshes, materials: mats.size, maxTex, sizeCm: cm, holes, bigOpenings, nonManifold, degenerate } };
}
