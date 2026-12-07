// OpenTimestamps: round trip, calendar stamping and upgrade against a fake calendar, and Bitcoin header checks against a fake explorer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { otsFile, parseOtsFile, writeNode, parseTimestamp, stamp, upgrade, summary, verifyBitcoin, stampDigest, toBase64, verifyAnchor, merkleRoot, anchorMemo, leaves, applyOp } from '../dist/index.js';

const hex = (b) => Buffer.from(b).toString('hex');
const sha = (b) => new Uint8Array(createHash('sha256').update(b).digest());

test('header bytes match the published OpenTimestamps magic', () => {
  const f = otsFile(new Uint8Array(32), { atts: [{ kind: 'bitcoin', height: 1 }], ops: [] });
  assert.equal(Buffer.from(f.slice(0, 31)).toString('latin1'), '\x00OpenTimestamps\x00\x00Proof\x00\xbf\x89\xe2\xe8\x84\xe8\x92\x94');
  assert.equal(f[31], 1);
  assert.equal(f[32], 0x08);
});

test('a tree with forks survives write → read', () => {
  const node = {
    atts: [{ kind: 'pending', uri: 'https://alice.btc.calendar.opentimestamps.org' }],
    ops: [
      { op: { op: 'append', arg: new Uint8Array([1, 2, 3]) }, next: { atts: [], ops: [{ op: { op: 'sha256' }, next: { atts: [{ kind: 'bitcoin', height: 871234 }], ops: [] } }] } },
      { op: { op: 'prepend', arg: new Uint8Array(16).fill(7) }, next: { atts: [{ kind: 'pending', uri: 'https://a.pool.eternitywall.com' }], ops: [] } },
    ],
  };
  const d = sha(Buffer.from('x'));
  const back = parseOtsFile(otsFile(d, node));
  assert.equal(hex(back.digest), hex(d));
  assert.equal(hex(writeNode(back.node)), hex(writeNode(node)));
  const s = summary(back.node, d);
  assert.equal(s.pending.length, 2);
  assert.deepEqual(s.bitcoin.map((b) => b.height), [871234]);
  assert.equal(s.bitcoin[0].merkleRoot, hex(sha(Buffer.concat([Buffer.from(d), Buffer.from([1, 2, 3])]))).match(/../g).reverse().join(''));
});

test('rejects a file that is not a proof, and a bad calendar address', () => {
  assert.throws(() => parseOtsFile(new Uint8Array(40)), /not an OpenTimestamps/);
  const bad = writeNode({ atts: [{ kind: 'pending', uri: 'https://alice.example' }], ops: [] });
  const evil = Buffer.from(bad).toString('latin1').replace('https://alice.example', 'javascript:alert(1)//');
  assert.throws(() => parseTimestamp(Buffer.from(evil, 'latin1')));
});

// A fake calendar: commits a digest under a nonce, then later "confirms" it in a fake block.
function fakeWorld() {
  const nonce = new Uint8Array(16).fill(9);
  const blocks = new Map(); // height -> merkle root (display order)
  let confirmed = false;
  const commitment = (d) => sha(Buffer.concat([Buffer.from(d), Buffer.from(nonce)]));
  const f = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === '/digest' && init.method === 'POST') {
      const d = new Uint8Array(init.body);
      const node = { atts: [], ops: [{ op: { op: 'append', arg: nonce }, next: { atts: [], ops: [{ op: { op: 'sha256' }, next: { atts: [{ kind: 'pending', uri: `https://${u.hostname}` }], ops: [] } }] } }] };
      return new Response(writeNode(node));
    }
    const m = /^\/timestamp\/([0-9a-f]{64})$/.exec(u.pathname);
    if (m) {
      if (!confirmed) return new Response('pending', { status: 404 });
      const tail = new Uint8Array(32).fill(5);
      const root = sha(Buffer.concat([Buffer.from(m[1], 'hex'), Buffer.from(tail)]));
      blocks.set(800000, hex(root).match(/../g).reverse().join(''));
      return new Response(writeNode({ atts: [], ops: [{ op: { op: 'append', arg: tail }, next: { atts: [], ops: [{ op: { op: 'sha256' }, next: { atts: [{ kind: 'bitcoin', height: 800000 }], ops: [] } }] } }] }));
    }
    const h = /^\/api\/block-height\/(\d+)$/.exec(u.pathname);
    if (h) return new Response(blocks.has(+h[1]) ? 'ab'.repeat(32) : 'Block not found', { status: blocks.has(+h[1]) ? 200 : 404 });
    if (/^\/api\/block\/[0-9a-f]{64}$/.test(u.pathname)) return Response.json({ merkle_root: blocks.get(800000), timestamp: 1790000000 });
    return new Response('no', { status: 404 });
  };
  return { f, confirm: () => { confirmed = true; }, commitment };
}

test('stamp → pending → upgrade → Bitcoin header matches', async () => {
  const w = fakeWorld();
  const leavesH = ['aa'.repeat(32), 'bb'.repeat(32)];
  const root = merkleRoot(leavesH);
  const memo = anchorMemo(root, 2);
  const d = stampDigest(memo);
  const node = await stamp(d, { fetch: w.f, calendars: ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org'] });
  assert.ok(node);
  assert.equal(summary(node, d).pending.length, 2);
  assert.equal(await upgrade(node, d, { fetch: w.f }), false);
  w.confirm();
  assert.equal(await upgrade(node, d, { fetch: w.f }), true);
  const s = summary(node, d);
  assert.equal(s.pending.length, 0);
  assert.equal(s.bitcoin.length, 2);
  const v = await verifyBitcoin(node, d, { fetch: w.f, esplora: 'https://esplora.test/api' });
  assert.ok(v.length && v.every((x) => x.ok), JSON.stringify(v));

  // through verifyAnchor, as a bundle carries it
  const a = { chain: 'solana-devnet', root, leaves: leavesH, tx: 'x', ots: toBase64(otsFile(d, node)) };
  const noRpc = async (url, init) => (/esplora|block/.test(url) ? w.f(url, init) : Response.json({ result: null }));
  const r = await verifyAnchor(a, { bitcoin: true, fetch: noRpc, rpc: { esplora: 'https://esplora.test/api' } });
  assert.equal(r.bitcoin.digestOk, true);
  assert.ok(r.bitcoin.blocks.every((x) => x.ok));

  // a proof for a different anchor must not pass
  const other = { ...a, root: merkleRoot(['cc'.repeat(32)]), leaves: ['cc'.repeat(32)] };
  const r2 = await verifyAnchor(other, { bitcoin: true, fetch: noRpc, rpc: { esplora: 'https://esplora.test/api' } });
  assert.equal(r2.bitcoin.digestOk, false);
});

test('ops compute like the reference implementation', () => {
  const m = Buffer.from('hello');
  assert.equal(hex(applyOp({ op: 'sha256' }, m)), createHash('sha256').update(m).digest('hex'));
  assert.equal(hex(applyOp({ op: 'ripemd160' }, m)), createHash('ripemd160').update(m).digest('hex'));
  assert.equal(Buffer.from(applyOp({ op: 'hexlify' }, Buffer.from([0xab]))).toString(), 'ab');
  assert.equal(leaves({ atts: [{ kind: 'bitcoin', height: 2 }], ops: [] }, m).length, 1);
});
