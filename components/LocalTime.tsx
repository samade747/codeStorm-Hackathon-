"use client";

import { useSyncExternalStore } from "react";
import { useLang } from "@/lib/i18n/client";
import type { Lang } from "@/lib/i18n/translate";

const LOCALE: Record<Lang, string> = { en: "en-GB", ur: "ur-PK-u-nu-latn" };
const show = (at: string, lang: Lang, timeZone?: string) =>
  new Intl.DateTimeFormat(LOCALE[lang], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: lang === "en", timeZone })
    .format(new Date(at));
const never = () => () => {};

/** A moment in the reader's own time zone. The server sends UTC, and the browser corrects it. */
export function LocalTime({ at }: { at: string }) {
  const lang = useLang();
  return <time dateTime={at}>{useSyncExternalStore(never, () => show(at, lang), () => `${show(at, lang, "UTC")} UTC`)}</time>;
}
