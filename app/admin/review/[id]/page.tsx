import { t } from '@/lib/i18n';
import { imgUrl } from '@/lib/format';
import { notFound } from 'next/navigation';
import Notices from '@/components/Notices';
import { requireRole } from '@/lib/auth';
import { getPiece } from '@/lib/market';
import { setting } from '@/lib/db';
import { CATEGORY_LABEL, money } from '@/lib/format';
import { reviewAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Review' };

export default async function Review({ params, searchParams }: { params: { id: string }; searchParams: { err?: string } }) {
  await requireRole(['admin'], `/admin/review/${params.id}`);
  const d = await getPiece(params.id);
  if (!d) notFound();
  const { piece: p, images } = d;
  const currency = await setting<string>('currency', 'usd');
  return (
    <section className="section">
      <div className="wrap two">
        <div className="stack">
          {images.map((i) => <img key={i.id} src={imgUrl(i.id)} alt="" style={{ border: '1px solid var(--line)' }} />)}
        </div>
        <div className="stack" style={{ gap: 20, alignContent: 'start' }}>
          <span className="label">{t(CATEGORY_LABEL[p.category])} · {p.id}{t(" · from ")}{p.dealer_shop}</span>
          <h1 className="h2">{p.title}</h1>
          <Notices err={searchParams.err} />
          <a href={`/edit/${p.id}`} className="small muted">{t("Correct the details before approving →")}</a>
          <dl className="dl">
            <dt>{t("Asking")}</dt><dd className="mono">{money(p.asking_cents, currency)}</dd>
            <dt>{t("Maker")}</dt><dd>{p.maker || '—'}</dd>
            <dt>{t("Era")}</dt><dd>{p.era || '—'} {p.year_from ?? ''}{p.year_to && p.year_to !== p.year_from ? `–${p.year_to}` : ''}</dd>
            <dt>{t("Condition")}</dt><dd>{p.condition || '—'}</dd>
            <dt>{t("Measurements")}</dt><dd>{p.measurements || '—'}</dd>
          </dl>
          <div><div className="label">{t("Why it is rare")}</div><p style={{ whiteSpace: 'pre-wrap' }}>{p.description || '—'}</p></div>
          <div><div className="label">{t("Provenance")}</div><p style={{ whiteSpace: 'pre-wrap' }}>{p.provenance || '—'}</p></div>
          {p.status === 'review' ? (
            <form action={reviewAction} className="f">
              <input type="hidden" name="id" value={p.id} />
              <label className="field"><span>{t("Note")}</span><textarea name="note" placeholder={t("Shown to the dealer. On approval it is also written into the record.")} /></label>
              <div className="row">
                <button className="btn" name="decision" value="approve">{t("Approve and list")}</button>
                <button className="btn bad" name="decision" value="reject">{t("Reject")}</button>
              </div>
            </form>
          ) : <div className="notice">{t("Already ")}{p.status}.</div>}
        </div>
      </div>
    </section>
  );
}
