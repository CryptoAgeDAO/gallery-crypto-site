import { cookies, headers } from 'next/headers';
import { langFromHeaders, tr, type Lang } from './i18n-core';

export { tr, type Lang };

/** The visitor's language, read from the request (server only). */
export function lang(): Lang {
  try {
    return langFromHeaders(cookies().get('lang')?.value, headers().get('accept-language'));
  } catch {
    return 'en'; // outside a request (build time)
  }
}

/** Translate into the visitor's language (server components and actions). */
export function t(s: string): string {
  return tr(lang(), s);
}

/** For phrases built around numbers or names: give both versions. */
export function L(en: string, ja: string): string {
  return lang() === 'ja' ? ja : en;
}
