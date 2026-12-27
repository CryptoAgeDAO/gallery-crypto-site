import Link from 'next/link';
import Notices from '@/components/Notices';
import { requireRole } from '@/lib/auth';
import { q, setting } from '@/lib/db';
import { payoutsDue } from '@/lib/trade';
import { siteUrl, demoPayments } from '@/lib/pay';
import { tagKeys } from '@/lib/tag';
import { date, money } from '@/lib/format';
import { adminResetLinkAction, purgeDemoAction, inviteAction, payoutAction, seedAction, settingsAction } from '@/app/actions';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin' };

export default async function Admin({ searchParams }: { searchParams: { ok?: string; err?: string; invite?: string } }) {
  await requireRole(['admin'], '/admin');
  const [queue, dealers, payouts, invites, totals, currency, primary, resale, royalty, hasDemo, outbox] = await Promise.all([
    q<any>(`select p.id, p.title, p.category, p.asking_cents, p.created_at, u.shop from pieces p join users u on u.id = p.dealer_id where p.status = 'review' order by p.created_at`),
    q<any>(`select u.handle, u.shop, u.city, u.email, (select count(*) from pieces p where p.dealer_id = u.id) as pieces from users u where role = 'dealer' order by u.created_at desc`),
    payoutsDue(),
    q<any>(`select code, email, created_at, used_at from invites order by created_at desc limit 10`),
    q<any>(`select coalesce(sum(price_cents),0)::bigint as gmv, coalesce(sum(fee_cents),0)::bigint as fees, count(*) as n from orders where status='paid'`),
    setting<string>('currency', 'usd'),
    setting<number>('primary_commission_pct', 20),
    setting<number>('resale_fee_pct', 8),
    setting<number>('dealer_royalty_pct', 2),
    q(`select 1 from pieces where is_demo limit 1`),
    q<any>(`select id, to_email, subject, status, created_at from outbox order by id desc limit 12`),
  ]);
  const t = totals[0];
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 36 }}>
        <div className="row between"><h1 className="h2">Admin</h1>{demoPayments() && <span className="badge warn">Test payments</span>}</div>
        <Notices ok={searchParams.ok} err={searchParams.err} />
        {tagKeys().factory && (
          <div className="notice">NFC tag keys are still the factory defaults (all zeros). Set <span className="mono">TAG_META_KEY</span> and <span className="mono">TAG_FILE_KEY</span> before programming real tags, or anyone could fake a tap.</div>
        )}
        {searchParams.invite && (
          <div className="notice ok">Invitation link — send it to the dealer: <span className="mono">{siteUrl()}/invite/{searchParams.invite}</span></div>
        )}
        <div className="stats">
          <div className="stat"><div className="label">Waiting for review</div><div className="v">{queue.length}</div></div>
          <div className="stat"><div className="label">Trades</div><div className="v">{t.n}</div></div>
          <div className="stat"><div className="label">Traded value</div><div className="v">{money(t.gmv, currency)}</div></div>
          <div className="stat"><div className="label">Fees earned</div><div className="v">{money(t.fees, currency)}</div></div>
        </div>

        <div className="stack">
          <h2 className="h3">Review queue</h2>
          {queue.length === 0 ? <div className="empty small">Nothing waiting.</div> : (
            <table className="t"><tbody>
              {queue.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/admin/review/${p.id}`}>{p.title}</Link><div className="small faint mono">{p.id} · {p.category}</div></td>
                  <td>{p.shop}</td>
                  <td className="r mono">{money(p.asking_cents, currency)}</td>
                  <td className="r mono small">{date(p.created_at)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>

        <div className="two">
          <div className="stack">
            <h2 className="h3">Dealers</h2>
            <form action={inviteAction} className="row">
              <input name="email" type="email" placeholder="dealer@example.com" required style={{ flex: 1, minWidth: 200 }} />
              <button className="btn sm">Create invitation</button>
            </form>
            <table className="t"><tbody>
              {dealers.map((d) => (
                <tr key={d.handle}><td>{d.shop}<div className="small faint">{d.email}</div></td><td>{d.city}</td><td className="r mono">{d.pieces}</td></tr>
              ))}
              {invites.filter((i) => !i.used_at).map((i) => (
                <tr key={i.code}><td className="muted">{i.email}<div className="small faint mono">/invite/{i.code}</div></td><td className="muted small">Invited</td><td className="r mono small">{date(i.created_at)}</td></tr>
              ))}
            </tbody></table>
            <form action={adminResetLinkAction} className="row">
              <input name="email" type="email" placeholder="Forgot password? their email" required style={{ flex: 1, minWidth: 200 }} />
              <button className="btn ghost sm">Make a reset link</button>
            </form>
            {cookies().get('resetlink')?.value && (
              <div className="notice ok stack" style={{ gap: 6 }}>
                <span>Send this link to them yourself. It works once, for one hour, and is shown here for five minutes.</span>
                <code className="mono" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{cookies().get('resetlink')!.value}</code>
              </div>
            )}
          </div>
          <div className="stack">
            <h2 className="h3">Fees</h2>
            <form action={settingsAction} className="f">
              <label className="field"><span>Commission on first sale (%)</span><input name="primary_commission_pct" defaultValue={primary} inputMode="decimal" /></label>
              <label className="field"><span>Fee on resales (%)</span><input name="resale_fee_pct" defaultValue={resale} inputMode="decimal" /></label>
              <label className="field"><span>Dealer’s share of every resale (%)</span><input name="dealer_royalty_pct" defaultValue={royalty} inputMode="decimal" /></label>
              <button className="btn ghost sm" style={{ justifySelf: 'start' }}>Save fees</button>
            </form>
          </div>
        </div>

        <div className="stack">
          <h2 className="h3">Payouts to send</h2>
          {payouts.length === 0 ? <div className="empty small">Nothing owed.</div> : (
            <div className="scroll"><table className="t">
              <thead><tr><th>To</th><th>For</th><th>Type</th><th className="r">Amount</th><th></th></tr></thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td>{p.shop || p.handle}<div className="small faint">{p.email}</div></td>
                    <td><Link href={`/p/${p.piece_id}`} className="mono small">{p.piece_id}</Link></td>
                    <td>{p.kind === 'royalty' ? 'Resale share' : 'Sale'}</td>
                    <td className="r mono">{money(p.amount_cents, currency)}</td>
                    <td className="r"><form action={payoutAction}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">Mark paid</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

        <div className="stack">
          <div className="row between"><h2 className="h3">Emails</h2>{!process.env.RESEND_API_KEY && <span className="small muted">No mail service set: emails are only logged here.</span>}</div>
          {outbox.length === 0 ? <div className="empty small">None yet.</div> : (
            <div className="scroll"><table className="t"><tbody>
              {outbox.map((m) => (
                <tr key={m.id}><td className="small">{m.subject}</td><td className="small muted">{m.to_email}</td>
                  <td><span className={`badge ${m.status === 'sent' ? 'live' : m.status === 'failed' ? 'bad' : ''}`}>{m.status}</span></td>
                  <td className="r mono small">{date(m.created_at)}</td></tr>
              ))}
            </tbody></table></div>
          )}
        </div>

        <div className="stack">
          <h2 className="h3">Demo data</h2>
          {hasDemo.length ? (
            <form action={purgeDemoAction} className="stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>Before real dealers and collectors arrive, remove the fictional pieces marked DEMO, their trades, offers and records, and the fictional accounts. Real pieces are not touched. This cannot be undone.</p>
              <label className="row small" style={{ gap: 8 }}><input id="purge-ok" type="checkbox" name="confirm" value="yes" required /> I understand the demo pieces and their history are deleted for good</label>
              <button className="btn ghost sm" style={{ justifySelf: 'start' }}>Remove demo data</button>
            </form>
          ) : (
            <>
              <p className="small muted">Adds fictional dealers, collectors and 8 pieces with a made-up trading history, each marked DEMO, so the market and index can be tried.</p>
              <form action={seedAction}><button className="btn ghost sm">Load demo data</button></form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
