import 'server-only';
import Stripe from 'stripe';
import { setting } from './db';

// Card and Apple Pay through Stripe Checkout. Without STRIPE_SECRET_KEY the
// site runs in demo mode: a test checkout page completes the order instantly.

export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  return key ? new Stripe(key) : null;
}
export const demoPayments = () => !process.env.STRIPE_SECRET_KEY;

export function siteUrl(): string {
  const e = process.env;
  const vercel = (e.VERCEL_ENV === 'production' && e.VERCEL_PROJECT_PRODUCTION_URL) || e.VERCEL_BRANCH_URL || e.VERCEL_URL;
  return (e.SITE_URL || e.NEXT_PUBLIC_SITE_URL || (vercel ? `https://${vercel}` : 'http://localhost:3000')).replace(/\/$/, '');
}

export async function checkoutUrl(o: { orderId: string; pieceId: string; title: string; price: number; email: string }) {
  const s = stripe();
  if (!s) return `/checkout/${o.orderId}`;
  const currency = await setting<string>('currency', 'usd');
  const session = await s.checkout.sessions.create({
    mode: 'payment',
    customer_email: o.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency,
          unit_amount: o.price,
          product_data: { name: `${o.title} (${o.pieceId})` },
        },
      },
    ],
    metadata: { order_id: o.orderId, piece_id: o.pieceId },
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    success_url: `${siteUrl()}/orders/${o.orderId}?paid=1`,
    cancel_url: `${siteUrl()}/p/${o.pieceId}`,
  });
  return session.url!;
}
