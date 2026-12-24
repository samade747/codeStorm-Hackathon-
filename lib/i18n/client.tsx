"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { say, translator, type Lang, type Translate, type Words } from "./translate";

const Reader = createContext<{ lang: Lang; t: Translate }>({ lang: "en", t: (text) => text });

export function LangProvider({ lang, words, children }: { lang: Lang; words: Words | null; children: ReactNode }) {
  const value = useMemo(() => ({ lang, t: words ? translator(words) : (text: string) => text }), [lang, words]);
  return <Reader.Provider value={value}>{children}</Reader.Provider>;
}

export const useLang = () => useContext(Reader).lang;
export const useT = () => useContext(Reader).t;
export function useSay() {
  const { lang, t } = useContext(Reader);
  return (part: ReactNode) => (lang === "en" ? part : say(part, t));
}

/** One piece of text, for parts that are used both on the server and in the browser. */
export const Text = ({ children }: { children: string }) => useT()(children);
