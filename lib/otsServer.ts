// サーバー専用：刻印ごとに Bitcoin の時刻の証明（OpenTimestamps）を取り、毎日 Bitcoin で確定したかを確かめる。
// 無料の公開カレンダーを使う（登録・鍵・費用なし）。刻んだ「ファイル」は刻印のメモの文字列そのもの。
import 'server-only';
import { db } from './server';
import { anchorMemo, type Anchor } from './gcpp';
import { fromBase64, otsFile, parseOtsFile, stamp, stampDigest, summary, toBase64, upgrade } from './ots';

type Row = Anchor & { ots?: string; btc_height?: number | null };

export async function stampAnchor(a: Row, timeoutMs = 8000): Promise<string | null> {
  const d = stampDigest(anchorMemo(a.root, a.leaves.length));
  const node = await stamp(d, { timeoutMs });
  if (!node) return null;
  const b64 = toBase64(otsFile(d, node));
  const { error } = await db().from('passport_anchors').update({ ots: b64, ots_checked_at: new Date().toISOString() }).eq('id', a.id);
  return error ? null : b64;
}

// 毎日：まだ証明のない刻印は取りに行き、確定待ちのものは Bitcoin で確定したかを尋ねる
export async function maintainOts(limit = 25): Promise<{ stamped: number; upgraded: number; confirmed: number; waiting: number }> {
  const out = { stamped: 0, upgraded: 0, confirmed: 0, waiting: 0 };
  const q = () => db().from('passport_anchors').select('*').is('btc_height', null).order('id').limit(limit);
  let { data, error } = await q();
  if (error && /btc_height|ots/.test(error.message)) {
    // 表に列がまだない：自動セットアップしてからもう一度
    const { runSetup } = await import('./setup');
    await runSetup();
    await new Promise((r) => setTimeout(r, 1500));
    ({ data, error } = await q());
  }
  if (error) throw error;
  for (const a of (data as Row[]) || []) {
    if (!a.ots) {
      if (await stampAnchor(a)) out.stamped++;
      continue;
    }
    // 刻んでから数時間は確定しない
    if (Date.now() - Date.parse(a.created_at) < 3 * 3600_000) { out.waiting++; continue; }
    try {
      const { digest, node } = parseOtsFile(fromBase64(a.ots));
      const changed = await upgrade(node, digest, { timeoutMs: 8000 });
      const btc = summary(node, digest).bitcoin;
      const height = btc.length ? Math.min(...btc.map((b) => b.height)) : null;
      const patch: Record<string, unknown> = { ots_checked_at: new Date().toISOString() };
      if (changed) { patch.ots = toBase64(otsFile(digest, node)); out.upgraded++; }
      if (height) { patch.btc_height = height; out.confirmed++; } else out.waiting++;
      await db().from('passport_anchors').update(patch).eq('id', a.id);
    } catch {
      out.waiting++;
    }
  }
  return out;
}
