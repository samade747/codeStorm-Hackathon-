"use client";

import { useSay } from "@/lib/i18n/client";

export const PrintButton = () => {
  const tr = useSay();
  return tr(<button type="button" className="btn" onClick={() => window.print()}>Print or save as PDF</button>);
};
