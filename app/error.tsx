"use client";

import { useSay } from "@/lib/i18n/client";

export default function Failed({ reset }: { reset: () => void }) {
  const tr = useSay();
  return tr(
    <div className="narrow">
      <h1>Something went wrong</h1>
      <p>The page could not load. Try again in a moment. If a patient is waiting, call the hospital.</p>
      <button className="btn" onClick={reset}>Try again</button>
    </div>
  );
}
