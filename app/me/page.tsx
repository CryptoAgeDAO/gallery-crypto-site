import { t } from '@/lib/i18n';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { requireUser } from '@/lib/auth';
import { listPieces } from '@/lib/market';
import { q, setting } from '@/lib/db';
import { date, money, pct } from '@/lib/format';
import PhoneSettings from '@/components/PhoneSettings';
import { FaceIdSetup } from '@/components/FaceId';
import { passkeysOf } from '@/lib/passkeys';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your collection' };

export default async function Me({ searchParams }: { searchParams: { ok?: string } }) {
  const user = await requireUser('/me');
  const [owned, orders, currency, keys] = await Promise.all([
    listPieces({ ownerId: user.id, limit: 500 }),
    q<any>(
      `select o.*, p.title from orders o join pieces p on p.id = o.piece_id
        where (o.buyer_id = $1 or o.seller_id = $1) and o.status = 'paid' order by o.paid_at desc limit 50`,
      [user.id],
    ),
    setting<string>('currency', 'usd'),
    passkeysOf(user.id),
  ]);
  const paidFor = new Map<string, number>();
  for (const o of [...orders].reverse()) if (o.buyer_id === user.id) paidFor.set(o.piece_id, o.price_cents);
  const value = owned.reduce((s, p) => s + (p.last_price ?? 0), 0);
  const cost = owned.reduce((s, p) => s + (paidFor.get(p.id) ?? 0), 0);
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 28 }}>
        <div className="row between">
          <h1 className="h2">{t("Your collection")}</h1>
          <Notices ok={searchParams.ok} />
          <span className="mono muted">
            {user.handle} · {user.role === 'admin' ? t("Administrator") : user.role === 'dealer' ? t("Dealer account") : t("Collector account")}
          </span>
        </div>
        {keys.length === 0 && (
          <div className="faceid-nudge stack" style={{ gap: 12 }}>
            <strong>{t("Never get a password error on your phone again")}</strong>
            <p className="small muted">{t("Turn on Face ID once on this phone. From then on, “Sign in with Face ID” is all you press. Do it again on each phone or computer you use.")}</p>
            <FaceIdSetup text={{
              turnOn: t("Turn on Face ID"),
              failed: t("Face ID could not be set up. Try again."),
              already: t("Face ID is already on for this device."),
              unsupported: t("This browser cannot use Face ID. Open the site in Safari on your iPhone."),
            }} />
          </div>
        )}
        <div className="stats">
          <div className="stat"><div className="label">{t("Pieces")}</div><div className="v">{owned.length}</div></div>
          <div className="stat"><div className="label">{t("At last sale prices")}</div><div className="v">{money(value, currency)}</div></div>
          <div className="stat"><div className="label">{t("You paid")}</div><div className="v">{money(cost, currency)}</div></div>
        </div>
        {owned.length === 0 ? (
          <div className="empty">{t("You don’t own any pieces yet. ")}<Link href="/market">{t("Browse the market →")}</Link></div>
        ) : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>{t("Piece")}</th><th className="r">{t("You paid")}</th><th className="r">{t("Last sale")}</th><th className="r">{t("Change")}</th><th>{t("Status")}</th></tr></thead>
              <tbody>
                {owned.map((p) => {
                  const paid = paidFor.get(p.id);
                  const ch = paid && p.last_price ? p.last_price / paid - 1 : null;
                  return (
                    <tr key={p.id}>
                      <td><Link href={`/p/${p.id}`}>{p.title}</Link><div className="faint small mono">{p.id}</div></td>
                      <td className="r mono">{money(paid, currency)}</td>
                      <td className="r mono">{money(p.last_price, currency)}</td>
                      <td className={`r mono ${ch == null ? 'faint' : ch >= 0 ? 'up' : 'down'}`}>{pct(ch)}</td>
                      <td>{p.listing_id ? <span className="badge live">{t("Listed ")}{money(p.listing_price, currency)}</span> : <Link href={`/p/${p.id}`} className="small muted">{t("List for sale →")}</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <h2 className="h3">{t("Trades")}</h2>
        {orders.length === 0 ? <div className="empty small">{t("No trades yet.")}</div> : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>{t("Date")}</th><th>{t("Piece")}</th><th>{t("Side")}</th><th className="r">{t("Price")}</th><th className="r">{t("You received")}</th></tr></thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="mono small">{date(o.paid_at)}</td>
                    <td><Link href={`/p/${o.piece_id}`}>{o.title}</Link></td>
                    <td>{o.buyer_id === user.id ? t("Bought") : t("Sold")}</td>
                    <td className="r mono">{money(o.price_cents, currency)}</td>
                    <td className="r mono">{o.seller_id === user.id ? money(o.seller_net_cents, currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <PhoneSettings userId={user.id} />
      </div>
    </section>
  );
}
