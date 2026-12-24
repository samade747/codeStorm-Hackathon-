import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/noto-naskh-arabic";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { currentUser } from "@/lib/auth";
import { isDemo } from "@/lib/db";
import { mailOn } from "@/lib/mail";
import { unreadCount } from "@/lib/queries";
import { LangProvider } from "@/lib/i18n/client";
import { getLang, getSay, getT, getWords } from "@/lib/i18n/server";
import { languageAction, logoutAction } from "./actions";

/** Shown in its own language, so that its readers recognise it. */
const OTHER = { en: { lang: "ur", name: "اردو" }, ur: { lang: "en", name: "English" } } as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    robots: isDemo() ? { index: false } : undefined,
    title: { default: t("Qatra: donors for hospital patients"), template: `%s | ${t("Qatra")}` },
    description: t("Hospitals confirm each patient's need, and Qatra calls the right donors nearby."),
  };
}
export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const unread = user ? await unreadCount(user.id) : 0;
  const lang = await getLang();
  const tr = await getSay();
  const other = OTHER[lang];
  return (
    <html lang={lang} dir={lang === "ur" ? "rtl" : "ltr"}>
      <body><LangProvider lang={lang} words={await getWords()}>{tr(<>
        <a href="#main" className="skip">Skip to content</a>
        <header className="top">
          <Link href="/" className="logo">Qatra</Link>
          <nav>
            <form action={languageAction}><button className="link" name="lang" value={other.lang} lang={other.lang} translate="no">{other.name}</button></form>
            {user ? (
              <>
                <Link href="/dashboard">Dashboard</Link>
                <Link href="/notifications">Alerts{unread > 0 && <b className="badge">{unread}<span className="sr"> unread</span></b>}</Link>
                <form action={logoutAction}><button className="link">Log out</button></form>
              </>
            ) : (
              <>
                <Link href="/available" className="wide-only">Available help</Link>
                <Link href="/hospitals">Hospitals</Link>
                <Link href="/login">Log in</Link>
                <Link href="/register" className="btn btn-small">Sign up</Link>
              </>
            )}
          </nav>
        </header>
        {isDemo() && <p className="notice no-print">Demo with invented people. Do not enter real details. <Link href="/demo">Open the demo guide</Link></p>}
        {user && !user.staff && !user.confirmed && mailOn() && (
          <p className="notice">We sent a link to {user.email}. Open it before you ask, book or donate. <Link href="/profile">No email?</Link></p>
        )}
        <main id="main">{children}</main>
        <footer>
          <p>Qatra finds and coordinates donors. The hospital always tests blood, cross-matches it and makes every medical decision. In an emergency, go to the nearest hospital.</p>
          <p><Link href="/privacy">Privacy notice</Link></p>
        </footer>
      </>)}</LangProvider></body>
    </html>
  );
}
