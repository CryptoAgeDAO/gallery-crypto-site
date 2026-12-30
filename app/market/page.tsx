import { t, L } from '@/lib/i18n';
import Link from 'next/link';
import PieceGrid from '@/components/PieceGrid';
import { listDealers, listPieces } from '@/lib/market';
import { setting } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Market' };

const CATS = [['', 'See all'], ['vintage', 'Vintage'], ['art', 'Art'], ['collab', 'Collaboration']];
const STATES = [['', 'All'], ['sale', 'For sale'], ['held', 'Not for sale'], ['traded', 'Sold before'], ['offers', 'Has offers']];
const SORTS = [['', 'Newest'], ['price_desc', 'Price, high to low'], ['price_asc', 'Price, low to high'], ['change', 'Biggest rise']];

type SP = { cat?: string; sort?: string; listed?: string; dealer?: string; state?: string; min?: string; max?: string };

export default async function Market({ searchParams }: { searchParams: SP }) {
  const { cat = '', sort = '', dealer = '', min = '', max = '' } = searchParams;
  const state = searchParams.state || (searchParams.listed === '1' ? 'sale' : '');
  const cents = (v: string) => (v && Number(v) > 0 ? Math.round(Number(v) * 100) : undefined);
  const [items, currency, dealers] = await Promise.all([
    listPieces({ category: cat, sort, state, dealer: dealer || undefined, min: cents(min), max: cents(max) }),
    setting<string>('currency', 'usd'),
    listDealers(),
  ]);
  const link = (o: Record<string, string>) => {
    const p = new URLSearchParams({ cat, sort, state, dealer, min, max, ...o });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/market${p.size ? `?${p}` : ''}`;
  };
  const active = [state, sort, dealer, min, max].filter(Boolean).length;
  const radio = (name: string, opts: string[][], cur: string) => (
    <div className="opts">
      {opts.map(([v, l]) => (
        <label key={v}><input type="radio" name={name} value={v} defaultChecked={cur === v} /><span>{t(l)}</span></label>
      ))}
    </div>
  );
  return (
    <>
      <h1 className="sr">{t("Market")}</h1>
      <div className="shopbar">
        <span className="side-l">{L(`${items.length} ${items.length === 1 ? 'piece' : 'pieces'}`, `${items.length}点`)}{dealer && <> · <Link href={link({ dealer: '' })}>{dealer} ✕</Link></>}</span>
        <nav className="cats" aria-label={t("Categories")}>
          {CATS.map(([v, l]) => <Link key={v} href={link({ cat: v })} className={cat === v ? 'on' : ''}>{t(l)}</Link>)}
        </nav>
        <div className="side">
          <details className="filters">
            <summary>{t("Filters")}{active ? ` (${active})` : ''}</summary>
            <form className="panel" action="/market">
              {cat && <input type="hidden" name="cat" value={cat} />}
              <fieldset><legend>{t("Sort")}</legend>{radio('sort', SORTS, sort)}</fieldset>
              <fieldset><legend>{t("Availability")}</legend>{radio('state', STATES, state)}</fieldset>
              <fieldset>
                <legend>{t("Price (")}{currency.toUpperCase()})</legend>
                <div className="range">
                  <input id="f-min" name="min" inputMode="decimal" placeholder={t("Min")} defaultValue={min} aria-label={t("Minimum price")} />
                  <span className="faint">–</span>
                  <input id="f-max" name="max" inputMode="decimal" placeholder={t("Max")} defaultValue={max} aria-label={t("Maximum price")} />
                </div>
              </fieldset>
              {dealers.length > 0 && (
                <fieldset>
                  <legend>{t("Dealer")}</legend>
                  {radio('dealer', [['', t("Any")], ...dealers.map((d) => [d.handle, d.shop])], dealer)}
                </fieldset>
              )}
              <div className="row between">
                <Link href={cat ? `/market?cat=${cat}` : '/market'} className="small muted">{t("Clear")}</Link>
                <button className="btn">{t("Apply")}</button>
              </div>
            </form>
          </details>
        </div>
      </div>
      <PieceGrid items={items} currency={currency} />
    </>
  );
}
