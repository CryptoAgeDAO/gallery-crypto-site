import { t } from '@/lib/i18n';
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
  const tot = totals[0];
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 36 }}>
        <div className="row between"><h1 className="h2">{t("Admin")}</h1>{demoPayments() && <span className="badge warn">{t("Test payments")}</span>}</div>
        <Notices ok={searchParams.ok} err={searchParams.err} />
        {tagKeys().factory && (
          <div className="notice">{t("NFC tag keys are still the factory defaults (all zeros). Set ")}<span className="mono">{t("TAG_META_KEY")}</span>{t(" and ")}<span className="mono">{t("TAG_FILE_KEY")}</span>{t(" before programming real tags, or anyone could fake a tap.")}</div>
        )}
        {searchParams.invite && (
          <div className="notice ok">{t("Invitation link — send it to the dealer: ")}<span className="mono">{siteUrl()}{t("/invite/")}{searchParams.invite}</span></div>
        )}
        <div className="stats">
          <div className="stat"><div className="label">{t("Waiting for review")}</div><div className="v">{queue.length}</div></div>
          <div className="stat"><div className="label">{t("Trades")}</div><div className="v">{tot.n}</div></div>
          <div className="stat"><div className="label">{t("Traded value")}</div><div className="v">{money(tot.gmv, currency)}</div></div>
          <div className="stat"><div className="label">{t("Fees earned")}</div><div className="v">{money(tot.fees, currency)}</div></div>
        </div>

        <div className="stack">
          <h2 className="h3">{t("Review queue")}</h2>
          {queue.length === 0 ? <div className="empty small">{t("Nothing waiting.")}</div> : (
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
            <h2 className="h3">{t("Dealers")}</h2>
            <form action={inviteAction} className="row">
              <input name="email" type="email" placeholder={t("dealer@example.com")} required style={{ flex: 1, minWidth: 200 }} />
              <button className="btn sm">{t("Create invitation")}</button>
            </form>
            <table className="t"><tbody>
              {dealers.map((d) => (
                <tr key={d.handle}><td>{d.shop}<div className="small faint">{d.email}</div></td><td>{d.city}</td><td className="r mono">{d.pieces}</td></tr>
              ))}
              {invites.filter((i) => !i.used_at).map((i) => (
                <tr key={i.code}><td className="muted">{i.email}<div className="small faint mono">{t("/invite/")}{i.code}</div></td><td className="muted small">{t("Invited")}</td><td className="r mono small">{date(i.created_at)}</td></tr>
              ))}
            </tbody></table>
            <form action={adminResetLinkAction} className="row">
              <input name="email" type="email" placeholder={t("Forgot password? their email")} required style={{ flex: 1, minWidth: 200 }} />
              <button className="btn ghost sm">{t("Make a reset link")}</button>
            </form>
            {cookies().get('resetlink')?.value && (
              <div className="notice ok stack" style={{ gap: 6 }}>
                <span>{t(
                  "Send this link to them yourself. It works once, for one hour, and is shown here for five minutes."
                )}</span>
                <code className="mono" style={{ wordBreak: 'break-all', userSelect: 'all' }}>{cookies().get('resetlink')!.value}</code>
              </div>
            )}
          </div>
          <div className="stack">
            <h2 className="h3">{t("Fees")}</h2>
            <form action={settingsAction} className="f">
              <label className="field"><span>{t("Commission on first sale (%)")}</span><input name="primary_commission_pct" defaultValue={primary} inputMode="decimal" /></label>
              <label className="field"><span>{t("Fee on resales (%)")}</span><input name="resale_fee_pct" defaultValue={resale} inputMode="decimal" /></label>
              <label className="field"><span>{t("Dealer’s share of every resale (%)")}</span><input name="dealer_royalty_pct" defaultValue={royalty} inputMode="decimal" /></label>
              <button className="btn ghost sm" style={{ justifySelf: 'start' }}>{t("Save fees")}</button>
            </form>
          </div>
        </div>

        <div className="stack">
          <h2 className="h3">{t("Payouts to send")}</h2>
          {payouts.length === 0 ? <div className="empty small">{t("Nothing owed.")}</div> : (
            <div className="scroll"><table className="t">
              <thead><tr><th>{t("To")}</th><th>{t("For")}</th><th>{t("Type")}</th><th className="r">{t("Amount")}</th><th></th></tr></thead>
              <tbody>
                {payouts.map((p) => (
                  <tr key={p.id}>
                    <td>{p.shop || p.handle}<div className="small faint">{p.email}</div></td>
                    <td><Link href={`/p/${p.piece_id}`} className="mono small">{p.piece_id}</Link></td>
                    <td>{p.kind === 'royalty' ? t("Resale share") : t("Sale")}</td>
                    <td className="r mono">{money(p.amount_cents, currency)}</td>
                    <td className="r"><form action={payoutAction}><input type="hidden" name="id" value={p.id} /><button className="btn ghost sm">{t("Mark paid")}</button></form></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>

        <div className="stack">
          <div className="row between"><h2 className="h3">{t("Emails")}</h2>{!process.env.RESEND_API_KEY && <span className="small muted">{t("No mail service set: emails are only logged here.")}</span>}</div>
          {outbox.length === 0 ? <div className="empty small">{t("None yet.")}</div> : (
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
          <h2 className="h3">{t("Demo data")}</h2>
          {hasDemo.length ? (
            <form action={purgeDemoAction} className="stack" style={{ gap: 10 }}>
              <p className="small muted" style={{ margin: 0 }}>{t(
                "Before real dealers and collectors arrive, remove the fictional pieces marked DEMO, their trades, offers and records, and the fictional accounts. Real pieces are not touched. This cannot be undone."
              )}</p>
              <label className="row small" style={{ gap: 8 }}><input id="purge-ok" type="checkbox" name="confirm" value="yes" required />{t(" I understand the demo pieces and their history are deleted for good")}</label>
              <button className="btn ghost sm" style={{ justifySelf: 'start' }}>{t("Remove demo data")}</button>
            </form>
          ) : (
            <>
              <p className="small muted">{t(
                "Adds fictional dealers, collectors and 8 pieces with a made-up trading history, each marked DEMO, so the market and index can be tried."
              )}</p>
              <form action={seedAction}><button className="btn ghost sm">{t("Load demo data")}</button></form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
