import { t } from '@/lib/i18n';
import { notFound, redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { orderFor } from '@/lib/trade';
import { demoPayments } from '@/lib/pay';
import { setting } from '@/lib/db';
import { money } from '@/lib/format';
import { demoPayAction } from '@/app/actions';
import Notices from '@/components/Notices';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Checkout' };

// Test checkout used only when no payment provider is configured.
export default async function DemoCheckout({ params, searchParams }: { params: { id: string }; searchParams: { err?: string } }) {
  const user = await requireUser(`/checkout/${params.id}`);
  if (!demoPayments()) redirect('/me');
  const o = await orderFor(params.id);
  if (!o || o.buyer_id !== user.id) notFound();
  if (o.status === 'paid') redirect(`/orders/${o.id}`);
  const currency = await setting<string>('currency', 'usd');
  return (
    <section className="section">
      <div className="wrap stack" style={{ maxWidth: 520, gap: 20 }}>
        <span className="badge warn" style={{ justifySelf: 'start' }}>{t("Test checkout — no money moves")}</span>
        <h1 className="h2">{o.title}</h1>
        <Notices err={searchParams.err} />
        <div className="price-box">
          <div className="row between"><span className="muted">{t("Price")}</span><span className="mono">{money(o.price_cents, currency)}</span></div>
          {o.status === 'cancelled' && <div className="notice err">{t("This checkout expired. Go back to the piece to try again.")}</div>}
          {o.status === 'pending' && (
            <form action={demoPayAction}><input type="hidden" name="order" value={o.id} /><button className="btn" style={{ width: '100%' }}>{t("Pay (test)")}</button></form>
          )}
        </div>
        <p className="small faint">{t(
          "With a Stripe key set, buyers go to Stripe Checkout here instead and pay by card or Apple Pay."
        )}</p>
      </div>
    </section>
  );
}
