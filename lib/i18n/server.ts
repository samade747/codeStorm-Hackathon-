import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { cache, type ReactNode } from "react";
import { translatorFor, WORDS } from "./index";
import { isLang, say, type Lang } from "./translate";

export const LANG_COOKIE = "qatra_lang";

/** The reader's choice, or else what their browser asks for first. */
export const getLang = cache(async (): Promise<Lang> => {
  const chosen = (await cookies()).get(LANG_COOKIE)?.value;
  if (isLang(chosen)) return chosen;
  return /^ur\b/i.test((await headers()).get("accept-language") ?? "") ? "ur" : "en";
});

/** The words the browser needs. None for English, so nothing extra is sent. */
export const getWords = async () => WORDS[await getLang()];
export const getT = async () => translatorFor(await getLang());

/** Used by every page part: `const tr = await getSay(); return tr(<p>…</p>)`. */
export const getSay = cache(async () => {
  const lang = await getLang();
  const t = translatorFor(lang);
  return (page: ReactNode): ReactNode => (lang === "en" ? page : say(page, t));
});

/** A page title in the reader's language. */
export const titled = (title: string) => async (): Promise<Metadata> => ({ title: (await getT())(title) });
