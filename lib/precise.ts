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
export type Precise = { blob: Blob; width: number; height: number; pxPerMm: number; rmsMm: number; originMm: Pt; wb: [number, number, number]; method: string; errPct?: number };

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
  return rectify(full, fit, CARD.gray, opts.maxOut);
}

// ── 印刷しない方法：大きさの決まった物の4つの角をタップする／長さを入れる ──
export const REFS = {
  a4: { w: 210, h: 297, label: '白紙のA4用紙', white: true },
  card: { w: 85.6, h: 53.98, label: 'クレジットカード', white: false },
} as const;
export type RefKind = keyof typeof REFS;
/** 解析に使う画像の縮尺（元の写真 → 計算用の画像） */
export const workScale = (w: number, h: number) => Math.min(1, 4032 / Math.max(w, h));

/** タップした4つの角（元の写真の座標・左上から時計回り）から、写真 → 物の面(mm) の変換を作る */
export function fitFromCorners(pts: Pt[], kind: RefKind, tapPx = 1.5): CardFit {
  const r = REFS[kind];
  // 縦長・横長は、タップした形に合わせる
  const side = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const wide = side(pts[0], pts[1]) + side(pts[3], pts[2]) > side(pts[0], pts[3]) + side(pts[1], pts[2]);
  const long = Math.max(r.w, r.h), short = Math.min(r.w, r.h);
  const W = wide ? long : short, H = wide ? short : long;
  const Hm = homography(pts, [[0, 0], [W, 0], [W, H], [0, H]]);
  // 指でタップする誤差（約1.5px）を、物の上のmmに直したものを目安の誤差とする
  const mmPerPx = (W / side(pts[0], pts[1]) + H / side(pts[0], pts[3])) / 2;
  return { H: Hm, Hinv: inv3(Hm), rmsMm: tapPx * mmPerPx, found: [kind] };
}
/** 2点と、その実際の長さ（mm）から（傾きは補正しない・真上から撮った写真向け） */
export function fitFromLength(a: Pt, b: Pt, mm: number): CardFit {
  const k = mm / Math.hypot(a[0] - b[0], a[1] - b[1]);
  const Hm = [k, 0, -a[0] * k, 0, k, -a[1] * k, 0, 0, 1];
  return { H: Hm, Hinv: inv3(Hm), rmsMm: 1.5 * k, found: ['length'] };
}
/** タップした点の近くで、いちばん「角らしい」場所に合わせる（Harris の角検出・半径 r px） */
export function snapCorner(img: ImageData, p: Pt, r: number): Pt {
  const W = img.width, H = img.height, x0 = Math.round(p[0]) - r - 3, y0 = Math.round(p[1]) - r - 3, n = 2 * r + 7;
  if (x0 < 1 || y0 < 1 || x0 + n >= W - 1 || y0 + n >= H - 1) return p;
  const g = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = ((y0 + j) * W + x0 + i) * 4; g[j * n + i] = 0.299 * img.data[o] + 0.587 * img.data[o + 1] + 0.114 * img.data[o + 2]; }
  const ix = new Float32Array(n * n), iy = new Float32Array(n * n);
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const a = (dx: number, dy: number) => g[(j + dy) * n + i + dx];
    ix[j * n + i] = a(1, -1) + 2 * a(1, 0) + a(1, 1) - a(-1, -1) - 2 * a(-1, 0) - a(-1, 1);
    iy[j * n + i] = a(-1, 1) + 2 * a(0, 1) + a(1, 1) - a(-1, -1) - 2 * a(0, -1) - a(1, -1);
  }
  let best = -Infinity, bx = 0, by = 0;
  const R = new Float32Array(n * n);
  for (let j = 3; j < n - 3; j++) for (let i = 3; i < n - 3; i++) {
    let sxx = 0, syy = 0, sxy = 0;
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const q = (j + v) * n + i + u; sxx += ix[q] * ix[q]; syy += iy[q] * iy[q]; sxy += ix[q] * iy[q]; }
    const resp = sxx * syy - sxy * sxy - 0.05 * (sxx + syy) ** 2;
    R[j * n + i] = resp;
    // タップした場所から遠いほど少しだけ不利に
    const d2 = (i - r - 3) ** 2 + (j - r - 3) ** 2, score = resp * (1 - 0.35 * d2 / (r * r));
    if (d2 <= r * r && score > best) { best = score; bx = i; by = j; }
  }
  if (!(best > 0)) return p;
  // さらに細かく：角の周りの勾配から、角の位置を最小二乗で求める（OpenCV の cornerSubPix と同じ考え方）
  let cx = x0 + bx, cy = y0 + by;
  for (let it = 0; it < 8; it++) {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    const w = 7;
    for (let v = -w; v <= w; v++) for (let u = -w; u <= w; u++) {
      const i = Math.round(cx - x0) + u, j = Math.round(cy - y0) + v;
      if (i < 1 || j < 1 || i >= n - 1 || j >= n - 1) continue;
      const gx = ix[j * n + i], gy = iy[j * n + i], wt = Math.exp(-(u * u + v * v) / (2 * 3.5 * 3.5));
      const qx = x0 + i, qy = y0 + j;
      a11 += wt * gx * gx; a12 += wt * gx * gy; a22 += wt * gy * gy;
      b1 += wt * (gx * gx * qx + gx * gy * qy); b2 += wt * (gx * gy * qx + gy * gy * qy);
    }
    const det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-6) break;
    const nx = (a22 * b1 - a12 * b2) / det, ny = (a11 * b2 - a12 * b1) / det;
    if (Math.hypot(nx - (x0 + bx), ny - (y0 + by)) > 6) break; // 離れすぎたら使わない
    const moved = Math.hypot(nx - cx, ny - cy);
    cx = nx; cy = ny;
    if (moved < 0.02) break;
  }
  return [cx, cy];
}

/** タップした点（元の写真の座標）から精密画像を作る。A4・カードは角に吸着させ、紙なら白さで色を合わせる */
export async function makePreciseFromTaps(photo: Blob, taps: Pt[], kind: RefKind | 'length', lengthMm = 0, opts: { maxOut?: number } = {}): Promise<Precise> {
  const bmp = await decode(photo);
  const { img: full, k } = pixels(bmp, 4032);
  let pts = taps.map((p) => [p[0] * k, p[1] * k] as Pt);
  if (kind !== 'length') pts = pts.map((p) => snapCorner(full, p, Math.round(Math.max(full.width, full.height) / 110)));
  const fit = kind === 'length' ? fitFromLength(pts[0], pts[1], lengthMm) : fitFromCorners(pts, kind);
  // 誤差の目安：角を3pxずらしたとき（角合わせの誤差と、紙の切り口や浮きの分）、写真の対角線の長さが何%変わるか
  let errPct = 0;
  if (kind !== 'length') {
    const diag: [Pt, Pt] = [[0, 0], [full.width, full.height]];
    const len = (F: CardFit) => { const a = apply(F.H, diag[0]), b = apply(F.H, diag[1]); return Math.hypot(a[0] - b[0], a[1] - b[1]); };
    const L0 = len(fit);
    for (const [sx, sy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]]) {
      const moved = pts.map((p, i) => [p[0] + (i % 2 ? sx : -sx) * 3, p[1] + (i < 2 ? sy : -sy) * 3] as Pt);
      errPct = Math.max(errPct, Math.abs(len(fitFromCorners(moved, kind)) / L0 - 1) * 100);
    }
  }
  const r = kind !== 'length' ? REFS[kind] : null;
  const short = r ? Math.min(r.w, r.h) : 0;
  const region: [number, number, number, number] | null = r && r.white ? [15, 15, short - 30, short - 30] : null; // 紙の内側（縦横どちらでも収まる正方形）
  const out = await rectify(full, fit, region, opts.maxOut, r && r.white ? 'white' : 'gray');
  return { ...out, errPct: kind === 'length' ? undefined : errPct };
}

async function rectify(full: ImageData, fit: CardFit, wbRegion: [number, number, number, number] | null, maxOutIn?: number, wbMode: 'gray' | 'white' = 'gray'): Promise<Precise> {
  // 写真の四隅をカードの面（mm）に移して、出力する範囲を決める（写真の外は切る）
  const corners = ([[0, 0], [full.width, 0], [full.width, full.height], [0, full.height]] as Pt[]).map((p) => apply(fit!.H, p));
  const lim = 1500; // カードから±1.5mまで
  const x0 = Math.max(-lim, Math.min(...corners.map((p) => p[0]))), x1 = Math.min(lim, Math.max(...corners.map((p) => p[0])));
  const y0 = Math.max(-lim, Math.min(...corners.map((p) => p[1]))), y1 = Math.min(lim, Math.max(...corners.map((p) => p[1])));
  const maxOut = maxOutIn || 3000;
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
  // 色合わせ：カードの灰色（または白紙の白）が無彩色になるように
  const [gx, gy, gw, gh] = wbRegion || [0, 0, 0, 0];
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = gy + gh * 0.2; y < gy + gh * 0.8; y += 1 / pxPerMm) for (let x = gx + gw * 0.2; x < gx + gw * 0.8; x += 1 / pxPerMm) {
    const i = Math.round((x - x0) * pxPerMm), j = Math.round((y - y0) * pxPerMm);
    if (i < 0 || j < 0 || i >= W || j >= Hh) continue;
    const o = (j * W + i) * 4; r += d[o]; g += d[o + 1]; b += d[o + 2]; n++;
  }
  let wb: [number, number, number] = [1, 1, 1];
  if (wbRegion && n > 50) {
    const m = wbMode === 'white' ? Math.max(r, g, b) / n : (r + g + b) / 3 / n;
    wb = [m / (r / n), m / (g / n), m / (b / n)].map((x) => Math.min(1.6, Math.max(0.6, x))) as [number, number, number];
    for (let o = 0; o < d.length; o += 4) { if (d[o + 3] !== 255) { d[o + 3] = 255; continue; } d[o] = d[o] * wb[0]; d[o + 1] = d[o + 1] * wb[1]; d[o + 2] = d[o + 2] * wb[2]; }
  }
  const c = document.createElement('canvas'); c.width = W; c.height = Hh;
  c.getContext('2d')!.putImageData(out, 0, 0);
  const blob: Blob = await new Promise((ok) => c.toBlob((x) => ok(x!), 'image/jpeg', 0.9));
  const method = fit.found.length === 1 && !['TL', 'TR', 'BL', 'BR'].includes(fit.found[0]) ? fit.found[0] : 'card';
  return { blob, width: W, height: Hh, pxPerMm, rmsMm: fit.rmsMm, originMm: [x0, y0], wb, method };
}
