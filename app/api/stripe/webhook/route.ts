import { stripe } from '@/lib/pay';
import { completeOrder } from '@/lib/trade';

export const dynamic = 'force-dynamic';

// Stripe tells us a Checkout session was paid → ownership moves in the record.
export async function POST(req: Request) {
  const s = stripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!s || !secret) return new Response('payments not configured', { status: 400 });
  const body = await req.text();
  let event;
  try {
    event = s.webhooks.constructEvent(body, req.headers.get('stripe-signature') ?? '', secret);
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object as { id: string; payment_status: string; metadata?: { order_id?: string } };
    if (session.payment_status === 'paid' && session.metadata?.order_id) {
      try {
        await completeOrder(session.metadata.order_id, session.id);
      } catch (e) {
        console.error('completeOrder failed', session.id, e);
        return new Response('order could not be completed', { status: 500 });
      }
    }
  }
  return new Response('ok');
}
