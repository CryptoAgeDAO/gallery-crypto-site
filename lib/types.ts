export type Settings = {
  headline: string;
  lead: string;
  launch: string;
  instagram: string;
  email: string;
  sale_open: boolean;
  shipping_usd: number;
};

export type Item = {
  id: string;
  serial: number;
  photos: string[];
  band: string;
  title: string;
  year: string;
  era: string;
  size: string;
  tag: string;
  stitch: boolean;
  made_in: string;
  cond: string;
  prov: string;
  dealer: string;
  published: boolean;
  created_at: string;
  rank?: string;
  price_usd: number | null;
  sold: boolean;
  listen: string;
  audio_path: string;
  audio_name: string;
  audio_credit: string;
};

export const PUBLIC_ITEM_COLUMNS =
  'id,serial,photos,band,title,year,era,size,tag,stitch,made_in,cond,prov,dealer,published,created_at,price_usd,sold,listen,audio_path,audio_name,audio_credit';

export const DEFAULT_SETTINGS: Settings = {
  headline: "Founder's Archive",
  lead:
    "A personal archive of American band tees from the '80s to the 2000s, collected over the years by the founder of Gallery Crypto. Every piece is recorded with its provenance, and the whole collection is released together in 2027 — date to be announced.",
  launch: 'Release 2027 · Date TBA',
  instagram: '',
  email: '',
  sale_open: false,
  shipping_usd: 20,
};

export const ERA_LABEL: Record<string, string> = { '80s': '80s', '90s': '90s', '00s': '2000s', other: 'Other' };

export function eraOf(year: string): string {
  const y = parseInt(year, 10);
  if (!y) return '';
  if (y >= 1980 && y < 1990) return '80s';
  if (y >= 1990 && y < 2000) return '90s';
  if (y >= 2000 && y < 2010) return '00s';
  return 'other';
}

export function certNo(it: Pick<Item, 'serial'>): string {
  return 'GC-' + String(it.serial).padStart(4, '0');
}

// 種類：サイズやタグの書き方から帽子を見分ける（それ以外はTシャツ）
export function kindOf(it: Pick<Item, 'tag' | 'cond' | 'title' | 'size'>): 'CAP' | 'TEE' {
  // フリーサイズ（OS）は帽子
  if ((it.size || '').toUpperCase() === 'OS') return 'CAP';
  return /\b(cap|hat|snapback|trucker|crown|structured front)\b/i.test(`${it.tag} ${it.cond} ${it.title}`) ? 'CAP' : 'TEE';
}

// 記録番号：保管地-年代-種類-サイズ-通し番号（例 TYO-90S-TEE-L-0012）
export function archiveId(it: Pick<Item, 'serial' | 'era' | 'size' | 'tag' | 'cond' | 'title'>): string {
  const era = it.era && it.era !== 'other' ? it.era.toUpperCase() : 'XX';
  const size = (it.size || 'OS').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OS';
  return ['TYO', era, kindOf(it), size, String(it.serial).padStart(4, '0')].join('-');
}

// 記録日：MM/DD/YY（東京時間）
export function recDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(+d)) return '--/--/--';
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit', year: '2-digit' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value || '--';
  return `${g('month')}/${g('day')}/${g('year')}`;
}

export function metaLine(it: Item): string {
  const p: string[] = [];
  if (it.year) p.push(it.year);
  if (it.size) p.push(String(it.size).toUpperCase());
  if (it.made_in) p.push(it.made_in);
  if (it.stitch) p.push('Single stitch');
  return p.join(' · ');
}

export function usd(n: number | null | undefined): string {
  return n ? '$' + n.toLocaleString('en-US') : '';
}

// イベント・抽選（入場券のようなチケット）
export type EventMode = 'lottery' | 'order';
export type GcEvent = {
  id: string;
  title: string;
  starts_at: string | null;
  venue: string;
  description: string;
  mode: EventMode;
  capacity: number;
  status: 'open' | 'closed' | 'drawn';
  published: boolean;
  created_at: string;
};
export type EventEntry = {
  id: string;
  event_id: string;
  email: string;
  name: string;
  ticket_no: number | null;
  token: string;
  result: 'win' | 'lose' | null;
  position: number | null;
  created_at: string;
};
export const EVENT_COLUMNS = 'id,title,starts_at,venue,description,mode,capacity,status,published,created_at';
export function eventDate(s: string | null, lang: 'en' | 'ja' = 'en'): string {
  if (!s) return lang === 'ja' ? '日程未定' : 'Date TBA';
  if (lang === 'ja') return new Date(s).toLocaleString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Tokyo' }) + '（日本時間）';
  return new Date(s).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Tokyo' }) + ' JST';
}
