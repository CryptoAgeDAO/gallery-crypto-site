-- 3Dスキャンのクラウド置き場（iPhone で送ったスキャンを、PC の Blender やほかの端末から開く）。何度実行しても大丈夫（idempotent）
-- 管理画面の「3Dスキャン」タブの「クラウドの準備」ボタン（自動セットアップ）でも同じ内容が実行されます。

create table if not exists public.scans (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null default '',
  item_id uuid references public.items(id) on delete set null,
  files text[] not null default '{}',          -- 元のスキャン（scans バケット内のパス）
  measures jsonb not null default '{}'::jsonb, -- 実寸（cm）：length 着丈・width 横幅・depth 奥行・chest 身幅・shoulder 肩幅・sleeve 袖丈
  status text not null default 'uploaded' check (status in ('uploaded', 'finished', 'attached')),
  result_path text,                             -- 仕上げた GLB（scans バケット内）
  result_by text not null default '',           -- 'web'（この端末で整えた）か 'blender'
  note text not null default ''
);
alter table public.scans enable row level security;
drop policy if exists "scans: admin all" on public.scans;
create policy "scans: admin all" on public.scans for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.scans to authenticated;

-- 保存先（非公開・管理者だけ・1ファイル50MBまで）
insert into storage.buckets (id, name, public, file_size_limit)
values ('scans', 'scans', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists "scans: admin reads" on storage.objects;
create policy "scans: admin reads" on storage.objects for select using (bucket_id = 'scans' and public.is_admin());
drop policy if exists "scans: admin uploads" on storage.objects;
create policy "scans: admin uploads" on storage.objects for insert with check (bucket_id = 'scans' and public.is_admin());
drop policy if exists "scans: admin updates" on storage.objects;
create policy "scans: admin updates" on storage.objects for update using (bucket_id = 'scans' and public.is_admin());
drop policy if exists "scans: admin deletes" on storage.objects;
create policy "scans: admin deletes" on storage.objects for delete using (bucket_id = 'scans' and public.is_admin());

-- 作品の3Dの出どころに「scan」を使う（009 で text 型のまま）
notify pgrst, 'reload schema';
