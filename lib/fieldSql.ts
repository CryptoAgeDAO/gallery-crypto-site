// 買付の現場での仮登録（iPhone から。電波がなくても端末に保存し、つながったら送る）
// 管理者だけが読み書きできる。写真は非公開の保管場所 'field' に置く。何度実行しても大丈夫
export const FIELD_SQL = `
create table if not exists public.field_drafts (
  id uuid primary key,
  no text not null,
  photos text[] not null default '{}',
  dealer text not null default '' check (length(dealer) <= 120),
  place text not null default '' check (length(place) <= 120),
  lat double precision,
  lng double precision,
  note text not null default '' check (length(note) <= 2000),
  captured_at timestamptz not null default now(),
  status text not null default 'draft' check (status in ('draft', 'linked', 'void')),
  item_id uuid references public.items(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.field_drafts enable row level security;
drop policy if exists "field drafts: admin all" on public.field_drafts;
create policy "field drafts: admin all" on public.field_drafts for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.field_drafts to authenticated;

insert into storage.buckets (id, name, public) values ('field', 'field', false) on conflict (id) do nothing;
drop policy if exists "field photos: admin reads" on storage.objects;
create policy "field photos: admin reads" on storage.objects for select using (bucket_id = 'field' and public.is_admin());
drop policy if exists "field photos: admin writes" on storage.objects;
create policy "field photos: admin writes" on storage.objects for insert with check (bucket_id = 'field' and public.is_admin());
drop policy if exists "field photos: admin deletes" on storage.objects;
create policy "field photos: admin deletes" on storage.objects for delete using (bucket_id = 'field' and public.is_admin());

-- 精密撮影（基準カードで補正した実寸の画像）。[{path, px_per_mm, rms_mm, origin_mm, photo}]
alter table public.field_drafts add column if not exists precise jsonb not null default '[]';
-- 現場で測った寸法（cm）。{length_cm: 着丈, width_cm: 身幅}
alter table public.field_drafts add column if not exists measures jsonb not null default '{}';
create or replace function public.gc_schema_version() returns integer language sql immutable as $$ select 10 $$;
grant execute on function public.gc_schema_version() to anon, authenticated, service_role;
`;
