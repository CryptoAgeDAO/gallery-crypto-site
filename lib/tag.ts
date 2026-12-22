import 'server-only';
import { createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';

// NTAG 424 DNA "Secure Unique NFC" (SUN) messages.
// Each tap the chip writes a fresh URL: ?picc_data=<encrypted UID + tap counter>&cmac=<8-byte MAC>.
// We decrypt with the meta-read key, derive a session key from UID + counter, and check the MAC
// with the file-read key. A copied tag can't produce a valid MAC for a new counter.
// Reference: NXP AN12196. The test vector in scripts is from that note.

const ZERO = Buffer.alloc(16);

function keyFromEnv(name: string): { key: Buffer; factory: boolean } {
  const hex = (process.env[name] || '').trim();
  if (/^[0-9a-fA-F]{32}$/.test(hex)) return { key: Buffer.from(hex, 'hex'), factory: /^0+$/.test(hex) };
  return { key: ZERO, factory: true }; // factory default: fine for testing, never for real tags
}
export function tagKeys() {
  const meta = keyFromEnv('TAG_META_KEY');
  const file = keyFromEnv('TAG_FILE_KEY');
  return { meta: meta.key, file: file.key, factory: meta.factory || file.factory };
}

function aesEcb(key: Buffer, block: Buffer) {
  const c = createCipheriv('aes-128-ecb', key, null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(block), c.final()]);
}
function shiftLeft(b: Buffer) {
  const o = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) o[i] = ((b[i] << 1) | (i < 15 ? b[i + 1] >> 7 : 0)) & 0xff;
  return o;
}
// AES-CMAC (RFC 4493)
export function cmac(key: Buffer, msg: Buffer): Buffer {
  const L = aesEcb(key, ZERO);
  const K1 = shiftLeft(L);
  if (L[0] & 0x80) K1[15] ^= 0x87;
  const K2 = shiftLeft(K1);
  if (K1[0] & 0x80) K2[15] ^= 0x87;
  const n = Math.max(1, Math.ceil(msg.length / 16));
  const complete = msg.length > 0 && msg.length % 16 === 0;
  const tail = msg.subarray((n - 1) * 16);
  const last = Buffer.alloc(16);
  if (complete) for (let i = 0; i < 16; i++) last[i] = tail[i] ^ K1[i];
  else {
    const p = Buffer.alloc(16);
    tail.copy(p);
    p[tail.length] = 0x80;
    for (let i = 0; i < 16; i++) last[i] = p[i] ^ K2[i];
  }
  let X: Buffer = Buffer.alloc(16);
  for (let b = 0; b < n - 1; b++) {
    const blk = msg.subarray(b * 16, b * 16 + 16);
    for (let i = 0; i < 16; i++) X[i] ^= blk[i];
    X = aesEcb(key, X);
  }
  for (let i = 0; i < 16; i++) X[i] ^= last[i];
  return aesEcb(key, X);
}

export type SunResult =
  | { ok: true; uid: string; counter: number }
  | { ok: false; reason: 'malformed' | 'bad_mac' };

export function verifySun(piccHex: string, macHex: string, keys = tagKeys()): SunResult {
  if (!/^[0-9a-fA-F]{32}$/.test(piccHex) || !/^[0-9a-fA-F]{16}$/.test(macHex)) return { ok: false, reason: 'malformed' };
  const d = createDecipheriv('aes-128-cbc', keys.meta, ZERO);
  d.setAutoPadding(false);
  const plain = Buffer.concat([d.update(Buffer.from(piccHex, 'hex')), d.final()]);
  const tagByte = plain[0];
  const hasUid = (tagByte & 0x80) !== 0;
  const hasCtr = (tagByte & 0x40) !== 0;
  const uidLen = tagByte & 0x0f;
  if (!hasUid || !hasCtr || uidLen !== 7) return { ok: false, reason: 'malformed' };
  const uid = plain.subarray(1, 8);
  const ctr = plain.subarray(8, 11);
  const sv2 = Buffer.concat([Buffer.from([0x3c, 0xc3, 0x00, 0x01, 0x00, 0x80]), uid, ctr]);
  const session = cmac(keys.file, sv2);
  const full = cmac(session, Buffer.alloc(0));
  const mac = Buffer.from([1, 3, 5, 7, 9, 11, 13, 15].map((i) => full[i]));
  const given = Buffer.from(macHex, 'hex');
  if (!timingSafeEqual(mac, given)) return { ok: false, reason: 'bad_mac' };
  return { ok: true, uid: uid.toString('hex').toUpperCase(), counter: ctr.readUIntLE(0, 3) };
}
