import Notices from '@/components/Notices';
import { requireRole } from '@/lib/auth';
import { setting } from '@/lib/db';
import SubmitForm from './SubmitForm';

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
      <div className="wrap stack" style={{ gap: 24, maxWidth: 720 }}>
        <span className="label">Dealer</span>
        <h1 className="h2">Register a rare piece</h1>
        <p className="muted">
          GALLERY CRYPTO reviews every piece before it goes on sale. On the first sale you receive the asking price minus {commission}%.
          Every later resale pays you {royalty}% of the price, for as long as the piece trades.
        </p>
        <Notices err={searchParams.err} />
        <SubmitForm currency={currency} />
      </div>
    </section>
  );
}
