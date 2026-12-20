// ショールームの配置の型と既定値。管理画面で保存した内容（public.showroom.config）がこの既定値を上書きする
export type RoomCfg = { key: string; on: boolean; en?: string; ja?: string; den?: string; dja?: string; max?: number };
// 置くオブジェクト：.glb（models バケット）を、売り場の陳列の中心から dx・dz（m）ずらし、ry（度）回し、高さ h（m）にして置く
export type PropCfg = { id: string; path: string; name: string; room: string; dx: number; dz: number; ry: number; h: number; on: boolean };
export type ShowroomCfg = { rooms: RoomCfg[]; props: PropCfg[] };

export const ROOM_KEYS: { key: string; en: string; ja: string }[] = [
  { key: 'forms', en: 'At the door — on the forms', ja: '入口 — トルソー' },
  { key: 'scan', en: 'Your scans — in 3D', ja: 'スキャン — 立体のまま' },
  { key: 'wall', en: 'Tops wall', ja: 'トップスの壁' },
  { key: 'outer', en: 'Outerwear', ja: 'アウター' },
  { key: 'rack', en: 'Pants rack', ja: 'パンツのラック' },
  { key: 'table', en: 'Tees by the glass', ja: 'Tシャツ — ガラスぎわ' },
  { key: 'back', en: 'Vintage & tour', ja: 'ヴィンテージ・ツアー' },
  { key: 'case', en: 'Small things', ja: '小物' },
  { key: 'caps', en: 'Headwear', ja: '帽子' },
  { key: 'art', en: 'Art', ja: 'アート' },
];

export function normalize(c: Partial<ShowroomCfg> | null | undefined): ShowroomCfg {
  const saved = new Map((c?.rooms || []).map((r) => [r.key, r]));
  const order = [...(c?.rooms || []).map((r) => r.key).filter((k) => ROOM_KEYS.some((x) => x.key === k)), ...ROOM_KEYS.map((x) => x.key).filter((k) => !saved.has(k))];
  return {
    rooms: order.map((k) => ({ on: true, ...saved.get(k), key: k })),
    props: ((c?.props || []) as Partial<PropCfg>[]).filter((p) => p && p.path && p.id).map((p) => ({ on: true, dx: 0, dz: 0, ry: 0, h: 1, name: '', room: 'forms', ...p }) as PropCfg),
  };
}
