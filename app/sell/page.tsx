import { t, L } from '@/lib/i18n';
import { imgUrl } from '@/lib/format';
import Link from 'next/link';
import Notices from '@/components/Notices';
import { requireUser } from '@/lib/auth';
import { listPieces } from '@/lib/market';
import { offersMadeBy, offersToOwner } from '@/lib/offers';
import { releaseExpiredHolds } from '@/lib/trade';
import { setting } from '@/lib/db';
import { date, money } from '@/lib/format';
import { decideOfferAction, listAction, payOfferAction, unlistAction, withdrawOfferAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Sell & offers' };

const STATUS: Record<string, string> = {
  open: 'Waiting for the owner', accepted: 'Accepted — pay to complete', declined: 'Declined',
  withdrawn: 'Withdrawn', lapsed: 'Accepted, not paid in time', closed: 'Closed', paid: 'Bought',
};

export default async function Sell({ searchParams }: { searchParams: { ok?: string; err?: string } }) {
  const user = await requireUser('/sell');
  await releaseExpiredHolds();
  const [owned, incoming, made, currency] = await Promise.all([
    listPieces({ ownerId: user.id, limit: 500 }),
    offersToOwner(user.id),
    offersMadeBy(user.id),
    setting<string>('currency', 'usd'),
  ]);
  const toPay = made.filter((f) => f.status === 'accepted');
  const byPiece = new Map<string, typeof incoming>();
  for (const f of incoming) byPiece.set(f.piece_id, [...(byPiece.get(f.piece_id) ?? []), f]);

  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 36, maxWidth: 920 }}>
        <div className="stack" style={{ gap: 6 }}>
          <h1 className="h2">{t("Sell & offers")}</h1>
          <p className="muted" style={{ margin: 0 }}>{t(
            "Put pieces you own back on the market at your own price, answer offers from other collectors, and follow the offers you have made."
          )}</p>
        </div>
        <Notices ok={searchParams.ok} err={searchParams.err} />

        {toPay.length > 0 && (
          <div className="stack" style={{ gap: 10 }}>
            <h2 className="h3">{t("Accepted offers to pay")}</h2>
            {toPay.map((f) => (
              <form key={f.id} action={payOfferAction} className="notice ok row between" style={{ flexWrap: 'wrap', gap: 12 }}>
                <span><Link href={`/p/${f.piece_id}`}>{f.title}</Link>{t(" · held for you until ")}{f.reserved_until ? date(f.reserved_until, true) : 'soon'}</span>
                <input type="hidden" name="order" value={f.order_id ?? ''} />
                <button className="btn sm">{t("Pay ")}{money(f.amount_cents, currency)}</button>
              </form>
            ))}
          </div>
        )}

        <div className="stack" style={{ gap: 0 }}>
          <div className="row between" style={{ paddingBottom: 12 }}>
            <h2 className="h3">{t("Your pieces")}</h2>
            <span className="small muted">{owned.length}{t(" owned · ")}{owned.filter((p) => p.listing_id).length}{t(" for sale · ")}{incoming.length}{t(" open offers")}</span>
          </div>
          {owned.length === 0 ? (
            <div className="empty">{t("You don’t own any pieces yet. Once you buy one, you can resell it here. ")}<Link href="/market">{t("Browse the market →")}</Link></div>
          ) : owned.map((p) => {
            const offers = byPiece.get(p.id) ?? [];
            return (
              <div key={p.id} className="sell-row">
                <Link href={`/p/${p.id}`}>{p.cover ? <img src={imgUrl(p.cover)} alt="" /> : <span className="ph" />}</Link>
                <div className="stack" style={{ gap: 4, minWidth: 0 }}>
                  <Link href={`/p/${p.id}`}><strong>{p.title}</strong></Link>
                  <span className="mono small muted">
                    {p.id} · {p.listing_id ? L(`For sale ${money(p.listing_price!, currency)}`, `販売中 ${money(p.listing_price!, currency)}`) : t("Not for sale")}
                    {p.last_price ? L(` · last sale ${money(p.last_price, currency)}`, ` · 直近の取引 ${money(p.last_price, currency)}`) : ''}
                  </span>
                  {offers.map((f) => (
                    <form key={f.id} action={decideOfferAction} className="row small" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <span>{t("Offer ")}<span className="mono">{money(f.amount_cents, currency)}</span> <span className="muted">{t("from ")}{f.buyer}</span>{f.note && <span className="muted"> · “{f.note}”</span>}</span>
                      <input type="hidden" name="offer" value={f.id} />
                      <input type="hidden" name="back" value="/sell" />
                      <button className="btn sm" name="decision" value="accept">{t("Accept")}</button>
                      <button className="btn ghost sm" name="decision" value="decline">{t("Decline")}</button>
                    </form>
                  ))}
                </div>
                <div className="acts">
                  {p.listing_id ? (
                    <form action={unlistAction}>
                      <input type="hidden" name="piece" value={p.id} />
                      <input type="hidden" name="back" value="/sell" />
                      <button className="btn ghost sm">{t("Withdraw listing")}</button>
                    </form>
                  ) : (
                    <form action={listAction}>
                      <input type="hidden" name="piece" value={p.id} />
                      <input type="hidden" name="back" value="/sell" />
                      <input id={`price-${p.id}`} name="price" inputMode="decimal" required placeholder={currency.toUpperCase()} />
                      <button className="btn sm">{t("List for sale")}</button>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="stack" style={{ gap: 0 }}>
          <h2 className="h3" style={{ paddingBottom: 12 }}>{t("Offers you made")}</h2>
          {made.length === 0 ? (
            <div className="empty">{t("No offers yet. Any piece in the ")}<Link href="/market">{t("market")}</Link>{t(" takes offers, even ones that aren’t for sale.")}</div>
          ) : made.map((f) => (
            <div key={f.id} className="offer-row" style={{ padding: '12px 0', borderTop: '1px solid var(--line-2)' }}>
              <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                <Link href={`/p/${f.piece_id}`}>{f.title}</Link>
                <span className="small muted"><span className="mono">{money(f.amount_cents, currency)}</span>{t(" · owner ")}{f.owner} · {t(STATUS[f.status] ?? f.status)}</span>
              </div>
              {f.status === 'open' && (
                <form action={withdrawOfferAction}>
                  <input type="hidden" name="offer" value={f.id} />
                  <input type="hidden" name="back" value="/sell" />
                  <button className="btn ghost sm">{t("Withdraw")}</button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
