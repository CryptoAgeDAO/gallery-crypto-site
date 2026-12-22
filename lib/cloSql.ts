// CLO 3D の元データ（.zprj / .zpac / パターンの .dxf）を作品ごとに保管する。管理者だけが読める（非公開）
export const CLO_SQL = `
create table if not exists public.item_clo (
  item_id uuid primary key references public.items(id) on delete cascade,
  path text not null,
  name text not null default '',
  bytes integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.item_clo enable row level security;
drop policy if exists "item clo: admin only" on public.item_clo;
create policy "item clo: admin only" on public.item_clo for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.item_clo to authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('clo', 'clo', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists "clo: admin reads" on storage.objects;
create policy "clo: admin reads" on storage.objects for select using (bucket_id = 'clo' and public.is_admin());
drop policy if exists "clo: admin uploads" on storage.objects;
create policy "clo: admin uploads" on storage.objects for insert with check (bucket_id = 'clo' and public.is_admin());
drop policy if exists "clo: admin updates" on storage.objects;
create policy "clo: admin updates" on storage.objects for update using (bucket_id = 'clo' and public.is_admin());
drop policy if exists "clo: admin deletes" on storage.objects;
create policy "clo: admin deletes" on storage.objects for delete using (bucket_id = 'clo' and public.is_admin());

create or replace function public.gc_schema_version() returns integer language sql immutable as $$ select 12 $$;
grant execute on function public.gc_schema_version() to anon, authenticated, service_role;
notify pgrst, 'reload schema';
`;
