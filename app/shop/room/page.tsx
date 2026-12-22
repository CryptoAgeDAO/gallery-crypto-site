import type { Metadata } from 'next';
import GalleryClient from '@/components/shop/GalleryClient';
import { supabase, modelUrl } from '@/lib/supabase';
import { PUBLIC_ITEM_COLUMNS, type Item } from '@/lib/types';
import type { ShopItem } from '@/components/shop/types';
import { toShop } from '@/components/shop/toShop';
import { normalize, type ShowroomCfg } from '@/lib/showroom';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'The Showroom — Gallery Crypto',
  description: 'A white gallery in 3D: new pieces turning on plinths, a face-out tops wall, tees laid flat, a pants rack, an archive wall, glass boxes of small things and a headwear wall.',
};

// 公開中の商品を読み、ショールームの壁とテーブルに並べる
export default async function ShopRoom() {
  const db = supabase();
  let items: ShopItem[] = [];
  let cfg: ShowroomCfg = normalize(null);
  if (db) {
    const [s, i, c, m] = await Promise.all([
      db.from('settings').select('sale_open').eq('id', 1).maybeSingle(),
      db.from('items').select(PUBLIC_ITEM_COLUMNS).eq('published', true).order('serial', { ascending: false }).limit(40),
      // 管理画面で決めた配置（テーブルがまだなければ既定のまま）
      db.from('showroom').select('config').eq('id', 1).maybeSingle(),
      // 作品の3D（CLO 3D から書き出したものなど）。あれば写真から作る立体の代わりに使う
      db.from('item_models').select('item_id,path,show3d'),
    ]);
    const glb = new Map(((m.data as { item_id: string; path: string; show3d?: boolean | null }[]) || []).filter((r) => r.show3d !== false).map((r) => [r.item_id, modelUrl(r.path)]));
    cfg = normalize((c.data?.config as Partial<ShowroomCfg>) || null);
    items = (((i.data as unknown) as Item[]) || []).map((it) => ({ ...toShop(it, Boolean(s.data?.sale_open)), glbUrl: glb.get(it.id) }));
  }
  return <GalleryClient initial={items} cfg={cfg} />;
}
