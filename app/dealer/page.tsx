import Link from 'next/link';
import Notices from '@/components/Notices';
import { requireRole } from '@/lib/auth';
import { q, setting } from '@/lib/db';
import { date, money } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dealer' };

export default async function Dealer({ searchParams }: { searchParams: { ok?: string } }) {
  const user = await requireRole(['dealer', 'admin'], '/dealer');
  const [pieces, earnings, currency] = await Promise.all([
    q<any>(
      `select p.id, p.title, p.status, p.review_note, p.asking_cents, p.created_at,
              (select count(*) from orders o where o.piece_id = p.id and o.status='paid') as trades
         from pieces p where p.dealer_id = $1 order by p.created_at desc`,
      [user.id],
    ),
    q<any>(
      `select kind, status, coalesce(sum(amount_cents),0)::bigint as total from payouts where user_id = $1 group by kind, status`,
      [user.id],
    ),
    setting<string>('currency', 'usd'),
  ]);
  const sum = (kind: string, status?: string) => earnings.filter((e) => e.kind === kind && (!status || e.status === status)).reduce((s, e) => s + e.total, 0);
  const badge = (s: string) => s === 'approved' ? <span className="badge live">Listed</span> : s === 'review' ? <span className="badge warn">In review</span> : s === 'draft' ? <span className="badge">Draft</span> : <span className="badge bad">Not accepted</span>;
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 28 }}>
        <div className="row between">
          <div><span className="label">Dealer</span><h1 className="h2">{user.shop || user.name || user.handle}</h1></div>
          <Link href="/dealer/new" className="btn">Register a piece</Link>
        </div>
        <Notices ok={searchParams.ok} />
        <div className="stats">
          <div className="stat"><div className="label">Pieces</div><div className="v">{pieces.length}</div></div>
          <div className="stat"><div className="label">From first sales</div><div className="v">{money(sum('seller'), currency)}</div></div>
          <div className="stat"><div className="label">Resale share earned</div><div className="v">{money(sum('royalty'), currency)}</div></div>
          <div className="stat"><div className="label">Waiting to be paid</div><div className="v">{money(sum('seller', 'due') + sum('royalty', 'due'), currency)}</div></div>
        </div>
        {pieces.length === 0 ? (
          <div className="empty">No pieces yet. Only exceptional pieces are accepted: register the ones you would show a serious collector first.</div>
        ) : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>Piece</th><th>Status</th><th className="r">Asking</th><th className="r">Trades</th><th>Sent</th></tr></thead>
              <tbody>
                {pieces.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={p.status === 'draft' || p.status === 'rejected' ? `/edit/${p.id}` : `/p/${p.id}`}>{p.title}</Link><div className="faint small mono">{p.id}</div>{p.review_note && <div className="small muted">{p.review_note}</div>}{(p.status === 'draft' || p.status === 'rejected') && <Link href={`/edit/${p.id}`} className="small">{p.status === 'draft' ? 'Finish and send →' : 'Edit and send again →'}</Link>}</td>
                    <td>{badge(p.status)}</td>
                    <td className="r mono">{money(p.asking_cents, currency)}</td>
                    <td className="r mono">{p.trades}</td>
                    <td className="mono small">{date(p.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
