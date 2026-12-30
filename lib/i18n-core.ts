import JA from './i18n-ja.json';

// Two languages: Japanese and English. The words on screen are written in English in the code;
// t() swaps them for Japanese when the visitor's language is Japanese.
export type Lang = 'ja' | 'en';
const ja = JA as Record<string, string>;

// Status messages that carry names or numbers: English pattern → Japanese.
const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Loaded (\d+) demo pieces\.$/, (m) => `デモ作品を${m[1]}点読み込みました。`],
  [/^Removed (\d+) demo pieces and (\d+) fictional accounts\.$/, (m) => `デモ作品${m[1]}点と架空のアカウント${m[2]}件を削除しました。`],
  [/^(GC-\d+) is listed for sale\.$/, (m) => `${m[1]} を出品しました。`],
  [/^(GC-\d+): listing withdrawn\.$/, (m) => `${m[1]} の出品を取り下げました。`],
  [/^Payment could not start: (.*)$/s, (m) => `支払いを始められませんでした：${m[1]}`],
  [/^Only (\d+) pictures arrived; at least (\d+) are needed\.$/, (m) => `届いた写真は${m[1]}枚です。${m[2]}枚以上必要です。`],
];

export function langFromHeaders(cookie: string | undefined, acceptLanguage: string | null): Lang {
  if (cookie === 'ja' || cookie === 'en') return cookie;
  return /^\s*ja\b/i.test(acceptLanguage ?? '') ? 'ja' : 'en';
}

/** Translate for a given language (safe anywhere, also in the browser). */
export function tr(lang: Lang, s: string): string {
  if (lang !== 'ja' || !s) return s;
  const core = s.trim();
  if (!core) return s;
  let hit = ja[core];
  if (!hit) for (const [re, f] of PATTERNS) { const m = core.match(re); if (m) { hit = f(m); break; } }
  if (!hit) return s;
  const lead = s.slice(0, s.indexOf(core.charAt(0)));
  const trail = s.slice(s.lastIndexOf(core.charAt(core.length - 1)) + 1);
  return lead + hit + trail;
}

