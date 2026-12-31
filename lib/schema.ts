// The whole database in one place. Runs on Postgres (Supabase in production)
// and on PGlite (Postgres in WebAssembly) for local development.
// Every statement is idempotent so it can run on every cold start.

export const SCHEMA = /* sql */ `
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  handle text not null unique,
  role text not null check (role in ('admin','dealer','collector')),
  pw_hash text not null,
  shop text not null default '',
  city text not null default '',
  bio text not null default '',
  instagram text not null default '',
  created_at timestamptz not null default now()
);

create sequence if not exists piece_seq start 1;

create table if not exists pieces (
  id text primary key default ('GC-' || lpad(nextval('piece_seq')::text, 6, '0')),
  category text not null check (category in ('vintage','art','collab')),
  title text not null,
  maker text not null default '',
  era text not null default '',
  year_from int,
  year_to int,
  description text not null default '',
  condition text not null default '',
  measurements text not null default '',
  provenance text not null default '',
  tag_uid text unique,
  dealer_id uuid not null references users(id),
  owner_id uuid not null references users(id),
  status text not null default 'review' check (status in ('review','approved','rejected')),
  review_note text not null default '',
  asking_cents bigint not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);
create index if not exists pieces_status on pieces(status);
create index if not exists pieces_owner on pieces(owner_id);
create index if not exists pieces_dealer on pieces(dealer_id);

create table if not exists images (
  id uuid primary key default gen_random_uuid(),
  piece_id text not null references pieces(id) on delete cascade,
  pos int not null default 0,
  mime text not null,
  data bytea not null,
  created_at timestamptz not null default now()
);
create index if not exists images_piece on images(piece_id, pos);

create table if not exists listings (
  id uuid primary key default gen_random_uuid(),
  piece_id text not null references pieces(id),
  seller_id uuid not null references users(id),
  kind text not null check (kind in ('primary','resale')),
  price_cents bigint not null check (price_cents > 0),
  status text not null default 'active' check (status in ('active','reserved','sold','cancelled')),
  reserved_until timestamptz,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create unique index if not exists one_open_listing on listings(piece_id) where status in ('active','reserved');

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings(id),
  piece_id text not null references pieces(id),
  buyer_id uuid not null references users(id),
  seller_id uuid not null references users(id),
  kind text not null,
  price_cents bigint not null,
  fee_cents bigint not null,
  royalty_cents bigint not null default 0,
  seller_net_cents bigint not null,
  status text not null default 'pending' check (status in ('pending','paid','cancelled')),
  payment_ref text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists orders_paid on orders(status, paid_at);
create index if not exists orders_piece on orders(piece_id);

create table if not exists payouts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id),
  user_id uuid not null references users(id),
  kind text not null check (kind in ('seller','royalty')),
  amount_cents bigint not null,
  status text not null default 'due' check (status in ('due','paid')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

-- Append-only record of everything that happens to a piece.
-- Each row carries the hash of the row before it, so any later edit breaks the chain.
create table if not exists events (
  id bigserial primary key,
  piece_id text not null references pieces(id),
  seq int not null,
  type text not null,
  data jsonb not null default '{}',
  actor_id uuid references users(id),
  at text not null,
  prev_hash text not null,
  hash text not null,
  unique (piece_id, seq)
);

create or replace function events_append_only() returns trigger language plpgsql as $$
begin
  -- The one exception: removing the fictional demo pieces, inside the purge transaction only.
  -- Real pieces' records can never be changed or deleted.
  if tg_op = 'DELETE' and current_setting('gc.purge_demo', true) = 'on'
     and exists (select 1 from pieces p where p.id = old.piece_id and p.is_demo) then
    return old;
  end if;
  raise exception 'events are append-only';
end $$;
create or replace trigger events_no_update before update or delete on events
  for each row execute function events_append_only();

create table if not exists invites (
  code text primary key,
  email text not null,
  role text not null default 'dealer',
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create table if not exists settings (
  key text primary key,
  value jsonb not null
);
-- NFC tags (NTAG 424 DNA). last_counter rejects a copied tap URL being opened again.
create table if not exists tags (
  uid text primary key,
  piece_id text unique references pieces(id),
  last_counter int not null default -1,
  taps int not null default 0,
  last_tap_at timestamptz,
  linked_at timestamptz not null default now()
);

-- Every email the site sends (or would send, when no mail service is set).
create table if not exists outbox (
  id bigserial primary key,
  to_email text not null,
  subject text not null,
  body text not null,
  status text not null default 'logged',
  error text,
  created_at timestamptz not null default now()
);

alter table pieces drop constraint if exists pieces_status_check;
alter table pieces add constraint pieces_status_check check (status in ('draft','review','approved','rejected'));

-- Three account types. Only one administrator can ever exist (the GALLERY CRYPTO account),
-- and invitations can only ever create dealer accounts.
create unique index if not exists users_one_admin on users ((true)) where role = 'admin';
update invites set role = 'dealer' where role <> 'dealer';
alter table invites drop constraint if exists invites_role_check;
alter table invites add constraint invites_role_check check (role = 'dealer');

-- Offers: anyone signed in can bid on any piece, on sale or not. An open offer stays on the
-- piece when it changes hands, so the new owner sees the standing bids.
create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  piece_id text not null references pieces(id),
  buyer_id uuid not null references users(id),
  amount_cents bigint not null check (amount_cents >= 100),
  note text not null default '',
  status text not null default 'open'
    check (status in ('open','accepted','declined','withdrawn','lapsed','closed','paid')),
  order_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  decided_at timestamptz
);
create unique index if not exists offers_one_live on offers(piece_id, buyer_id) where status in ('open','accepted');
create index if not exists offers_open on offers(piece_id, amount_cents desc) where status = 'open';
alter table listings add column if not exists offer_id uuid;

-- Demo pictures were drawn for a dark page; redraw them for the white gallery (only touches demo pieces).
update images set data = convert_to(
  replace(replace(replace(replace(convert_from(data, 'UTF8'),
    '<rect width="560" height="700" fill="#141416"/>', ''),
    'fill="#5d5c62" font-family', 'fill="#a39e94" font-family'),
    'fill="#43d18f" font-family', 'fill="#1d7f55" font-family'),
    'fill="#e8e4da"/>', 'fill="#e8e4da" stroke="#cfc9bc" stroke-width="3"/>'), 'UTF8')
 where mime = 'image/svg+xml' and piece_id in (select id from pieces where is_demo);

-- 3D: keys for the Mac upload kit (only a hash is kept), and the model files per piece.
create table if not exists kit_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  key_hash text not null unique,
  label text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create table if not exists models (
  id uuid primary key default gen_random_uuid(),
  piece_id text not null references pieces(id),
  kind text not null check (kind in ('glb','usdz','poster','turntable')),
  storage text not null check (storage in ('db','supabase')),
  path text,
  data bytea,
  mime text not null,
  bytes bigint not null,
  sha256 text not null,
  method text not null default '',
  status text not null default 'pending' check (status in ('pending','ready','replaced','failed')),
  uploaded_by uuid references users(id),
  created_at timestamptz not null default now(),
  ready_at timestamptz
);
create index if not exists models_piece on models(piece_id, kind, status);

-- iPhone captures: frames shot on the capture page wait here until a Mac running the kit
-- picks the job up, builds the model, and reports back. Frames are deleted once it is done.
create table if not exists captures (
  id uuid primary key default gen_random_uuid(),
  piece_id text not null references pieces(id),
  user_id uuid not null references users(id),
  status text not null default 'uploading' check (status in ('uploading','queued','processing','done','failed')),
  frames int not null default 0,
  height_cm numeric,
  source text not null default 'camera',
  message text not null default '',
  result_url text,
  claimed_by uuid references users(id),
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists captures_status on captures(status, created_at);
create table if not exists capture_frames (
  capture_id uuid not null references captures(id) on delete cascade,
  n int not null,
  data bytea not null,
  primary key (capture_id, n)
);

-- Password resets: a one-time link (only its hash is kept), valid for one hour.
-- Changing the password signs out every other session (pw_changed_at).
create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '1 hour'),
  used_at timestamptz
);
alter table users add column if not exists pw_changed_at timestamptz;

-- Face ID / passkey sign-in: one row per device key. Only the public key is kept.
create table if not exists passkeys (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  public_key bytea not null,
  counter bigint not null default 0,
  transports text not null default '',
  label text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists passkeys_user on passkeys(user_id);

-- One-time codes to sign in on a phone from a computer that is already signed in (QR or typed code).
create table if not exists login_links (
  code_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);

-- Phone notifications (web push): one row per phone or browser that said yes.
create table if not exists push_subs (
  endpoint text primary key,
  user_id uuid not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  lang text not null default 'en',
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on push_subs(user_id);

insert into settings(key, value) values
  ('primary_commission_pct', '20'),
  ('resale_fee_pct', '8'),
  ('dealer_royalty_pct', '2'),
  ('currency', '"usd"')
on conflict (key) do nothing;
`;
