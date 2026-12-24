import { translator, type Lang, type Translate, type Words } from "./translate";
import { COUNTRY_CODES } from "../places";
import { UR } from "./ur";
import { UR_PAGES } from "./ur-pages";

/** Country and currency names, as this computer knows them. */
const named = (type: "region" | "currency", codes: string[]): Words => {
  const [from, to] = ["en", "ur"].map((lang) => new Intl.DisplayNames(lang, { type }));
  return Object.fromEntries(codes.map((code) => [from.of(code)!, to.of(code)!]));
};

/** The words that the browser needs as well. */
export const WORDS: Record<Lang, Words | null> = { en: null, ur: UR };
const same: Translate = (text) => text;
const urdu = translator({ ...named("region", COUNTRY_CODES), ...named("currency", Intl.supportedValuesOf("currency")), ...UR, ...UR_PAGES });

/** For text outside a page, such as an email. */
export const translatorFor = (lang: Lang): Translate => (lang === "ur" ? urdu : same);
