import type { BloodKind } from "./blood";

// Everything a hospital can receive through Qatra. To add a kind: add it here, to the
// check in schema.ts, and to PROMISE on the request page.
export const KINDS = [
  "blood", "platelets", "plasma", "funds", "medicine", "equipment", "tests", "beds", "milk", "volunteer", "organ",
] as const;
export type Kind = (typeof KINDS)[number];

/** Organs and tissue are never offered to donors: the law leaves that to hospitals and transplant authorities. */
export const PUBLIC_KINDS = KINDS.filter((k) => k !== "organ");

type Details = {
  title: string;
  max: number;
  /** One and many of what is counted. Money uses the hospital's currency instead. */
  unit: [string, string];
  /** Label for the free-text description, for kinds that need one. */
  item?: string;
  /** Label for how much, for kinds where a donor can choose the amount. */
  quantity?: string;
};

export const KIND: Record<Kind, Details> = {
  blood: { title: "Blood", max: 10, unit: ["unit", "units"] },
  platelets: { title: "Platelets", max: 10, unit: ["unit", "units"] },
  plasma: { title: "Plasma", max: 10, unit: ["unit", "units"] },
  funds: { title: "Money", max: 1_000_000_000, unit: ["", ""], item: "What the money pays for", quantity: "Amount" },
  medicine: { title: "Medicine", max: 10_000, unit: ["pack", "packs"], item: "Medicine and strength", quantity: "Number of packs" },
  equipment: { title: "Equipment", max: 1000, unit: ["item", "items"], item: "What is needed", quantity: "Number of items" },
  tests: { title: "Tests and scans", max: 1000, unit: ["person", "people"], item: "Which test, such as MRI or X-ray", quantity: "Number of people" },
  beds: { title: "Bed rent", max: 1000, unit: ["bed", "beds"], item: "Which beds, and for how long", quantity: "Number of beds" },
  milk: { title: "Breast milk", max: 100_000, unit: ["ml", "ml"], quantity: "Millilitres" },
  volunteer: { title: "Volunteers", max: 1000, unit: ["hour", "hours"], item: "What volunteers will do", quantity: "Hours" },
  organ: { title: "Organ or tissue", max: 1, unit: ["", ""] },
};

export const isKind = (v: unknown): v is Kind => KINDS.includes(v as Kind);
export const isBloodKind = (k: Kind): k is BloodKind => k === "blood" || k === "platelets" || k === "plasma";

export const ORGANS = ["Kidney", "Liver", "Heart", "Lungs", "Pancreas", "Corneas", "Skin", "Bone", "Heart valves"];
/** Stem cells come from living, registered donors, so they can be needed but not promised on a donor card. */
export const TRANSPLANTS = [...ORGANS, "Stem cells or bone marrow"];

/** What a donor can list ahead of time. Blood is not here, because whether someone can give it changes with every donation. */
export const OFFER_KINDS = PUBLIC_KINDS.filter((k) => !isBloodKind(k));

export const count = (n: number) => n.toLocaleString("en-US");

export function amount(r: { kind: Kind; currency: string }, n: number): string {
  if (r.kind === "funds") return `${r.currency} ${count(n)}`;
  return `${count(n)} ${KIND[r.kind].unit[n === 1 ? 0 : 1]}`;
}

/** What a request is for, in a few words. */
export const summary = (r: { kind: Kind; item: string; blood_group: string | null }) =>
  isBloodKind(r.kind) ? `${r.blood_group} ${KIND[r.kind].title.toLowerCase()}`
  : r.kind === "organ" ? `${r.item} transplant` : r.item || KIND[r.kind].title;
