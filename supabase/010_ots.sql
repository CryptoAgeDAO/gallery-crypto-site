-- Bitcoin の時刻の証明（OpenTimestamps）。刻印のメモを無料の公開カレンダー経由で Bitcoin に刻む。何度実行しても大丈夫
alter table public.passport_anchors add column if not exists ots text not null default '';
alter table public.passport_anchors add column if not exists btc_height integer;
alter table public.passport_anchors add column if not exists ots_checked_at timestamptz;
create or replace function public.gc_schema_version() returns integer language sql immutable as $$ select 7 $$;
grant execute on function public.gc_schema_version() to anon, authenticated, service_role;
