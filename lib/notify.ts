import 'server-only';
import { one, setting } from './db';
import { adminEmails, sendMail } from './mail';
import { siteUrl } from './pay';
import { money } from './format';
import { pushAdmins, pushUser } from './push';

// All notifications are best-effort: a mail problem never undoes a sale or a review.
async function safe(fn: () => Promise<void>) {
  try { await fn(); } catch (e) { console.error('notify failed', e); }
}

export const notifySubmitted = (pieceId: string) => safe(async () => {
  const p = await one<any>('select p.id, p.title, u.shop from pieces p join users u on u.id = p.dealer_id where p.id = $1', [pieceId]);
  if (!p) return;
  await pushAdmins({ en: ['New piece to review', `${p.shop}: ${p.title}`], ja: ['審査待ちの作品', `${p.shop}：${p.title}`], url: `/admin/review/${p.id}` });
  await sendMail(await adminEmails(), `New piece to review: ${p.title}`, [
    `${p.shop} sent ${p.title} (${p.id}) for review.`, '', `Review it: ${siteUrl()}/admin/review/${p.id}`,
  ]);
});

export const notifyReviewed = (pieceId: string) => safe(async () => {
  const p = await one<any>('select p.id, p.title, p.status, p.review_note, p.dealer_id, u.email from pieces p join users u on u.id = p.dealer_id where p.id = $1', [pieceId]);
  if (!p) return;
  const ok = p.status === 'approved';
  await pushUser(p.dealer_id, ok
    ? { en: ['Accepted and on sale', p.title], ja: ['承認され、販売を開始しました', p.title], url: `/p/${p.id}` }
    : { en: ['Not accepted', p.title], ja: ['承認されませんでした', p.title], url: '/dealer' });
  await sendMail(p.email, ok ? `Accepted and on sale: ${p.title}` : `Not accepted: ${p.title}`, [
    ok ? `${p.title} (${p.id}) was accepted and is now on sale.` : `${p.title} (${p.id}) was not accepted.`,
    ...(p.review_note ? ['', `Note: ${p.review_note}`] : []),
    '', `${siteUrl()}/${ok ? `p/${p.id}` : 'dealer'}`,
  ]);
});

export const notifyInvite = (email: string, code: string) => safe(async () => {
  await sendMail(email, 'Your invitation to GALLERY CRYPTO', [
    'You are invited to register rare pieces with GALLERY CRYPTO.',
    'Your shop name stays in the permanent record of every piece you register, and you earn a share each time it is resold.',
    '', `Create your dealer account: ${siteUrl()}/invite/${code}`,
  ]);
});

export const notifySold = (orderId: string) => safe(async () => {
  const o = await one<any>(
    `select o.*, p.title, p.dealer_id, b.email as buyer_email, s.email as seller_email, d.email as dealer_email
       from orders o join pieces p on p.id = o.piece_id join users b on b.id = o.buyer_id
       join users s on s.id = o.seller_id join users d on d.id = p.dealer_id where o.id = $1`,
    [orderId],
  );
  if (!o) return;
  const cur = await setting<string>('currency', 'usd');
  const url = `${siteUrl()}/p/${o.piece_id}`;
  const price = money(o.price_cents, cur);
  await pushUser(o.buyer_id, { en: ['It’s yours', `${o.title} · ${price}`], ja: ['購入が完了しました', `${o.title}・${price}`], url: `/p/${o.piece_id}` });
  await pushUser(o.seller_id, { en: ['Sold', `${o.title} · ${price}`], ja: ['売れました', `${o.title}・${price}`], url: `/p/${o.piece_id}` });
  await sendMail(o.buyer_email, `It’s yours: ${o.title}`, [
    `You bought ${o.title} (${o.piece_id}) for ${money(o.price_cents, cur)}.`,
    'The public record now names you as the owner.', '', url,
  ]);
  await sendMail(o.seller_email, `Sold: ${o.title}`, [
    `${o.title} (${o.piece_id}) sold for ${money(o.price_cents, cur)}.`,
    `You will receive ${money(o.seller_net_cents, cur)} after fees.`, '', url,
  ]);
  if (o.royalty_cents > 0 && o.dealer_id !== o.seller_id) {
    await pushUser(o.dealer_id, { en: ['Resale share', `${o.title} · ${money(o.royalty_cents, cur)}`], ja: ['転売の分配金', `${o.title}・${money(o.royalty_cents, cur)}`], url: `/p/${o.piece_id}` });
    await sendMail(o.dealer_email, `Resale share: ${o.title}`, [
      `${o.title} (${o.piece_id}), which you found, was resold for ${money(o.price_cents, cur)}.`,
      `Your share is ${money(o.royalty_cents, cur)}.`, '', url,
    ]);
  }
});

export const notifyOffer = (offerId: string) => safe(async () => {
  const f = await one<any>(
    `select f.*, p.title, p.owner_id, o.email as owner_email, b.handle as buyer from offers f join pieces p on p.id = f.piece_id
       join users o on o.id = p.owner_id join users b on b.id = f.buyer_id where f.id = $1`, [offerId]);
  if (!f) return;
  const cur = await setting<string>('currency', 'usd');
  await pushUser(f.owner_id, { en: ['New offer', `${money(f.amount_cents, cur)} for ${f.title}`], ja: ['オファーが届きました', `${f.title}に${money(f.amount_cents, cur)}`], url: '/sell' });
  await sendMail(f.owner_email, `New offer: ${money(f.amount_cents, cur)} for ${f.title}`, [
    `${f.buyer} offered ${money(f.amount_cents, cur)} for ${f.title} (${f.piece_id}).`,
    ...(f.note ? ['', `“${f.note}”`] : []),
    '', `Accept or decline: ${siteUrl()}/sell`,
  ]);
});

export const notifyOfferDecision = (offerId: string) => safe(async () => {
  const f = await one<any>(
    `select f.*, p.title, b.email as buyer_email from offers f join pieces p on p.id = f.piece_id
       join users b on b.id = f.buyer_id where f.id = $1`, [offerId]);
  if (!f) return;
  const cur = await setting<string>('currency', 'usd');
  const ok = f.status === 'accepted';
  await pushUser(f.buyer_id, ok
    ? { en: ['Offer accepted', `${f.title}: pay within 24 hours`], ja: ['オファーが承諾されました', `${f.title}：24時間以内にお支払いください`], url: '/sell' }
    : { en: ['Offer declined', f.title], ja: ['オファーは見送られました', f.title], url: `/p/${f.piece_id}` });
  await sendMail(f.buyer_email, ok ? `Offer accepted: ${f.title}` : `Offer declined: ${f.title}`, ok ? [
    `Your offer of ${money(f.amount_cents, cur)} for ${f.title} (${f.piece_id}) was accepted.`,
    'The piece is held for you for 24 hours. Pay to complete the purchase:', '', `${siteUrl()}/sell`,
  ] : [
    `The owner declined your offer of ${money(f.amount_cents, cur)} for ${f.title} (${f.piece_id}).`,
    'You can make a new offer at any time.', '', `${siteUrl()}/p/${f.piece_id}`,
  ]);
});
