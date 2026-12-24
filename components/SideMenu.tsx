"use client";
import { useSay } from "@/lib/i18n/client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

export function SideMenu({ items }: { items: [string, string][] }) {
  const tr = useSay();
  const path = usePathname();
  const list = useRef<HTMLElement>(null);
  // On a phone the menu is one row that scrolls sideways, so bring the current item into view.
  useEffect(() => {
    const nav = list.current;
    const current = nav?.querySelector<HTMLElement>("[aria-current]");
    if (nav && current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }, [path]);
  return tr(
    <nav ref={list} aria-label="Dashboard">
      {items.map(([href, name]) => <Link key={href} href={href} aria-current={path === href || (href === "/dashboard/opd" && path.startsWith("/opd/")) ? "page" : undefined}>{name}</Link>)}
    </nav>
  );
}
