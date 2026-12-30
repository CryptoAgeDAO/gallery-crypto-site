import { t } from '@/lib/i18n';
import { notFound, redirect } from 'next/navigation';
import Notices from '@/components/Notices';
import PieceForm from '@/components/PieceForm';
import { requireRole } from '@/lib/auth';
import { one, q, setting } from '@/lib/db';
import { editPieceAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Edit piece' };

export default async function EditPiece({ params, searchParams }: { params: { id: string }; searchParams: { err?: string } }) {
  const user = await requireRole(['dealer', 'admin'], `/edit/${params.id}`);
  const p = await one<any>('select * from pieces where id = $1', [params.id]);
  if (!p) notFound();
  const isAdmin = user.role === 'admin';
  const editable = isAdmin || (p.dealer_id === user.id && (p.status === 'draft' || p.status === 'rejected'));
  if (!editable) redirect(`/p/${p.id}`);
  const [images, currency] = await Promise.all([
    q<{ id: string }>('select id::text from images where piece_id = $1 order by pos', [p.id]),
    setting<string>('currency', 'usd'),
  ]);
  const draftLike = p.status === 'draft' || p.status === 'rejected';
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 20, maxWidth: 720 }}>
        <span className="label">{p.id} · {p.status === 'draft' ? t("Draft") : p.status === 'rejected' ? t("Not accepted") : p.status === 'review' ? t("In review") : t("On the market")}</span>
        <h1 className="h2">{t("Edit ")}{p.title}</h1>
        {p.status === 'rejected' && p.review_note && <div className="notice">{t("Review note: ")}{p.review_note}</div>}
        {p.status === 'approved' && <div className="notice">{t(
          "This piece is public. Every change you save is written into its record, showing what it was before and after."
        )}</div>}
        <Notices err={searchParams.err} />
        <PieceForm
          action={editPieceAction}
          currency={currency}
          images={images}
          canSubmit={draftLike && p.dealer_id === user.id}
          priceLocked={p.status === 'approved'}
          values={{
            id: p.id, category: p.category, title: p.title, maker: p.maker, era: p.era, year_from: p.year_from, year_to: p.year_to,
            description: p.description, condition: p.condition, measurements: p.measurements, provenance: p.provenance,
            asking: p.asking_cents ? String(p.asking_cents / 100) : '', status: p.status,
          }}
        />
      </div>
    </section>
  );
}
