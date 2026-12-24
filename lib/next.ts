/** Pages that may be named in a link to log in. Anything else is ignored, so a link cannot send people to another site. */
export const safeNext = (v: unknown): string | undefined =>
  typeof v === "string" && /^\/(requests|hospitals|doctors)\/\d{1,9}$/.test(v) ? v : undefined;

/** A link to log in or sign up that comes back to the same page afterwards. */
export function withNext(path: string, next?: string): string {
  return next ? `${path}${path.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}` : path;
}
