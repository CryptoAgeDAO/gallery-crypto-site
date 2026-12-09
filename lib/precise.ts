// 精密撮影：印刷した「基準カード」を服と同じ面に置いて撮ると、
// 傾きを補正した真上からの画像（実寸・mm単位）に直し、カードの灰色で色を合わせる。
// カードの4つのQRコードの角（16点）から射影変換を求める。すべて端末の中で計算する。
import jsQR from 'jsqr';

export const CARD = {
  version: 1,
  w: 210, h: 297, // A4（mm）
  qr: 40, // QRコード1辺（mm）
  // 各QRの左上の位置（mm）
  pos: { TL: [12, 12], TR: [158, 12], BL: [12, 245], BR: [158, 245] } as Record<'TL' | 'TR' | 'BL' | 'BR', [number, number]>,
  gray: [80, 110, 50, 50] as [number, number, number, number], // x, y, w, h（mm）中間の灰色
  white: [40, 180, 40, 40] as [number, number, number, number],
  black: [130, 180, 40, 40] as [number, number, number, number],
  ruler: [55, 70, 100] as [number, number, number], // x, y, 長さ（mm）
};
export const cardText = (k: string) => `GCCARD${CARD.version}:${k}`;

type Pt = [number, number];
export type CardFit = { H: number[]; Hinv: number[]; rmsMm: number; found: string[] };
export type Precise = { blob: Blob; width: number; height: number; pxPerMm: number; rmsMm: number; originMm: Pt; wb: [number, number, number] };

// ── 射影変換（DLT、最小二乗） ──
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('singular');
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
/** src → dst の射影変換（h33=1）。点は4つ以上 */
export function homography(src: Pt[], dst: Pt[]): number[] {
  // 数値安定のため正規化
  const norm = (ps: Pt[]) => { const mx = ps.reduce((a, p) => a + p[0], 0) / ps.length, my = ps.reduce((a, p) => a + p[1], 0) / ps.length; const d = ps.reduce((a, p) => a + Math.hypot(p[0] - mx, p[1] - my), 0) / ps.length || 1; const s = Math.SQRT2 / d; return { T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1], f: (p: Pt): Pt => [s * (p[0] - mx), s * (p[1] - my)] }; };
  const ns = norm(src), nd = norm(dst);
  const AtA = Array.from({ length: 8 }, () => Array(8).fill(0)), Atb = Array(8).fill(0);
  src.forEach((p0, i) => {
    const [x, y] = ns.f(p0), [u, v] = nd.f(dst[i]);
    const rows: [number[], number][] = [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]];
    for (const [r, t] of rows) for (let a = 0; a < 8; a++) { Atb[a] += r[a] * t; for (let b = 0; b < 8; b++) AtA[a][b] += r[a] * r[b]; }
  });
  const h = [...solve(AtA, Atb), 1];
  // 元の座標に戻す：H = Td^-1 · Hn · Ts
  return mul(mul(inv3(nd.T), h), ns.T);
}
export const mul = (a: number[], b: number[]) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
export function inv3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
}
export const apply = (H: number[], [x, y]: Pt): Pt => { const w = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]; };

// ── カードを探す ──
// QRの読み取りは、1つの窓に1つのQRしか読めない。そこで
//  1) 小さい画像を、だんだん小さくする窓で調べて、どれか1つのQRを見つける
//  2) そのQRの4つの角からカードの位置を予想し、残りのQRの場所だけを元の解像度で読む
type Hit = { key: string; poly: Pt[] };
function readIn(img: ImageData, x: number, y: number, w: number, h: number, scale: number): Hit | null {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(img.width - x, Math.ceil(w)); h = Math.min(img.height - y, Math.ceil(h));
  if (w < 24 || h < 24) return null;
  const tile = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r < h; r++) tile.set(img.data.subarray(((y + r) * img.width + x) * 4, ((y + r) * img.width + x + w) * 4), r * w * 4);
  const q = jsQR(tile, w, h, { inversionAttempts: 'dontInvert' });
  const m = q && /^GCCARD(\d+):(TL|TR|BL|BR)$/.exec(q.data);
  if (!q || !m) return null;
  const L = q.location;
  return { key: m[2], poly: [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner].map((p) => [(p.x + x) / scale, (p.y + y) / scale] as Pt) };
}
const cardCorners = (k: string): Pt[] => { const [x0, y0] = CARD.pos[k as 'TL'], q = CARD.qr; return [[x0, y0], [x0 + q, y0], [x0 + q, y0 + q], [x0, y0 + q]]; };

function findFirst(img: ImageData, scale: number): Hit | null {
  const W = img.width, H = img.height;
  for (const frac of [1, 0.5, 0.34, 0.25, 0.18, 0.13]) {
    const tw = W * frac, th = H * frac, sx = tw / 2, sy = th / 2;
    for (let y = 0; y <= H - th + 1; y += sy) for (let x = 0; x <= W - tw + 1; x += sx) {
      const h = readIn(img, x, y, tw, th, scale);
      if (h) return h;
      if (frac === 1) break;
    }
  }
  return null;
}

/** 画像の中から基準カードを探し、画像(px) → カード(mm) の変換を返す。見つからなければ null。
 *  small は探す用の縮小画像（k倍）、full は元の解像度の画像 */
export function findCard(full: ImageData, small?: { img: ImageData; k: number }): CardFit | null {
  const first = (small && findFirst(small.img, small.k)) || findFirst(full, 1);
  if (!first) return null;
  const hits = new Map<string, Pt[]>([[first.key, first.poly]]);
  // 1つ目から、残りの位置を予想して読む（見つかるたびに予想を作り直す）
  for (let round = 0; round < 2 && hits.size < 4; round++) {
    const src: Pt[] = [], dst: Pt[] = [];
    hits.forEach((poly, k) => { src.push(...poly); dst.push(...cardCorners(k)); });
    const toImg = inv3(homography(src, dst));
    for (const k of ['TL', 'TR', 'BL', 'BR']) {
      if (hits.has(k)) continue;
      const pts = cardCorners(k).map((p) => apply(toImg, p));
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys), pad = Math.max(w, h) * 0.6;
      const r = readIn(full, Math.min(...xs) - pad, Math.min(...ys) - pad, w + 2 * pad, h + 2 * pad, 1);
      if (r && r.key === k) hits.set(k, r.poly);
    }
  }
  const src: Pt[] = [], dst: Pt[] = [];
  hits.forEach((poly, k) => { src.push(...poly); dst.push(...cardCorners(k)); });
  if (hits.size < 2) return null; // 1つだけ（4点）では、カードの外の精度が出ない
  const Hm = homography(src, dst);
  const rmsMm = Math.sqrt(src.reduce((a, p, i) => { const [u, v] = apply(Hm, p); return a + (u - dst[i][0]) ** 2 + (v - dst[i][1]) ** 2; }, 0) / src.length);
  return { H: Hm, Hinv: inv3(Hm), rmsMm, found: [...hits.keys()] };
}

// ── 真上からの画像に直す ──
async function decode(blob: Blob): Promise<ImageBitmap> { return createImageBitmap(blob); }
function pixels(bmp: ImageBitmap, maxSide: number): { img: ImageData; k: number } {
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(bmp, 0, 0, c.width, c.height);
  return { img: g.getImageData(0, 0, c.width, c.height), k };
}

/** 写真1枚を精密化する。カードが写っていなければ null */
export async function makePrecise(photo: Blob, opts: { maxOut?: number } = {}): Promise<Precise | null> {
  const bmp = await decode(photo);
  // 探すのは縮小した画像で（速い）、変換は元の解像度で
  const full = pixels(bmp, 4032).img;
  const fit = findCard(full, pixels(bmp, 1400));
  if (!fit) return null;
  // 写真の四隅をカードの面（mm）に移して、出力する範囲を決める（写真の外は切る）
  const corners = ([[0, 0], [full.width, 0], [full.width, full.height], [0, full.height]] as Pt[]).map((p) => apply(fit!.H, p));
  const lim = 1500; // カードから±1.5mまで
  const x0 = Math.max(-lim, Math.min(...corners.map((p) => p[0]))), x1 = Math.min(lim, Math.max(...corners.map((p) => p[0])));
  const y0 = Math.max(-lim, Math.min(...corners.map((p) => p[1]))), y1 = Math.min(lim, Math.max(...corners.map((p) => p[1])));
  const maxOut = opts.maxOut || 3000;
  const pxPerMm = Math.min(8, maxOut / Math.max(x1 - x0, y1 - y0));
  const W = Math.round((x1 - x0) * pxPerMm), Hh = Math.round((y1 - y0) * pxPerMm);
  const out = new ImageData(W, Hh), s = full.data, d = out.data, sw = full.width, sh = full.height;
  const M = fit.Hinv;
  for (let j = 0; j < Hh; j++) {
    const my = y0 + (j + 0.5) / pxPerMm;
    for (let i = 0; i < W; i++) {
      const mx = x0 + (i + 0.5) / pxPerMm;
      const w = M[6] * mx + M[7] * my + M[8];
      const u = (M[0] * mx + M[1] * my + M[2]) / w - 0.5, v = (M[3] * mx + M[4] * my + M[5]) / w - 0.5;
      const o = (j * W + i) * 4;
      if (w <= 0 || u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) { d[o] = d[o + 1] = d[o + 2] = 243; d[o + 3] = 254; continue; }
      const iu = u | 0, iv = v | 0, fu = u - iu, fv = v - iv, a = (iv * sw + iu) * 4, b = a + 4, c = a + sw * 4, e = c + 4;
      for (let ch = 0; ch < 3; ch++) d[o + ch] = (s[a + ch] * (1 - fu) + s[b + ch] * fu) * (1 - fv) + (s[c + ch] * (1 - fu) + s[e + ch] * fu) * fv;
      d[o + 3] = 255;
    }
  }
  // 色合わせ：カードの灰色が無彩色になるように
  const [gx, gy, gw, gh] = CARD.gray;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = gy + gh * 0.2; y < gy + gh * 0.8; y += 1 / pxPerMm) for (let x = gx + gw * 0.2; x < gx + gw * 0.8; x += 1 / pxPerMm) {
    const i = Math.round((x - x0) * pxPerMm), j = Math.round((y - y0) * pxPerMm);
    if (i < 0 || j < 0 || i >= W || j >= Hh) continue;
    const o = (j * W + i) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++;
  }
  let wb: [number, number, number] = [1, 1, 1];
  if (n > 50) {
    const m = (r + g + b) / 3 / n;
    wb = [m / (r / n), m / (g / n), m / (b / n)].map((x) => Math.min(1.6, Math.max(0.6, x))) as [number, number, number];
    for (let o = 0; o < d.length; o += 4) { if (d[o + 3] !== 255) { d[o + 3] = 255; continue; } d[o] = d[o] * wb[0]; d[o + 1] = d[o + 1] * wb[1]; d[o + 2] = d[o + 2] * wb[2]; }
  }
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  c.getContext('2d')!.putImageData(out, 0, 0);
  const blob: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), 'image/jpeg', 0.9));
  return { blob, width: W, height: Hh, pxPerMm, rmsMm: fit.rmsMm, originMm: [x0, y0], wb };
}
