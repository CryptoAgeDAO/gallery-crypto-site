'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { tr, type Lang } from '@/lib/i18n-core';

const Ctx = createContext<Lang>('en');

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <Ctx.Provider value={lang}>{children}</Ctx.Provider>;
}

/** Translator for components that run in the browser. */
export function useT() {
  const lang = useContext(Ctx);
  return (s: string) => tr(lang, s);
}
export function useLang() {
  return useContext(Ctx);
}
