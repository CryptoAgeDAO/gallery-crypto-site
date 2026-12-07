// packages/gcpp-verify/src/ots.ts と同じ内容（サイトと検証ツールで同じ計算をする）
// OpenTimestamps (.ots) — a small, dependency-light reader/writer for Bitcoin timestamps.
// Format: https://github.com/opentimestamps/python-opentimestamps (core/timestamp.py, core/notary.py)
// GCPP stamps the anchor memo text ("GCPP/2 root:<root> n:<n>"), so the stamped "file" is
// reproducible by anyone from the anchor alone and the standard `ots verify` tool works on it.
import { sha256 } from '@noble/hashes/sha256';
import { sha1 } from '@noble/hashes/sha1';
import { ripemd160 } from '@noble/hashes/ripemd160';
import { keccak_256 } from '@noble/hashes/sha3';

const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytesOf = (h: string) => new Uint8Array((h.match(/../g) || []).map((x) => parseInt(x, 16)));
const utf8 = (s: string) => new TextEncoder().encode(s);
const cat = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) { out.set(x, o); o += x.length; }
  return out;
};
export const same32 = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export const OTS_MAGIC = bytesOf('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294');
const TAG_PENDING = '83dfe30d2ef90c8e';
const TAG_BITCOIN = '0588960d73d71901';

export type OtsOp =
  | { op: 'append' | 'prepend'; arg: Uint8Array }
  | { op: 'sha256' | 'sha1' | 'ripemd160' | 'keccak256' | 'reverse' | 'hexlify' };
export type OtsAttestation = { kind: 'pending'; uri: string } | { kind: 'bitcoin'; height: number } | { kind: 'unknown'; tag: string; payload: Uint8Array };
export type OtsNode = { atts: OtsAttestation[]; ops: { op: OtsOp; next: OtsNode }[] };

const OP_TAG: Record<OtsOp['op'], number> = { append: 0xf0, prepend: 0xf1, reverse: 0xf2, hexlify: 0xf3, sha1: 0x02, ripemd160: 0x03, sha256: 0x08, keccak256: 0x67 };
const TAG_OP: Record<number, OtsOp['op']> = Object.fromEntries(Object.entries(OP_TAG).map(([k, v]) => [v, k as OtsOp['op']]));

export function applyOp(o: OtsOp, msg: Uint8Array): Uint8Array {
  switch (o.op) {
    case 'append': return cat(msg, o.arg);
    case 'prepend': return cat(o.arg, msg);
    case 'sha256': return sha256(msg);
    case 'sha1': return sha1(msg);
    case 'ripemd160': return ripemd160(msg);
    case 'keccak256': return keccak_256(msg);
    case 'reverse': return msg.slice().reverse();
    case 'hexlify': return utf8(hexOf(msg));
  }
}

// ── reading ──
class Reader {
  pos = 0;
  constructor(private b: Uint8Array) {}
  byte() { if (this.pos >= this.b.length) throw new Error('ots: truncated'); return this.b[this.pos++]; }
  bytes(n: number) { if (this.pos + n > this.b.length) throw new Error('ots: truncated'); const s = this.b.slice(this.pos, this.pos + n); this.pos += n; return s; }
  varuint() {
    let v = 0, shift = 0;
    for (;;) {
      const x = this.byte();
      v += (x & 0x7f) * 2 ** shift;
      if (!(x & 0x80)) return v;
      shift += 7;
      if (shift > 49) throw new Error('ots: varuint too long');
    }
  }
  varbytes(max = 8192) { const n = this.varuint(); if (n > max) throw new Error('ots: field too long'); return this.bytes(n); }
  get done() { return this.pos >= this.b.length; }
}

function readAttestation(r: Reader): OtsAttestation {
  const tag = hexOf(r.bytes(8));
  const payload = r.varbytes();
  const p = new Reader(payload);
  if (tag === TAG_PENDING) {
    const uri = new TextDecoder().decode(p.varbytes(1000));
    if (!/^https:\/\/[A-Za-z0-9.\-]+(:\d+)?(\/[A-Za-z0-9._\-/]*)?$/.test(uri)) throw new Error('ots: bad calendar uri');
    return { kind: 'pending', uri };
  }
  if (tag === TAG_BITCOIN) return { kind: 'bitcoin', height: p.varuint() };
  return { kind: 'unknown', tag, payload };
}

function readItem(r: Reader, tag: number, node: OtsNode, depth: number) {
  if (tag === 0x00) { node.atts.push(readAttestation(r)); return; }
  const name = TAG_OP[tag];
  if (!name) throw new Error(`ots: unknown op 0x${tag.toString(16)}`);
  const op: OtsOp = name === 'append' || name === 'prepend' ? { op: name, arg: r.varbytes(4096) } : { op: name };
  node.ops.push({ op, next: readNode(r, depth + 1) });
}

function readNode(r: Reader, depth = 0): OtsNode {
  if (depth > 256) throw new Error('ots: too deep');
  const node: OtsNode = { atts: [], ops: [] };
  for (;;) {
    const tag = r.byte();
    if (tag === 0xff) { readItem(r, r.byte(), node, depth); continue; }
    readItem(r, tag, node, depth);
    return node;
  }
}

/** Parse a serialized timestamp (as a calendar returns it) that starts at some message. */
export const parseTimestamp = (b: Uint8Array): OtsNode => readNode(new Reader(b));

/** Parse a detached .ots file. Only SHA-256 file digests are accepted. */
export function parseOtsFile(b: Uint8Array): { digest: Uint8Array; node: OtsNode } {
  const r = new Reader(b);
  if (!same32(r.bytes(OTS_MAGIC.length), OTS_MAGIC)) throw new Error('ots: not an OpenTimestamps proof');
  if (r.varuint() !== 1) throw new Error('ots: unsupported version');
  if (r.byte() !== 0x08) throw new Error('ots: only sha256 file digests are supported');
  const digest = r.bytes(32);
  return { digest, node: readNode(r) };
}

// ── writing ──
const varuint = (n: number) => {
  const out: number[] = [];
  do { let x = n % 128; n = Math.floor(n / 128); if (n > 0) x |= 0x80; out.push(x); } while (n > 0);
  return new Uint8Array(out);
};
const varbytes = (b: Uint8Array) => cat(varuint(b.length), b);

function writeAttestation(a: OtsAttestation): Uint8Array {
  if (a.kind === 'pending') return cat(bytesOf(TAG_PENDING), varbytes(varbytes(utf8(a.uri))));
  if (a.kind === 'bitcoin') return cat(bytesOf(TAG_BITCOIN), varbytes(varuint(a.height)));
  return cat(bytesOf(a.tag), varbytes(a.payload));
}
const writeOp = (o: OtsOp) => (o.op === 'append' || o.op === 'prepend' ? cat(new Uint8Array([OP_TAG[o.op]]), varbytes(o.arg)) : new Uint8Array([OP_TAG[o.op]]));

export function writeNode(n: OtsNode): Uint8Array {
  const items: Uint8Array[] = [
    ...n.atts.map((a) => cat(new Uint8Array([0x00]), writeAttestation(a))),
    ...n.ops.map((o) => cat(writeOp(o.op), writeNode(o.next))),
  ];
  if (!items.length) throw new Error('ots: empty timestamp');
  return cat(...items.slice(0, -1).map((x) => cat(new Uint8Array([0xff]), x)), items[items.length - 1]);
}

export const otsFile = (digest: Uint8Array, node: OtsNode) => cat(OTS_MAGIC, varuint(1), new Uint8Array([0x08]), digest, writeNode(node));

// ── reading the tree ──
export type OtsLeaf = { att: OtsAttestation; msg: Uint8Array };
export function leaves(node: OtsNode, msg: Uint8Array): OtsLeaf[] {
  const out: OtsLeaf[] = node.atts.map((att) => ({ att, msg }));
  for (const o of node.ops) out.push(...leaves(o.next, applyOp(o.op, msg)));
  return out;
}
export function summary(node: OtsNode, digest: Uint8Array) {
  const ls = leaves(node, digest);
  const btc = ls.filter((l) => l.att.kind === 'bitcoin').map((l) => ({ height: (l.att as { height: number }).height, merkleRoot: hexOf(l.msg.slice().reverse()) }));
  return { pending: ls.filter((l) => l.att.kind === 'pending').map((l) => (l.att as { uri: string }).uri), bitcoin: btc };
}

// ── GCPP glue ──
/** The text GCPP stamps for an anchor (same as its on-chain memo). Save it as a file to use `ots verify`. */
export const stampedText = (memo: string) => memo;
export const stampDigest = (memo: string) => sha256(utf8(memo));

export const CALENDARS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com', 'https://ots.btc.catallaxy.com'];
const CAL_HOSTS = /(^|\.)(opentimestamps\.org|eternitywall\.com|catallaxy\.com)$/;
export const knownCalendar = (uri: string) => { try { const u = new URL(uri); return u.protocol === 'https:' && CAL_HOSTS.test(u.hostname); } catch { return false; } };

type Fetch = typeof fetch;
const ACCEPT = { accept: 'application/vnd.opentimestamps.v1', 'user-agent': 'gcpp-verify' };
async function withTimeout<T>(p: (s: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), ms);
  try { return await p(c.signal); } finally { clearTimeout(id); }
}

/** Send a digest to public calendars (free, no account). Returns the merged pending timestamp, or null if none answered. */
export async function stamp(digest: Uint8Array, opts: { fetch?: Fetch; calendars?: string[]; timeoutMs?: number } = {}): Promise<OtsNode | null> {
  const f = opts.fetch || fetch;
  const res = await Promise.all((opts.calendars || CALENDARS).map((url) => withTimeout(async (signal) => {
    const r = await f(`${url}/digest`, { method: 'POST', headers: { ...ACCEPT, 'content-type': 'application/x-www-form-urlencoded' }, body: digest as unknown as BodyInit, signal });
    if (!r.ok) throw new Error(String(r.status));
    return parseTimestamp(new Uint8Array(await r.arrayBuffer()));
  }, opts.timeoutMs || 10_000).catch(() => null)));
  const ok = res.filter((x): x is OtsNode => !!x);
  if (!ok.length) return null;
  return { atts: ok.flatMap((n) => n.atts), ops: ok.flatMap((n) => n.ops) };
}

/** Ask calendars whether pending attestations are now in Bitcoin; splice the answers in. Returns true if anything changed. */
export async function upgrade(node: OtsNode, msg: Uint8Array, opts: { fetch?: Fetch; timeoutMs?: number } = {}): Promise<boolean> {
  const f = opts.fetch || fetch;
  let changed = false;
  for (const o of node.ops) if (await upgrade(o.next, applyOp(o.op, msg), opts)) changed = true;
  const keep: OtsAttestation[] = [];
  for (const a of node.atts) {
    if (a.kind !== 'pending' || !knownCalendar(a.uri)) { keep.push(a); continue; }
    const got = await withTimeout(async (signal) => {
      const r = await f(`${a.uri.replace(/\/$/, '')}/timestamp/${hexOf(msg)}`, { headers: ACCEPT, signal });
      return r.ok ? parseTimestamp(new Uint8Array(await r.arrayBuffer())) : null;
    }, opts.timeoutMs || 10_000).catch(() => null);
    if (got && leaves(got, msg).some((l) => l.att.kind === 'bitcoin')) {
      node.ops.push(...got.ops);
      keep.push(...got.atts.filter((x) => x.kind !== 'pending'));
      changed = true;
    } else keep.push(a);
  }
  node.atts = keep;
  return changed;
}

/** Check Bitcoin attestations against block headers from a public explorer (Blockstream's Esplora API by default). */
export async function verifyBitcoin(node: OtsNode, digest: Uint8Array, opts: { fetch?: Fetch; esplora?: string } = {}): Promise<{ height: number; ok: boolean; time?: number; error?: string }[]> {
  const f = opts.fetch || fetch;
  const api = opts.esplora || 'https://blockstream.info/api';
  const out: { height: number; ok: boolean; time?: number; error?: string }[] = [];
  for (const b of summary(node, digest).bitcoin) {
    try {
      const hash = (await (await f(`${api}/block-height/${b.height}`)).text()).trim();
      if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('no block at that height');
      const blk = await (await f(`${api}/block/${hash}`)).json();
      out.push({ height: b.height, ok: blk.merkle_root === b.merkleRoot, time: blk.timestamp });
    } catch (e) {
      out.push({ height: b.height, ok: false, error: (e as Error).message });
    }
  }
  return out;
}

export const toBase64 = (b: Uint8Array) => {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
