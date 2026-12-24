"use client";

import Link from "next/link";
import { startTransition } from "react";
import { openAlertAction } from "@/app/actions";

export function AlertLink({ id, href, children }: { id: number; href: string; children: string }) {
  return (
    <Link href={href} onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opening a new tab
      e.preventDefault();
      startTransition(() => openAlertAction(id));
    }}>{children}</Link>
  );
}
