// ショールームの配置（売り場のオン・オフ・順番・名前、置く3Dオブジェクト）。管理画面からいつでも変えられる
export const SHOWROOM_SQL = `
create table if not exists public.showroom (
  id integer primary key default 1 check (id = 1),
  config jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.showroom enable row level security;
drop policy if exists "showroom: public reads" on public.showroom;
create policy "showroom: public reads" on public.showroom for select using (true);
drop policy if exists "showroom: admin writes" on public.showroom;
create policy "showroom: admin writes" on public.showroom for all using (public.is_admin()) with check (public.is_admin());
grant select on public.showroom to anon, authenticated;
grant insert, update, delete on public.showroom to authenticated;
insert into public.showroom (id) values (1) on conflict (id) do nothing;
create or replace function public.gc_schema_version() returns integer language sql immutable as $$ select 11 $$;
grant execute on function public.gc_schema_version() to anon, authenticated, service_role;
notify pgrst, 'reload schema';
`;
