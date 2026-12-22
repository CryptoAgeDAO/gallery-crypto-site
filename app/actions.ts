'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q, one } from '@/lib/db';
import {
  checkPassword, currentUser, endSession, hashPassword, newCode, newHandle, readToken, requireRole, requireUser, startSession,
} from '@/lib/auth';
import {
  cancelListing, completeOrder, createOrder, editPiece, linkTag, listForResale, markPaid, reviewPiece, submitPiece,
} from '@/lib/trade';
import { checkoutUrl, demoPayments } from '@/lib/pay';
import { parseMoney } from '@/lib/format';
import { seedDemo } from '@/lib/demo';
import { notifyInvite } from '@/lib/notify';

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
function back(path: string, msg: string, key = 'err'): never {
  const sep = path.includes('?') ? '&' : '?';
  redirect(`${path}${sep}${key}=${encodeURIComponent(msg)}`);
}
function safeNext(n: string) {
  return n.startsWith('/') && !n.startsWith('//') ? n : '/me';
}

// ---- accounts ----------------------------------------------------------

export async function login(f: FormData) {
  const email = str(f, 'email').toLowerCase();
  const next = safeNext(str(f, 'next') || '/me');
  const u = await one<{ id: string; pw_hash: string }>('select id, pw_hash from users where email = $1', [email]);
  if (!u || !checkPassword(str(f, 'password'), u.pw_hash)) back(`/login?next=${encodeURIComponent(next)}`, 'Email or password is wrong.');
  startSession(u.id);
  redirect(next);
}

export async function signup(f: FormData) {
  const email = str(f, 'email').toLowerCase();
  const pw = str(f, 'password');
  const name = str(f, 'name');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back('/signup', 'Enter a valid email.');
  if (pw.length < 10) back('/signup', 'Use a password of at least 10 characters.');
  if (await one('select 1 from users where email = $1', [email])) back('/signup', 'An account with this email already exists.');
  // The first account created with ADMIN_EMAIL becomes the administrator.
  const admin = process.env.ADMIN_EMAIL && email === process.env.ADMIN_EMAIL.toLowerCase()
    && !(await one("select 1 from users where role = 'admin'"));
  const u = await one<{ id: string }>(
    'insert into users(email, name, handle, role, pw_hash) values ($1,$2,$3,$4,$5) returning id',
    [email, name, admin ? 'gallery-crypto' : newHandle(), admin ? 'admin' : 'collector', hashPassword(pw)],
  );
  startSession(u!.id);
  redirect(safeNext(str(f, 'next') || '/me'));
}

export async function acceptInvite(f: FormData) {
  const code = str(f, 'code');
  const inv = await one<any>('select * from invites where code = $1 and used_at is null', [code]);
  if (!inv) back(`/invite/${code}`, 'This invitation is not valid or was already used.');
  const pw = str(f, 'password');
  if (pw.length < 10) back(`/invite/${code}`, 'Use a password of at least 10 characters.');
  const shop = str(f, 'shop');
  if (!shop) back(`/invite/${code}`, 'Enter your shop or dealer name.');
  if (await one('select 1 from users where email = $1', [inv.email])) back(`/invite/${code}`, 'An account with this email already exists. Sign in instead.');
  const handle = shop.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || newHandle();
  const taken = await one('select 1 from users where handle = $1', [handle]);
  const u = await one<{ id: string }>(
    `insert into users(email, name, handle, role, pw_hash, shop, city, bio, instagram)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [inv.email, str(f, 'name'), taken ? `${handle}-${newHandle().slice(2)}` : handle, inv.role, hashPassword(pw), shop,
     str(f, 'city'), str(f, 'bio'), str(f, 'instagram').replace(/^@/, '')],
  );
  await q('update invites set used_at = now() where code = $1', [code]);
  startSession(u!.id);
  redirect('/dealer');
}

export async function logout() {
  endSession();
  redirect('/');
}

// ---- dealer ------------------------------------------------------------

async function readImages(f: FormData, back_to: string) {
  const files = f.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0);
  const okTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (files.some((x) => !okTypes.includes(x.type))) back(back_to, 'Photos must be JPEG, PNG or WebP.');
  if (files.length > 12) back(back_to, 'Up to 12 photos.');
  return Promise.all(files.map(async (x) => ({ mime: x.type, data: new Uint8Array(await x.arrayBuffer()) })));
}
function readFields(f: FormData) {
  const yf = parseInt(str(f, 'year_from'));
  const yt = parseInt(str(f, 'year_to'));
  return {
    category: ['vintage', 'art', 'collab'].includes(str(f, 'category')) ? str(f, 'category') : 'vintage',
    title: str(f, 'title'),
    maker: str(f, 'maker'),
    era: str(f, 'era'),
    year_from: isFinite(yf) ? yf : null,
    year_to: isFinite(yt) ? yt : null,
    description: str(f, 'description'),
    condition: str(f, 'condition'),
    measurements: str(f, 'measurements'),
    provenance: str(f, 'provenance'),
  };
}

export async function submitPieceAction(f: FormData) {
  const dealer = await requireRole(['dealer', 'admin'], '/dealer/new');
  const images = await readImages(f, '/dealer/new');
  const draft = str(f, 'intent') === 'draft';
  let id: string;
  try {
    id = await submitPiece(dealer, { ...readFields(f), asking_cents: parseMoney(f.get('asking')), images }, draft);
  } catch (e) {
    back('/dealer/new', (e as Error).message);
  }
  revalidatePath('/dealer');
  redirect(`/dealer?ok=${encodeURIComponent(draft ? `${id} saved as a draft.` : `${id} was sent for review.`)}`);
}

export async function editPieceAction(f: FormData) {
  const id = str(f, 'id');
  const user = await requireRole(['dealer', 'admin'], `/edit/${id}`);
  const newImages = await readImages(f, `/edit/${id}`);
  const intent = str(f, 'intent');
  let res: { submitted: boolean; status: string };
  try {
    res = await editPiece(id, user, {
      fields: readFields(f),
      asking_cents: f.has('asking') ? parseMoney(f.get('asking')) : undefined,
      removeImages: f.getAll('remove').map(String),
      coverImage: str(f, 'cover') || undefined,
      newImages,
      submit: intent === 'submit',
    });
  } catch (e) {
    back(`/edit/${id}`, (e as Error).message);
  }
  revalidatePath('/');
  if (user.role === 'dealer') redirect(`/dealer?ok=${encodeURIComponent(res.submitted ? `${id} was sent for review.` : `${id} saved.`)}`);
  redirect(res.status === 'approved' ? `/p/${id}?ok=Changes%20saved%20and%20recorded.` : `/admin/review/${id}`);
}

// ---- admin -------------------------------------------------------------

export async function reviewAction(f: FormData) {
  const admin = await requireRole(['admin'], '/admin');
  const id = str(f, 'id');
  try {
    await reviewPiece(id, admin, str(f, 'decision') === 'approve', str(f, 'note'));
  } catch (e) {
    back(`/admin/review/${id}`, (e as Error).message);
  }
  revalidatePath('/');
  redirect(`/admin?ok=${encodeURIComponent(`${id} ${str(f, 'decision') === 'approve' ? 'approved and listed' : 'rejected'}.`)}`);
}

export async function inviteAction(f: FormData) {
  const admin = await requireRole(['admin'], '/admin');
  const email = str(f, 'email').toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back('/admin', 'Enter the dealer’s email.');
  const code = newCode();
  await q('insert into invites(code, email, role, created_by) values ($1,$2,$3,$4)', [code, email, 'dealer', admin.id]);
  await notifyInvite(email, code);
  redirect(`/admin?invite=${code}`);
}

export async function payoutAction(f: FormData) {
  await requireRole(['admin'], '/admin');
  await markPaid(str(f, 'id'));
  redirect('/admin?ok=Marked%20as%20paid.');
}

export async function settingsAction(f: FormData) {
  await requireRole(['admin'], '/admin');
  for (const k of ['primary_commission_pct', 'resale_fee_pct', 'dealer_royalty_pct']) {
    const v = Number(str(f, k));
    if (!(v >= 0 && v <= 50)) back('/admin', 'Fees must be between 0 and 50 percent.');
    await q('insert into settings(key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value', [k, JSON.stringify(v)]);
  }
  redirect('/admin?ok=Fees%20saved.');
}

export async function tagAction(f: FormData) {
  const admin = await requireRole(['admin'], '/admin');
  const id = str(f, 'id');
  try {
    await linkTag(id, admin, str(f, 'uid'));
  } catch (e) {
    back(`/p/${id}`, (e as Error).message);
  }
  redirect(`/p/${id}?ok=Tag%20linked.`);
}

export async function linkTapAction(f: FormData) {
  const admin = await requireRole(['admin'], '/admin');
  const uid = str(f, 'uid');
  const tok = readToken<{ uid: string }>(str(f, 's'), 15 * 60 * 1000);
  if (!tok || tok.uid !== uid) back(`/tag/${uid}`, 'Tap the tag again, then link it within 15 minutes.');
  const piece = str(f, 'piece');
  try {
    await linkTag(piece, admin, uid);
  } catch (e) {
    back(`/tag/${uid}?s=${str(f, 's')}`, (e as Error).message);
  }
  redirect(`/p/${piece}?ok=${encodeURIComponent(`Tag ${uid} linked.`)}`);
}

export async function seedAction() {
  const admin = await requireRole(['admin'], '/admin');
  const n = await seedDemo(admin);
  revalidatePath('/');
  redirect(`/admin?ok=${encodeURIComponent(`Loaded ${n} demo pieces.`)}`);
}

// ---- trading -----------------------------------------------------------

export async function buyAction(f: FormData) {
  const listingId = str(f, 'listing');
  const pieceId = str(f, 'piece');
  const user = await requireUser(`/p/${pieceId}`);
  let url: string;
  try {
    const o = await createOrder(listingId, user);
    const p = await one<{ title: string }>('select title from pieces where id = $1', [o.pieceId]);
    url = await checkoutUrl({ orderId: o.orderId, pieceId: o.pieceId, title: p!.title, price: o.price, email: user.email });
  } catch (e) {
    back(`/p/${pieceId}`, (e as Error).message);
  }
  redirect(url);
}

export async function demoPayAction(f: FormData) {
  if (!demoPayments()) throw new Error('Demo payments are off.');
  const user = await requireUser('/me');
  const id = str(f, 'order');
  const o = await one<any>('select * from orders where id = $1', [id]);
  if (!o || o.buyer_id !== user.id) back('/me', 'Order not found.');
  try {
    await completeOrder(id, 'demo');
  } catch (e) {
    back(`/checkout/${id}`, (e as Error).message);
  }
  revalidatePath('/');
  redirect(`/orders/${id}?paid=1`);
}

export async function listAction(f: FormData) {
  const pieceId = str(f, 'piece');
  const user = await requireUser(`/p/${pieceId}`);
  try {
    await listForResale(pieceId, user, parseMoney(f.get('price')));
  } catch (e) {
    back(`/p/${pieceId}`, (e as Error).message);
  }
  revalidatePath('/');
  redirect(`/p/${pieceId}?ok=Listed.`);
}

export async function unlistAction(f: FormData) {
  const pieceId = str(f, 'piece');
  const user = await requireUser(`/p/${pieceId}`);
  try {
    await cancelListing(pieceId, user);
  } catch (e) {
    back(`/p/${pieceId}`, (e as Error).message);
  }
  revalidatePath('/');
  redirect(`/p/${pieceId}?ok=Listing%20withdrawn.`);
}

export async function whoami() {
  return currentUser();
}
