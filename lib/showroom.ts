// ショールームの配置の型と既定値。管理画面で保存した内容（public.showroom.config）がこの既定値を上書きする
export type Style = 'gallery' | 'atelier' | 'industrial';
export type RoomCfg = { key: string; on: boolean; style?: Style; en?: string; ja?: string; den?: string; dja?: string; max?: number };
// 置くオブジェクト：.glb（models バケット）を、売り場の陳列の中心から dx・dz（m）ずらし、ry（度）回し、高さ h（m）にして置く
export type PropCfg = { id: string; path: string; name: string; room: string; dx: number; dz: number; ry: number; h: number; on: boolean };
export type ShowroomCfg = { rooms: RoomCfg[]; props: PropCfg[] };

export const ROOM_KEYS: { key: string; en: string; ja: string }[] = [
  { key: 'forms', en: 'New in', ja: '新着' },
  { key: 'scan', en: '3D scans', ja: '3Dスキャン' },
  { key: 'wall', en: 'Tops', ja: 'トップス' },
  { key: 'outer', en: 'Outerwear', ja: 'アウター' },
  { key: 'rack', en: 'Pants', ja: 'パンツ' },
  { key: 'table', en: 'Tees', ja: 'Tシャツ' },
  { key: 'back', en: 'Archive', ja: 'アーカイブ' },
  { key: 'case', en: 'Objects', ja: '小物' },
  { key: 'caps', en: 'Headwear', ja: '帽子' },
  { key: 'art', en: 'Art', ja: 'アート' },
];

// 売り場のしつらえの初期値：アトリエ（白い布・塗り壁・テープ・トルソー）とインダストリアル（足場パイプ・コンクリート・マネキン・ロッカー・ポスター）を交互に
export const DEFAULT_STYLE: Record<string, Style> = { forms: 'industrial', scan: 'gallery', wall: 'industrial', outer: 'industrial', rack: 'industrial', table: 'atelier', back: 'atelier', case: 'atelier', caps: 'industrial', art: 'industrial' };
export const STYLES: { key: Style; en: string; ja: string }[] = [
  { key: 'atelier', en: 'Atelier — white cloth, painted walls, masking tape, dress forms', ja: 'アトリエ — 白い布・塗り壁・マスキングテープ・トルソー' },
  { key: 'industrial', en: 'Industrial — scaffold pipes, concrete, mannequins, lockers, photocopied posters', ja: 'インダストリアル — 足場パイプ・コンクリート・マネキン・ロッカー・コピーのポスター' },
  { key: 'gallery', en: 'Gallery — plain white', ja: 'ギャラリー — 白・シンプル' },
];

export function normalize(c: Partial<ShowroomCfg> | null | undefined): ShowroomCfg {
  const saved = new Map((c?.rooms || []).map((r) => [r.key, r]));
  const order = [...(c?.rooms || []).map((r) => r.key).filter((k) => ROOM_KEYS.some((x) => x.key === k)), ...ROOM_KEYS.map((x) => x.key).filter((k) => !saved.has(k))];
  return {
    rooms: order.map((k) => ({ on: true, style: DEFAULT_STYLE[k] || 'gallery', ...saved.get(k), key: k })),
    props: ((c?.props || []) as Partial<PropCfg>[]).filter((p) => p && p.path && p.id).map((p) => ({ on: true, dx: 0, dz: 0, ry: 0, h: 1, name: '', room: 'forms', ...p }) as PropCfg),
  };
}
