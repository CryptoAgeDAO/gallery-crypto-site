// 写真から「CLO 3D 用のキット」をつくる：服の輪郭をパターン（DXF・AAMA形式、mm）にし、写真を生地の画像（PNG）にする。
// CLO では「ファイル ▶ インポート ▶ DXF（AAMA/ASTM）」で前身頃・後身頃が並ぶ。縫い合わせてハンガーに掛け、そのまま編集できる。
// 大きさ：精密モードの写真（px/mm がわかる）なら実寸、そうでなければ着丈（cm）から。
import { zipSync, strToU8 } from 'fflate';
import { layerOf } from './make3d';
import type { Layer } from '@/components/GhostMannequin';

type Pt = [number, number];
export type KitIn = { front: Blob; back?: Blob | null; pxPerMm?: number; lengthCm?: number; name?: string };
export type KitOut = { zip: Blob; name: string; sizeMm: [number, number]; points: number };

// いちばん大きな塊の外周を、ピクセルの角をたどって取り出す（4近傍）
function outline(L: Layer): Pt[] {
  const { w, h, mask } = L, on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] > 127;
  // いちばん大きな塊
  const lab = new Int32Array(w * h).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let i = 0; i < w * h; i++) {
    if (lab[i] >= 0 || mask[i] <= 127) continue;
    let n = 0; const st = [i]; lab[i] = id;
    while (st.length) { const j = st.pop()!; n++; const x = j % w, y = (j / w) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (on(nx, ny) && lab[ny * w + nx] < 0) { lab[ny * w + nx] = id; st.push(ny * w + nx); } } }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
  if (best < 0) throw new Error('NO_GARMENT');
  const inB = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && lab[y * w + x] === best;
  // 塗りつぶしの穴を無視するため、外側から境界をたどる（Moore 近傍の輪郭追跡）
  let sx = -1, sy = -1; outer: for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inB(x, y)) { sx = x; sy = y; break outer; }
  const dirs: Pt[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts: Pt[] = []; let x = sx, y = sy, d = 6, guard = 0;
  do {
    pts.push([x, y]);
    let k = 0, found = false;
    for (; k < 8; k++) { const dd = (d + 6 + k) % 8, nx = x + dirs[dd][0], ny = y + dirs[dd][1]; if (inB(nx, ny)) { x = nx; y = ny; d = dd; found = true; break; } }
    if (!found) break;
  } while ((x !== sx || y !== sy) && ++guard < w * h * 2);
  return pts;
}
// 点を間引く（Ramer–Douglas–Peucker）
function rdp(P: Pt[], eps: number): Pt[] {
  if (P.length < 3) return P;
  const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
  const st: [number, number][] = [[0, P.length - 1]];
  while (st.length) {
    const [a, b] = st.pop()!; let md = 0, mi = -1; const [ax, ay] = P[a], [bx, by] = P[b], L = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - P[i][1]) - (ax - P[i][0]) * (by - ay)) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return P.filter((_, i) => keep[i]);
}
const area = (P: Pt[]) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

// AAMA 形式の DXF（R12）。レイヤー1＝外周、7＝地の目、文字＝パーツ名など
function dxf(pieces: { name: string; pts: Pt[]; grain: [Pt, Pt] }[]): string {
  const L: string[] = []; const t = (c: number | string, v: number | string) => L.push(String(c), String(v));
  t(0, 'SECTION'); t(2, 'HEADER'); t(9, '$ACADVER'); t(1, 'AC1009'); t(9, '$INSUNITS'); t(70, 4); t(9, '$MEASUREMENT'); t(70, 1); t(0, 'ENDSEC');
  t(0, 'SECTION'); t(2, 'BLOCKS');
  for (const p of pieces) {
    t(0, 'BLOCK'); t(8, 1); t(2, p.name); t(70, 0); t(10, 0); t(20, 0); t(30, 0); t(3, p.name);
    t(0, 'POLYLINE'); t(8, 1); t(66, 1); t(70, 1); t(10, 0); t(20, 0); t(30, 0);
    for (const [x, y] of p.pts) { t(0, 'VERTEX'); t(8, 1); t(10, x.toFixed(2)); t(20, y.toFixed(2)); t(30, 0); }
    t(0, 'SEQEND'); t(8, 1);
    t(0, 'LINE'); t(8, 7); t(10, p.grain[0][0].toFixed(2)); t(20, p.grain[0][1].toFixed(2)); t(30, 0); t(11, p.grain[1][0].toFixed(2)); t(21, p.grain[1][1].toFixed(2)); t(31, 0);
    const [gx, gy] = p.grain[0];
    for (const [k, s] of [[0, `Piece Name: ${p.name}`], [1, 'Quantity: 1'], [2, 'Material: SELF'], [3, 'Size: ONE']] as [number, string][]) { t(0, 'TEXT'); t(8, 1); t(10, (gx + 15).toFixed(2)); t(20, (gy - 20 - k * 14).toFixed(2)); t(30, 0); t(40, 10); t(1, s); }
    t(0, 'ENDBLK'); t(8, 1);
  }
  t(0, 'ENDSEC');
  t(0, 'SECTION'); t(2, 'ENTITIES');
  let ox = 0; for (const p of pieces) { const minX = Math.min(...p.pts.map((q) => q[0])); t(0, 'INSERT'); t(8, 1); t(2, p.name); t(10, (ox - minX).toFixed(2)); t(20, 0); t(30, 0); ox += Math.max(...p.pts.map((q) => q[0])) - minX + 80; }
  t(0, 'ENDSEC'); t(0, 'EOF');
  return L.join('\r\n') + '\r\n';
}

// 切り抜いた写真（外は透明、服の範囲だけ）
async function texPng(L: Layer, box: { x0: number; y0: number; x1: number; y1: number }): Promise<Uint8Array> {
  const W = box.x1 - box.x0 + 1, H = box.y1 - box.y0 + 1, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!; const id = g.createImageData(W, H), src = L.data.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const si = ((y + box.y0) * L.w + (x + box.x0)), di = (y * W + x) * 4; id.data[di] = src[si * 4]; id.data[di + 1] = src[si * 4 + 1]; id.data[di + 2] = src[si * 4 + 2]; id.data[di + 3] = L.mask[si]; }
  g.putImageData(id, 0, 0);
  const b: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), 'image/png'));
  return new Uint8Array(await b.arrayBuffer());
}

async function piece(file: Blob, name: string, mmPerPx: number | null, lengthCm?: number) {
  const L = await layerOf(new File([file], name + '.jpg', { type: file.type || 'image/jpeg' }));
  const raw = outline(L);
  let x0 = L.w, y0 = L.h, x1 = 0, y1 = 0; for (const [x, y] of raw) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const k = mmPerPx ?? (lengthCm ? (lengthCm * 10) / Math.max(1, y1 - y0) : 700 / Math.max(1, y1 - y0)); // 何もなければ 70cm とみなす
  let pts = rdp(raw, Math.max(1.2, 2 / k)).map(([x, y]) => [(x - x0) * k, (y1 - y) * k] as Pt); // 上下を反転（DXF は y が上向き）
  if (area(pts) < 0) pts = pts.reverse();
  const W = (x1 - x0) * k, Hh = (y1 - y0) * k;
  return { name, pts, grain: [[W / 2, Hh * 0.25], [W / 2, Hh * 0.75]] as [Pt, Pt], tex: await texPng(L, { x0, y0, x1, y1 }), sizeMm: [W, Hh] as [number, number] };
}

export async function makeCloKit(i: KitIn): Promise<KitOut> {
  // 精密モードの写真は layerOf で縮小されるので、縮小率を掛けて mm/px を合わせる
  const scaleOf = async (b: Blob) => { if (!i.pxPerMm) return null; const im = await createImageBitmap(b); const W = im.width, H = im.height; im.close?.(); const MAX = 1600; const s = Math.min(1, MAX / Math.max(W, H)); return 1 / (i.pxPerMm * s); };
  const F = await piece(i.front, 'FRONT', await scaleOf(i.front), i.lengthCm);
  const B = i.back ? await piece(i.back, 'BACK', await scaleOf(i.back), i.lengthCm ?? F.sizeMm[1] / 10) : { ...F, name: 'BACK', pts: F.pts.map(([x, y]) => [F.sizeMm[0] - x, y] as Pt).reverse() };
  const name = (i.name || 'gallery-crypto').replace(/[^\w\-]+/g, '_');
  const readme = [
    'Gallery Crypto — CLO 3D キット / CLO 3D kit',
    '',
    `前身頃 FRONT: ${F.sizeMm.map((v) => (v / 10).toFixed(1)).join(' × ')} cm   後身頃 BACK: ${B.sizeMm.map((v) => (v / 10).toFixed(1)).join(' × ')} cm`,
    '',
    '【CLO 3D での手順】',
    '1. ファイル ▶ インポート ▶ DXF（AAMA/ASTM）で pattern.dxf を開く（単位：mm）。',
    '2. 3D ウィンドウで FRONT を正面、BACK を背面に配置（配置ポイントを使うと早い）。',
    '3. 肩・脇・袖下を縫い合わせる（セグメント縫製）。首・裾・袖口は開けたまま。',
    '4. ライブラリの「ハンガー」から服用のハンガーを出し、服を掛けてシミュレーション。',
    '5. 生地に front.png / back.png をテクスチャとして貼る（テクスチャ編集で大きさを上の寸法に合わせる）。',
    '6. 形・生地・色を編集。終わったらプロジェクト（.zprj）を保存。',
    '7. ファイル ▶ エクスポート ▶ glTF（GLB）で書き出し、管理画面の作品の3D「CLO 3D から」で公開。',
    '   .zprj は同じ画面の「CLO 3D で編集する」に保管しておくと、いつでも編集し直せます。',
    '',
    'Steps in CLO 3D: File ▶ Import ▶ DXF (AAMA/ASTM), unit mm → place FRONT/BACK → sew shoulders, sides, underarms → hang on a hanger from the Library and simulate → apply front.png / back.png as fabric textures → edit → save .zprj → File ▶ Export ▶ glTF (GLB) → publish with "From CLO 3D" in the admin.',
    '',
    'パターンは写真の輪郭から作った出発点です。縫い代は含みません（CLO で付けてください）。',
  ].join('\r\n');
  const files: Record<string, Uint8Array> = { 'pattern.dxf': strToU8(dxf([F, B])), 'front.png': F.tex, 'README.txt': strToU8(readme) };
  if (i.back && 'tex' in B) files['back.png'] = (B as typeof F).tex;
  const z = zipSync(files, { level: 6 });
  return { zip: new Blob([z], { type: 'application/zip' }), name: `${name}-clo3d-kit.zip`, sizeMm: F.sizeMm, points: F.pts.length };
}
