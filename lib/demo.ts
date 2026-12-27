import 'server-only';
import { tx } from './db';
import { appendEvent } from './ledger';
import { hashPassword, newHandle, type User } from './auth';

// Demo data: fictional dealers, collectors and pieces with a made-up trading history,
// so the market, the index and the ledger can be tried before real pieces exist.
// Every demo piece is flagged is_demo and shows a DEMO badge.

const enc = (s: string) => new TextEncoder().encode(s);

function svg(kind: 'tee' | 'jacket' | 'frame' | 'cap', tone: string, mark: string) {
  const body =
    kind === 'tee'
      ? `<path d="M120 90l60-30h40c8 18 26 28 40 28s32-10 40-28h40l60 30 40 70-62 30-18-26v236H160V164l-18 26-62-30z" fill="${tone}"${tone === '#e8e4da' ? ' stroke="#cfc9bc" stroke-width="3"' : ''}/>`
      : kind === 'jacket'
      ? `<path d="M130 80l70-26 40 30h80l40-30 70 26 30 120-50 14v222H150V214l-50-14z" fill="${tone}"/><path d="M280 84v352" stroke="#0a0a0b" stroke-width="4"/><circle cx="294" cy="170" r="5" fill="#0a0a0b"/><circle cx="294" cy="230" r="5" fill="#0a0a0b"/><circle cx="294" cy="290" r="5" fill="#0a0a0b"/>`
      : kind === 'cap'
      ? `<path d="M150 300c0-90 60-150 130-150s130 60 130 150z" fill="${tone}"/><path d="M130 300h300c10 0 40 10 60 34H130z" fill="${tone}" opacity=".85"/>`
      : `<rect x="140" y="90" width="280" height="340" fill="#d8d6d0"/><rect x="164" y="114" width="232" height="292" fill="${tone}"/><circle cx="280" cy="230" r="62" fill="#0a0a0b" opacity=".55"/>`;
  return enc(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 700">${body}` +
      `<text x="280" y="560" fill="#a39e94" font-family="monospace" font-size="22" text-anchor="middle">${mark}</text>` +
      `<text x="280" y="600" fill="#1d7f55" font-family="monospace" font-size="16" letter-spacing="6" text-anchor="middle">DEMO</text></svg>`,
  );
}

const DEALERS = [
  { shop: 'Demo Dealer · Silver Lake', city: 'Los Angeles', bio: 'Fictional dealer for the demo. Band and tour shirts, 1970s–1990s.' },
  { shop: 'Demo Dealer · Pasadena', city: 'Pasadena', bio: 'Fictional dealer for the demo. Workwear and military, pre-1970.' },
  { shop: 'Demo Dealer · Downtown', city: 'Los Angeles', bio: 'Fictional dealer for the demo. Prints and one-off art pieces.' },
];

const PIECES: { d: number; cat: 'vintage' | 'art' | 'collab'; title: string; maker: string; era: string; y: number; img: Parameters<typeof svg>; start: number; moves: number[]; listNow?: number }[] = [
  { d: 0, cat: 'vintage', title: 'Single-stitch tour tee, 1988', maker: 'Unbranded tour merch', era: 'Late 1980s', y: 1988, img: ['tee', '#2b2b30', 'TOUR 88'], start: 120000, moves: [1.22, 1.15, 1.12], listNow: 1.18 },
  { d: 0, cat: 'vintage', title: 'Hand-painted club tee, 1991', maker: 'Unknown artist', era: 'Early 1990s', y: 1991, img: ['tee', '#e8e4da', 'CLUB 91'], start: 85000, moves: [1.18, 1.1] },
  { d: 1, cat: 'vintage', title: 'M-51 field parka, 1952', maker: 'US Army contract', era: '1950s', y: 1952, img: ['jacket', '#4a4f3a', 'M-51'], start: 210000, moves: [1.12, 1.09, 1.07], listNow: 1.12 },
  { d: 1, cat: 'vintage', title: 'Blanket-lined chore coat, 1940s', maker: 'Workwear, unknown mill', era: '1940s', y: 1946, img: ['jacket', '#23324a', 'CHORE 46'], start: 160000, moves: [1.2, 0.95, 1.14] },
  { d: 0, cat: 'vintage', title: 'Racing team cap, 1979', maker: 'Team issue', era: 'Late 1970s', y: 1979, img: ['cap', '#8a2b22', 'TEAM 79'], start: 40000, moves: [1.3, 1.1] , listNow: 1.15 },
  { d: 2, cat: 'art', title: 'Screen print 3/10, 1996', maker: 'Demo artist', era: '1990s', y: 1996, img: ['frame', '#33507a', 'PRINT 3/10'], start: 300000, moves: [1.25, 1.1] },
  { d: 2, cat: 'art', title: 'Painted panel, untitled', maker: 'Demo artist', era: '2000s', y: 2004, img: ['frame', '#7a3340', 'PANEL'], start: 450000, moves: [1.08], listNow: 1.2 },
  { d: 2, cat: 'collab', title: 'Archive reprint set, no. 1', maker: 'Demo brand × demo artist', era: '2027', y: 2027, img: ['tee', '#101012', 'SET 001'], start: 60000, moves: [] , listNow: 1 },
];

export async function seedDemo(admin: User): Promise<number> {
  return tx(async (db) => {
    const done = await db.q("select 1 from pieces where is_demo limit 1");
    if (done.length) return 0;
    const pw = hashPassword(cryptoRandom());
    const dealers: { id: string; handle: string }[] = [];
    for (const [i, d] of DEALERS.entries()) {
      const handle = `demo-dealer-${i + 1}`;
      const r = await db.q<{ id: string }>(
        `insert into users(email, name, handle, role, pw_hash, shop, city, bio) values ($1,$2,$3,'dealer',$4,$5,$6,$7)
         on conflict (email) do update set shop = excluded.shop returning id`,
        [`demo-dealer-${i + 1}@example.invalid`, d.shop, handle, pw, d.shop, d.city, d.bio],
      );
      dealers.push({ id: r[0].id, handle });
    }
    const collectors: { id: string; handle: string }[] = [];
    for (let i = 0; i < 6; i++) {
      const handle = newHandle();
      const r = await db.q<{ id: string }>(
        "insert into users(email, name, handle, role, pw_hash) values ($1,'',$2,'collector',$3) returning id",
        [`demo-collector-${i + 1}-${handle}@example.invalid`, handle, pw],
      );
      collectors.push({ id: r[0].id, handle });
    }

    const now = Date.now();
    let n = 0;
    for (const [pi, s] of PIECES.entries()) {
      const dealer = dealers[s.d];
      const steps = s.moves.length + 1;
      const startAt = now - (steps * 95 + 40 + pi * 9) * 864e5;
      const p = await db.q<{ id: string }>(
        `insert into pieces(category, title, maker, era, year_from, year_to, description, condition, measurements, provenance,
                            dealer_id, owner_id, status, asking_cents, is_demo, created_at, approved_at)
         values ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$10,'approved',$11,true,$12,$12) returning id`,
        [s.cat, s.title, s.maker, s.era, s.y, 'Demo piece with a made-up history, for trying the market.', 'Very good, honest wear',
         s.cat === 'art' ? '60 × 80 cm' : 'Pit to pit 54 cm, length 72 cm', `Found by ${DEALERS[s.d].shop} (fictional).`,
         dealer.id, s.start, new Date(startAt - 5 * 864e5)],
      );
      const id = p[0].id;
      await db.q('insert into images(piece_id, pos, mime, data) values ($1,0,$2,$3)', [id, 'image/svg+xml', svg(...s.img)]);
      await appendEvent(db, id, 'submitted', { dealer: dealer.handle, shop: DEALERS[s.d].shop, title: s.title, category: s.cat, photos: 1 }, dealer.id, new Date(startAt - 6 * 864e5));
      await appendEvent(db, id, 'approved', { by: 'GALLERY CRYPTO' }, admin.id, new Date(startAt - 5 * 864e5));

      let owner = dealer;
      let price = s.start;
      const prices = s.moves.length || s.listNow !== 1 ? [s.start, ...s.moves.map((m) => (price = Math.round((price * m) / 1000) * 1000))] : [];
      for (const [k, px] of prices.entries()) {
        const at = new Date(startAt + k * 95 * 864e5);
        const listAt = new Date(at.getTime() - 3 * 864e5);
        const kind = k === 0 ? 'primary' : 'resale';
        const buyer = collectors[(pi + k * 2) % collectors.length].id === owner.id ? collectors[(pi + k * 2 + 1) % collectors.length] : collectors[(pi + k * 2) % collectors.length];
        const l = await db.q<{ id: string }>(
          "insert into listings(piece_id, seller_id, kind, price_cents, status, created_at, closed_at) values ($1,$2,$3,$4,'sold',$5,$6) returning id",
          [id, owner.id, kind, px, listAt, at],
        );
        await appendEvent(db, id, 'listed', { kind, price_cents: px, by: owner.handle }, owner.id, listAt);
        const fee = Math.round(px * (kind === 'primary' ? 0.2 : 0.08));
        const roy = kind === 'primary' ? 0 : Math.round(px * 0.02);
        await db.q(
          `insert into orders(listing_id, piece_id, buyer_id, seller_id, kind, price_cents, fee_cents, royalty_cents, seller_net_cents, status, payment_ref, created_at, paid_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'paid','demo',$10,$10)`,
          [l[0].id, id, buyer.id, owner.id, kind, px, fee, roy, px - fee - roy, at],
        );
        await appendEvent(db, id, 'sold', { kind, price_cents: px, from: owner.handle, to: buyer.handle }, buyer.id, at);
        owner = buyer;
      }
      await db.q('update pieces set owner_id = $2 where id = $1', [id, owner.id]);
      if (s.listNow) {
        const ask = prices.length ? Math.round((price * s.listNow) / 1000) * 1000 : s.start;
        const kind = prices.length ? 'resale' : 'primary';
        const at = new Date(now - 4 * 864e5);
        await db.q("insert into listings(piece_id, seller_id, kind, price_cents, created_at) values ($1,$2,$3,$4,$5)", [id, owner.id, kind, ask, at]);
        await appendEvent(db, id, 'listed', { kind, price_cents: ask, by: owner.handle }, owner.id, at);
      }
      n++;
    }
    return n;
  });
}

function cryptoRandom() {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Remove every demo piece with its trades, offers, photos and record, and the fictional accounts.
 * Real pieces are untouched: the record of a non-demo piece cannot be deleted even here.
 */
export async function purgeDemo() {
  return tx(async (db) => {
    await db.q("select set_config('gc.purge_demo', 'on', true)");
    const n = (await db.q<{ n: number }>('select count(*)::int as n from pieces where is_demo'))[0].n;
    if (!n) return { pieces: 0, users: 0 };
    const P = 'select id from pieces where is_demo';
    await db.q(`delete from offers where piece_id in (${P})`);
    await db.q(`delete from captures where piece_id in (${P})`);
    await db.q(`delete from models where piece_id in (${P})`);
    await db.q(`delete from tags where piece_id in (${P})`);
    await db.q(`delete from payouts where order_id in (select id from orders where piece_id in (${P}))`);
    await db.q(`delete from orders where piece_id in (${P})`);
    await db.q(`delete from listings where piece_id in (${P})`);
    await db.q(`delete from events where piece_id in (${P})`);
    await db.q(`delete from images where piece_id in (${P})`);
    await db.q('delete from pieces where is_demo');
    const demoUsers = "select id from users where email like '%@example.invalid' and role <> 'admin'";
    await db.q(`delete from kit_keys where user_id in (${demoUsers})`);
    const u = await db.q<{ id: string }>(`delete from users where id in (${demoUsers}) returning id`);
    return { pieces: n, users: u.length };
  });
}
