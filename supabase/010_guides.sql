-- 3D制作ガイドの動画（管理者だけが見られる非公開の保存先・1本50MBまで）。何度実行しても大丈夫（idempotent）
-- 管理画面の「ガイド」タブの「動画の準備」ボタン（自動セットアップ）でも同じ内容が実行されます。

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guides', 'guides', false, 52428800, array['video/mp4'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['video/mp4'];
drop policy if exists "guides: admin reads" on storage.objects;
create policy "guides: admin reads" on storage.objects for select using (bucket_id = 'guides' and public.is_admin());
drop policy if exists "guides: admin uploads" on storage.objects;
create policy "guides: admin uploads" on storage.objects for insert with check (bucket_id = 'guides' and public.is_admin());
drop policy if exists "guides: admin updates" on storage.objects;
create policy "guides: admin updates" on storage.objects for update using (bucket_id = 'guides' and public.is_admin());
drop policy if exists "guides: admin deletes" on storage.objects;
create policy "guides: admin deletes" on storage.objects for delete using (bucket_id = 'guides' and public.is_admin());
