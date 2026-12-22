// 3D店舗に並べる商品（サイトに登録された実物の商品 ＋ 見本）
export type ShopItem = {
  id: string;
  code: string;
  title: string;
  sub: string;
  price: string; // 表示用
  img?: string; // 写真の URL（または data URL）
  pid?: string; // 見本のとき PROJECTS の id（図を描く）
  back?: string; // 背中の絵（ツアーマーチの見本など）
  tour?: boolean;
  line?: 'tops' | 'outer' | 'bottoms' | 'head' | 'acc'; // 見本ライン（約100点）の分類
  acc?: boolean; // 小物（ハンガーに掛けない）
  group?: string; color?: string; hex?: string; // 色展開（同じ group は色違い）
  series?: 'paint' | 'record' | 'fade' | 'thrash' | 'objects'; // 見本ラインのシリーズ
  buy: 'stripe' | 'demo' | 'sold' | 'local';
  passport?: string;
  desc: string;
  facts: [string, string][];
  zone: 'rwa' | 'vintage' | 'art' | 'archive';
  display?: 'frame' | 'hang' | 'plinth' | 'case';
  size?: number;
  heightM?: number; // 実物の高さ（m）：モックアップ・スキャンで測った大きさのまま3Dにする
  glbUrl?: string; // サイトに公開した作品の3D（CLO 3D の書き出しなど）。ショールームで写真の立体の代わりに使う
  glbKey?: string; // この端末に保存した立体（.glb）のキー（lib/modelStore）。ショールームのスキャンの台に立体のまま並べる
};
