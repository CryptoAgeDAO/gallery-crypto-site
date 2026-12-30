import { t } from '@/lib/i18n';
import { imgUrl } from '@/lib/format';
import Link from 'next/link';
import { one, q, setting } from '@/lib/db';
import { currentUser, readToken } from '@/lib/auth';
import { money, date } from '@/lib/format';
import { linkTapAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Tag check', robots: { index: false } };

const TEN_MIN = 10 * 60 * 1000;

export default async function TagPage({ params, searchParams }: { params: { uid: string }; searchParams: { s?: string; replay?: string; err?: string } }) {
  if (params.uid === 'invalid') {
    return (
      <Shell tone="err" title={t("This tag could not be verified")}>{t(
          "The code from this tag does not match a GALLERY CRYPTO tag. It may be a copy. Do not rely on it, and contact us with a photo of the piece."
        )}</Shell>
    );
  }
  const uid = params.uid.toUpperCase().replace(/[^0-9A-F]/g, '');
  const tok = readToken<{ uid: string; n: number; t: number }>(searchParams.s, TEN_MIN);
  const live = tok && tok.uid === uid ? tok : null;
  const [tag, user, currency] = await Promise.all([
    one<any>('select * from tags where uid = $1', [uid]),
    currentUser(),
    setting<string>('currency', 'usd'),
  ]);
  const piece = tag?.piece_id
    ? await one<any>(
        `select p.id, p.title, p.era, o.handle as owner, d.shop,
                (select id::text from images i where i.piece_id = p.id order by pos limit 1) as cover,
                (select price_cents from orders x where x.piece_id = p.id and x.status='paid' order by paid_at desc limit 1) as last_price
           from pieces p join users o on o.id = p.owner_id join users d on d.id = p.dealer_id where p.id = $1`,
        [tag.piece_id],
      )
    : null;

  if (!live) {
    return (
      <Shell tone="warn" title={searchParams.replay ? t("This link was already used") : t("Tap the tag to check it")}>{t(
          "Each tap of a GALLERY CRYPTO tag makes a new one-time link. This one has been opened before or has expired, so it proves nothing on its own. Hold your phone to the tag on the piece to check it again."
        )}{piece && <p style={{ marginTop: 12 }}>{t("This tag is registered to ")}<Link href={`/p/${piece.id}`} className="mono">{piece.id}</Link>.</p>}
      </Shell>
    );
  }

  if (!piece) {
    const free = user?.role === 'admin'
      ? await q<{ id: string; title: string }>(
          `select p.id, p.title from pieces p left join tags t on t.piece_id = p.id
            where p.status = 'approved' and t.uid is null and p.tag_uid is null order by p.approved_at desc limit 200`)
      : [];
    return (
      <Shell tone="ok" title={t("Genuine tag, not linked yet")}>{t("This is a genuine GALLERY CRYPTO tag (")}<span className="mono">{uid}</span>{t(", tap ")}{live.n}{t("), but it is not attached to a piece yet.")}{searchParams.err && <div className="notice err" style={{ marginTop: 12 }}>{searchParams.err}</div>}
        {user?.role === 'admin' && (
          <form action={linkTapAction} className="f" style={{ marginTop: 16 }}>
            <input type="hidden" name="uid" value={uid} />
            <input type="hidden" name="s" value={searchParams.s} />
            <label className="field"><span>{t("Attach to piece")}</span>
              <select name="piece" required>{free.map((p) => <option key={p.id} value={p.id}>{p.id} — {p.title}</option>)}</select>
            </label>
            <button className="btn" disabled={!free.length}>{t("Link this tag")}</button>
          </form>
        )}
      </Shell>
    );
  }

  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 560, gap: 20 }}>
        <div className="notice ok"><b>{t("Genuine.")}</b>{t(" This tag belongs to ")}{piece.id}{t(". Checked just now · tap no. ")}{live.n}</div>
        {piece.cover && <img src={imgUrl(piece.cover)} alt={piece.title} style={{ border: '1px solid var(--line)', aspectRatio: '4/5', objectFit: 'cover' }} />}
        <span className="label">{piece.id}</span>
        <h1 className="h2">{piece.title}</h1>
        <dl className="dl">
          <dt>{t("Owner")}</dt><dd className="mono">{piece.owner}</dd>
          <dt>{t("Found by")}</dt><dd>{piece.shop}</dd>
          {piece.era && <><dt>{t("Era")}</dt><dd>{piece.era}</dd></>}
          <dt>{t("Last sale")}</dt><dd className="mono">{money(piece.last_price, currency)}</dd>
          <dt>{t("Taps")}</dt><dd className="mono">{tag.taps}{tag.last_tap_at ? ` · last ${date(tag.last_tap_at)}` : ''}</dd>
        </dl>
        <div className="row">
          <Link href={`/p/${piece.id}`} className="btn">{t("Open the piece")}</Link>
          <Link href={`/verify/${piece.id}`} className="btn ghost">{t("Check the record")}</Link>
        </div>
      </div>
    </section>
  );
}

function Shell({ tone, title, children }: { tone: 'ok' | 'warn' | 'err'; title: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 560, gap: 16 }}>
        <span className={`badge ${tone === 'ok' ? 'live' : tone === 'warn' ? 'warn' : 'bad'}`} style={{ justifySelf: 'start' }}>
          {tone === 'ok' ? t("Verified") : tone === 'warn' ? t("Not a live tap") : t("Failed")}
        </span>
        <h1 className="h2">{title}</h1>
        <div className="muted">{children}</div>
      </div>
    </section>
  );
}
