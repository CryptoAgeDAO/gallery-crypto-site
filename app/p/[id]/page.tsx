import Link from 'next/link';
import { notFound } from 'next/navigation';
import LineChart from '@/components/LineChart';
import Notices from '@/components/Notices';
import { getPiece } from '@/lib/market';
import { currentUser } from '@/lib/auth';
import { setting } from '@/lib/db';
import { CATEGORY_LABEL, date, money, pct } from '@/lib/format';
import { buyAction, listAction, tagAction, unlistAction } from '@/app/actions';
import { releaseExpiredHolds } from '@/lib/trade';
import EventLine from '@/components/EventLine';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { id: string } }) {
  const d = await getPiece(params.id);
  return { title: d ? `${d.piece.title} (${d.piece.id})` : 'Not found' };
}

export default async function PiecePage({ params, searchParams }: { params: { id: string }; searchParams: { ok?: string; err?: string } }) {
  await releaseExpiredHolds();
  const [d, user, currency] = await Promise.all([getPiece(params.id), currentUser(), setting<string>('currency', 'usd')]);
  if (!d) notFound();
  const { piece: p, images, listing, sales, events } = d;
  const canSee = p.status === 'approved' || user?.role === 'admin' || user?.id === p.dealer_id;
  if (!canSee) notFound();
  const isOwner = user?.id === p.owner_id;
  const last = sales.at(-1);
  const prev = sales.at(-2);
  const ch = last && prev ? last.price_cents / prev.price_cents - 1 : null;
  const first = sales[0];
  const sinceFirst = last && first && sales.length > 1 ? last.price_cents / first.price_cents - 1 : null;

  return (
    <>
      <section className="section">
        <div className="wrap two">
          <div className="gallery">
            <div className="main">{images[0] && <img src={`/api/img/${images[0].id}`} alt={p.title} />}</div>
            {images.length > 1 && (
              <div className="thumbs">{images.slice(1).map((i) => <a key={i.id} href={`/api/img/${i.id}`}><img src={`/api/img/${i.id}`} alt="" loading="lazy" /></a>)}</div>
            )}
          </div>
          <div className="stack" style={{ gap: 22, alignContent: 'start' }}>
            <Notices ok={searchParams.ok} err={searchParams.err} />
            <div className="row">
              <span className="label">{CATEGORY_LABEL[p.category]} · {p.id}</span>
              {p.is_demo && <span className="badge">Demo</span>}
              {p.status !== 'approved' && <span className={`badge ${p.status === 'rejected' ? 'bad' : 'warn'}`}>{p.status === 'review' ? 'In review' : 'Rejected'}</span>}
            </div>
            <h1 className="display" style={{ fontSize: 'clamp(34px,4.4vw,52px)' }}>{p.title}</h1>

            <div className="price-box">
              {listing ? (
                <>
                  <div className="row between">
                    <span className="label">{listing.kind === 'primary' ? 'From the dealer' : 'Offered by the owner'}</span>
                    {listing.status === 'reserved' && <span className="badge warn">Checkout in progress</span>}
                  </div>
                  <div className="big">{money(listing.price_cents, currency)}</div>
                  {isOwner ? (
                    listing.status === 'active' && (
                      <form action={unlistAction}><input type="hidden" name="piece" value={p.id} /><button className="btn ghost">Withdraw listing</button></form>
                    )
                  ) : listing.status === 'active' ? (
                    <form action={buyAction}>
                      <input type="hidden" name="listing" value={listing.id} />
                      <input type="hidden" name="piece" value={p.id} />
                      <button className="btn" style={{ width: '100%' }}>{user ? 'Buy now' : 'Sign in to buy'}</button>
                    </form>
                  ) : (
                    <p className="small muted">Someone is paying for this piece right now. If they don’t finish within 30 minutes, it comes back on sale.</p>
                  )}
                  <p className="small faint" style={{ margin: 0 }}>Card or Apple Pay. Ownership moves to you in the record the moment payment clears.</p>
                </>
              ) : (
                <>
                  <span className="label">Not for sale</span>
                  <div className="big">{last ? money(last.price_cents, currency) : '—'}</div>
                  <span className="small muted">{last ? `Last sale ${date(last.paid_at)}` : 'Never traded'}</span>
                  {isOwner && p.status === 'approved' && (
                    <form action={listAction} className="row" style={{ alignItems: 'stretch' }}>
                      <input type="hidden" name="piece" value={p.id} />
                      <input name="price" inputMode="decimal" placeholder={`Your price (${currency.toUpperCase()})`} required style={{ flex: 1, minWidth: 160 }} />
                      <button className="btn">List for sale</button>
                    </form>
                  )}
                </>
              )}
            </div>

            <dl className="dl">
              <dt>Owner</dt><dd className="mono">{p.owner_handle}{isOwner && <span className="muted"> (you)</span>}</dd>
              <dt>Found by</dt><dd>{p.dealer_shop}{p.dealer_city ? `, ${p.dealer_city}` : ''}{p.dealer_instagram && <span className="muted"> · @{p.dealer_instagram}</span>}</dd>
              {p.maker && <><dt>Maker</dt><dd>{p.maker}</dd></>}
              {p.era && <><dt>Era</dt><dd>{p.era}{p.year_from ? ` (${p.year_from}${p.year_to && p.year_to !== p.year_from ? `–${p.year_to}` : ''})` : ''}</dd></>}
              {p.condition && <><dt>Condition</dt><dd>{p.condition}</dd></>}
              {p.measurements && <><dt>Measurements</dt><dd>{p.measurements}</dd></>}
              {p.tag_uid && <><dt>Tag</dt><dd className="mono">{p.tag_uid}</dd></>}
            </dl>
            {p.description && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.description}</p>}
            {p.provenance && <div><div className="label" style={{ marginBottom: 6 }}>Provenance</div><p className="muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{p.provenance}</p></div>}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap two">
          <div className="stack">
            <div className="row between">
              <h2 className="h3">Price history</h2>
              <span className="small mono">
                {ch != null && <span className={ch >= 0 ? 'up' : 'down'}>{pct(ch)} last trade</span>}
                {sinceFirst != null && <span className="muted"> · {pct(sinceFirst)} since first sale</span>}
              </span>
            </div>
            <LineChart
              ariaLabel={`Sale prices of ${p.title}`}
              points={sales.map((s) => ({ label: new Date(s.paid_at).toISOString().slice(0, 10), value: s.price_cents / 100 }))}
              fmt={(v) => money(v * 100, currency)}
              height={220}
            />
            {sales.length > 0 && (
              <div className="scroll">
                <table className="t">
                  <thead><tr><th>Date</th><th>From</th><th>To</th><th className="r">Price</th><th className="r">Change</th></tr></thead>
                  <tbody>
                    {[...sales].reverse().map((s, i, arr) => {
                      const before = arr[i + 1];
                      const c = before ? s.price_cents / before.price_cents - 1 : null;
                      return (
                        <tr key={String(s.paid_at)}>
                          <td className="mono small">{date(s.paid_at)}</td>
                          <td className="mono small">{s.seller}</td>
                          <td className="mono small">{s.buyer}</td>
                          <td className="r mono">{money(s.price_cents, currency)}</td>
                          <td className={`r mono ${c == null ? 'faint' : c >= 0 ? 'up' : 'down'}`}>{c == null ? 'first' : pct(c)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className="stack">
            <div className="row between">
              <h2 className="h3">Record</h2>
              <Link href={`/verify/${p.id}`} className="small muted">Check the record →</Link>
            </div>
            <div className="ledger">
              {events.map((e) => (
                <div className="ev" key={e.seq}>
                  <span className="seq">#{e.seq}</span>
                  <EventLine e={e} currency={currency} />
                  <span className="small faint mono">{date(e.at)}</span>
                </div>
              ))}
            </div>
            {user?.role === 'admin' && <a href={`/edit/${p.id}`} className="small muted">Edit this piece →</a>}
            {user?.role === 'admin' && (
              <form action={tagAction} className="row" style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={p.id} />
                <input name="uid" placeholder="NFC tag UID (hex)" style={{ flex: 1, minWidth: 180 }} />
                <button className="btn ghost sm">Link tag</button>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
