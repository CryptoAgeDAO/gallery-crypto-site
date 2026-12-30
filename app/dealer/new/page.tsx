import { t } from '@/lib/i18n';
import Notices from '@/components/Notices';
import PieceForm from '@/components/PieceForm';
import { requireRole } from '@/lib/auth';
import { setting } from '@/lib/db';
import { submitPieceAction } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Register a piece' };

export default async function NewPiece({ searchParams }: { searchParams: { err?: string } }) {
  await requireRole(['dealer', 'admin'], '/dealer/new');
  const [currency, commission, royalty] = await Promise.all([
    setting<string>('currency', 'usd'),
    setting<number>('primary_commission_pct', 20),
    setting<number>('dealer_royalty_pct', 2),
  ]);
  return (
    <section className="section">
      <div className="wrap stack" style={{ gap: 20, maxWidth: 720 }}>
        <span className="label">{t("Dealer")}</span>
        <h1 className="h2">{t("Register a rare piece")}</h1>
        <p className="muted small">{t(
          "Take the photos on the spot and save a draft; finish the details later. GALLERY CRYPTO reviews every piece before it goes on sale. First sale: you receive the asking price minus "
        )}{commission}{t("%. Every resale after that pays you ")}{royalty}%.
        </p>
        <Notices err={searchParams.err} />
        <PieceForm action={submitPieceAction} currency={currency} canSubmit />
      </div>
    </section>
  );
}
