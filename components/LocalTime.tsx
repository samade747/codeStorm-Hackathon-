"use client";

import { useSyncExternalStore } from "react";

const show = (at: string, timeZone?: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone })
    .format(new Date(at));
const never = () => () => {};

/** A moment in the reader's own time zone. The server sends UTC, and the browser corrects it. */
export function LocalTime({ at }: { at: string }) {
  return <time dateTime={at}>{useSyncExternalStore(never, () => show(at), () => `${show(at, "UTC")} UTC`)}</time>;
}
