import { imgUrl } from '@/lib/format';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import LineChart from '@/components/LineChart';
import Notices from '@/components/Notices';
import { getPiece } from '@/lib/market';
import { currentUser } from '@/lib/auth';
import { setting } from '@/lib/db';
import { CATEGORY_LABEL, date, money, pct } from '@/lib/format';
import { buyAction, decideOfferAction, listAction, makeOfferAction, payOfferAction, tagAction, unlistAction, withdrawOfferAction } from '@/app/actions';
import { myOfferOn, offersOnPiece } from '@/lib/offers';
import { releaseExpiredHolds } from '@/lib/trade';
import EventLine from '@/components/EventLine';
import ModelViewer from '@/components/ModelViewer';
import { modelFor } from '@/lib/models';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: { id: string } }) {
  const d = await getPiece(params.id);
  return { title: d ? `${d.piece.title} (${d.piece.id})` : 'Not found' };
}

async function PiecePageInner({ params, searchParams }: { params: { id: string }; searchParams: { ok?: string; err?: string } }) {
  await releaseExpiredHolds();
  const [d, user, currency] = await Promise.all([getPiece(params.id), currentUser(), setting<string>('currency', 'usd')]);
  if (!d) notFound();
  const { piece: p, images, listing, sales, events } = d;
  const canSee = p.status === 'approved' || user?.role === 'admin' || user?.id === p.dealer_id;
  if (!canSee) notFound();
  const isOwner = user?.id === p.owner_id;
  const [offers, mine, model] = await Promise.all([
    offersOnPiece(p.id),
    user && !isOwner ? myOfferOn(p.id, user.id) : Promise.resolve(null),
    modelFor(p.id),
  ]);
  const best = offers[0];
  const forOffer = listing?.offer_id != null;
  const last = sales.at(-1);
  const prev = sales.at(-2);
  const ch = last && prev ? last.price_cents / prev.price_cents - 1 : null;
  const first = sales[0];
  const sinceFirst = last && first && sales.length > 1 ? last.price_cents / first.price_cents - 1 : null;

  return (
    <>
      <section className="piece-hero">
        <div className="stage" tabIndex={0} aria-label={`${images.length} photo${images.length === 1 ? '' : 's'} of ${p.title}`}>
          {model && <div className="shot shot-3d"><ModelViewer glb={model.glb} usdz={model.usdz} poster={model.poster} title={p.title} /></div>}
          {images.length === 0 && !model && <div className="shot" />}
          {images.map((i, n) => (
            <div key={i.id} className="shot"><img src={imgUrl(i.id)} alt={n === 0 ? p.title : ''} loading={n === 0 ? 'eager' : 'lazy'} /></div>
          ))}
        </div>
        {images.length + (model ? 1 : 0) > 1 && <span className="stage-n">{model ? '3D + ' : ''}{images.length} photo{images.length === 1 ? '' : 's'} · scroll sideways</span>}
        <aside className="info-box">
          <div className="info-in">
            <Notices ok={searchParams.ok} err={searchParams.err} />
            <div className="row">
              <span className="label">{CATEGORY_LABEL[p.category]} · {p.id}</span>
              {p.is_demo && <span className="badge">Demo</span>}
              {p.status !== 'approved' && <span className={`badge ${p.status === 'rejected' ? 'bad' : 'warn'}`}>{p.status === 'review' ? 'In review' : 'Rejected'}</span>}
            </div>
            <h1 className="piece-title">{p.title}</h1>

            <div className="price-box plain">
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
                    forOffer
                      ? <p className="small muted">Held for a buyer whose offer the owner accepted.</p>
                      : <p className="small muted">Someone is paying for this piece right now. If they don’t finish within 30 minutes, it comes back on sale.</p>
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

            <nav className="box-links">
              <a href="#details">Details</a>
              {p.status === 'approved' && <a href="#offers">Offers{offers.length ? ` (${offers.length})` : ''}</a>}
              <a href="#record">Price history &amp; record</a>
              {(user?.role === 'admin' || (user?.role === 'dealer' && user.id === p.dealer_id)) && <Link href={`/capture/${p.id}`}>{model ? 'Reshoot in 3D' : 'Shoot in 3D (iPhone)'}</Link>}
            </nav>
          </div>
        </aside>
      </section>

      <section className="section">
        <div className="wrap piece-body">
          <div id="offers" className="stack" style={{ gap: 22 }}>
            {p.status === 'approved' && (
              <div className="price-box offers">
                <div className="row between">
                  <span className="label">Offers</span>
                  <span className="small muted">{offers.length ? `${offers.length} open` : 'None yet'}</span>
                </div>
                <div className="row between">
                  <span className="muted small">Best offer</span>
                  <span className="mono">{best ? money(best.amount_cents, currency) : '—'}</span>
                </div>

                {isOwner ? (
                  offers.length > 0 && (
                    <div className="offer-list">
                      {offers.map((f) => (
                        <div key={f.id} className="offer-row">
                          <div className="stack" style={{ gap: 2, minWidth: 0 }}>
                            <span className="mono">{money(f.amount_cents, currency)} <span className="muted">· {f.buyer}</span></span>
                            {f.note && <span className="small muted">“{f.note}”</span>}
                          </div>
                          <form action={decideOfferAction} className="row" style={{ gap: 6 }}>
                            <input type="hidden" name="offer" value={f.id} />
                            <input type="hidden" name="piece" value={p.id} />
                            <button className="btn sm" name="decision" value="accept">Accept</button>
                            <button className="btn ghost sm" name="decision" value="decline">Decline</button>
                          </form>
                        </div>
                      ))}
                    </div>
                  )
                ) : mine?.status === 'accepted' ? (
                  <form action={payOfferAction} className="stack" style={{ gap: 8 }}>
                    <div className="notice ok">The owner accepted your offer of {money(mine.amount_cents, currency)}. It is held for you for 24 hours.</div>
                    <input type="hidden" name="order" value={mine.order_id ?? ''} />
                    <button className="btn" style={{ width: '100%' }}>Pay {money(mine.amount_cents, currency)}</button>
                  </form>
                ) : user ? (
                  <>
                    {mine && (
                      <form action={withdrawOfferAction} className="row between small">
                        <span>Your offer: <span className="mono">{money(mine.amount_cents, currency)}</span></span>
                        <input type="hidden" name="offer" value={mine.id} />
                        <input type="hidden" name="piece" value={p.id} />
                        <button className="btn ghost sm">Withdraw</button>
                      </form>
                    )}
                    <form action={makeOfferAction} className="stack" style={{ gap: 8 }}>
                      <input type="hidden" name="piece" value={p.id} />
                      <div className="row" style={{ alignItems: 'stretch' }}>
                        <input id="offer-amount" name="amount" inputMode="decimal" required placeholder={`Your offer (${currency.toUpperCase()})`} style={{ flex: 1, minWidth: 140 }} />
                        <button className="btn ghost">{mine ? 'Change offer' : 'Make an offer'}</button>
                      </div>
                      <input id="offer-note" name="note" maxLength={280} placeholder="Note to the owner (optional)" />
                      <span className="small faint">{listing ? 'Offer below the asking price. ' : 'Not for sale, but the owner sees every offer. '}Offers stay open 30 days, and stay on the piece if it changes hands.</span>
                    </form>
                  </>
                ) : (
                  <Link href={`/login?next=/p/${p.id}`} className="small">Sign in to make an offer →</Link>
                )}
              </div>
            )}

          </div>
          <div id="details" className="stack" style={{ gap: 22 }}>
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

      <section className="section" id="record">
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

// While the live site is being checked: if loading the page fails, show the reason to the
// administrator instead of a blank error screen (everyone else sees a short notice).
export default async function PiecePage(props: any) {
  try {
    return await PiecePageInner(props);
  } catch (e: any) {
    if (typeof e?.digest === 'string' && e.digest.startsWith('NEXT_')) throw e;
    console.error('piece page failed', props?.params?.id, e);
    const u = await currentUser().catch(() => null);
    return (
      <section className="section"><div className="wrap stack" style={{ gap: 12, maxWidth: 720 }}>
        <h1 className="h2">This page could not load</h1>
        {u?.role === 'admin'
          ? <pre className="mono small" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{String(e?.message ?? e)}{'\n'}{String(e?.stack ?? '').split('\n').slice(0, 6).join('\n')}</pre>
          : <p className="muted">Please try again in a moment.</p>}
      </div></section>
    );
  }
}
