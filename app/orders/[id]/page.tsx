import { t } from '@/lib/i18n';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { orderFor } from '@/lib/trade';
import { setting } from '@/lib/db';
import { date, money } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Order' };

export default async function Order({ params }: { params: { id: string } }) {
  const user = await requireUser(`/orders/${params.id}`);
  const o = await orderFor(params.id);
  if (!o || (o.buyer_id !== user.id && user.role !== 'admin')) notFound();
  const currency = await setting<string>('currency', 'usd');
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 560, gap: 20 }}>
        <span className="label">{t("Order")}</span>
        <h1 className="h2">{o.status === 'paid' ? t("It’s yours.") : o.status === 'pending' ? t("Waiting for payment") : t("Checkout expired")}</h1>
        <p className="muted">
          {o.status === 'paid'
            ? <>{t("Paid ")}{date(o.paid_at)}. <Link href={`/p/${o.piece_id}`}>{o.title}</Link>{t(" is now recorded under your handle.")}</>
            : o.status === 'pending'
            ? t(
            "Payment confirmations can take a few seconds. Refresh this page in a moment."
          )
            : t("The 30-minute hold ran out before payment arrived.")}
        </p>
        <dl className="dl">
          <dt>{t("Piece")}</dt><dd><Link href={`/p/${o.piece_id}`}>{o.piece_id}</Link></dd>
          <dt>{t("Price")}</dt><dd className="mono">{money(o.price_cents, currency)}</dd>
        </dl>
        <Link href="/me" className="btn ghost" style={{ justifySelf: 'start' }}>{t("Go to your collection")}</Link>
      </div>
    </section>
  );
}
