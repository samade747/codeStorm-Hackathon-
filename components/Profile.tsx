import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import { removeOfferAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { LocalTime } from "@/components/LocalTime";
import { RowMark } from "@/components/Label";
import type { Group } from "@/lib/blood";
import { count, KIND, amount, summary } from "@/lib/kinds";
import type { Given, Offer, Received } from "@/lib/offers";

/** What a donor has available, with the amount left. */
export async function OfferRows({ offers, own }: { offers: Offer[]; own?: boolean }) {
  const tr = await getSay();
  return tr(
    <ul className="rows">{offers.map((o) => (
      <li key={o.id}>
        <span className="mark-kind">{KIND[o.kind].title}</span>
        <span className="grow"><strong>{o.item || KIND[o.kind].title}</strong></span>
        <span className="num">{amount(o, o.quantity)}</span>
        {own && (
          <ActionForm action={removeOfferAction}>
            <input type="hidden" name="id" value={o.id} />
            <button className="link danger">Remove<span className="sr"> {o.item || KIND[o.kind].title}</span></button>
          </ActionForm>
        )}
      </li>
    ))}</ul>
  );
}

/** What a donor gave. A hospital does not get a link to the donor's certificate. */
export async function GivenRows({ given, own }: { given: Given[]; own?: boolean }) {
  const tr = await getSay();
  return tr(
    <ul className="rows">{given.map((g) => (
      <li key={g.id}>
        <RowMark r={{ kind: g.kind, blood_group: g.blood_group && ["blood", "platelets", "plasma"].includes(g.kind) ? (g.blood_group as Group) : null }} />
        <span className="grow"><strong>{g.item || KIND[g.kind].title}</strong><small>{g.hospital}, <LocalTime at={new Date(g.closed_at).toISOString()} /></small></span>
        <span className="num">{amount(g, g.quantity)}</span>
        {own && <Link href={`/certificate/${g.id}`}>Certificate</Link>}
      </li>
    ))}</ul>
  );
}

/** What a family's patients received. */
export async function ReceivedRows({ received }: { received: Received[] }) {
  const tr = await getSay();
  return tr(
    <ul className="rows">{received.map((r) => (
      <li key={r.id}>
        <RowMark r={{ kind: r.kind, blood_group: r.blood_group as Group | null }} />
        <Link className="grow" href={`/requests/${r.id}`}><strong>{summary({ kind: r.kind, item: r.item, blood_group: r.blood_group })}</strong>
          <small>For {r.patient_name}. {r.hospital}{r.last && <>, <LocalTime at={new Date(r.last).toISOString()} /></>}</small></Link>
        <span className="num">{count(r.units_filled)} of {amount(r, r.units)}</span>
      </li>
    ))}</ul>
  );
}
