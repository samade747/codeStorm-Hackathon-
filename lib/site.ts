/**
 * The public address, for links in emails and shares. It comes from settings and never
 * from the request, because a forged Host header could otherwise redirect a reset link.
 */
export function siteUrl(): string {
  const { APP_URL, VERCEL_PROJECT_PRODUCTION_URL: vercel } = process.env;
  return (APP_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")).replace(/\/+$/, "");
}
