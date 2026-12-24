import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import type { Group } from "@/lib/blood";
import { dueText, URGENCY } from "@/lib/format";
import { amount, count, isBloodKind, KIND, summary } from "@/lib/kinds";
import { countryName } from "@/lib/places";
import type { BloodRequest } from "@/lib/service";

export type PublicRequest = Pick<BloodRequest, "id" | "kind" | "item" | "currency" | "blood_group" | "units" | "units_filled" | "urgency" | "needed_by" | "status"> & {
  hospital: string; country: string; city: string; pledged: number;
};

/** The group as printed on a blood bag: solid letters for Rh positive, outlined for negative. */
export async function GroupMark({ group, size = "md" }: { group: Group; size?: "sm" | "md" | "lg" }) {
  const tr = await getSay();
  const negative = group.endsWith("-");
  return tr(
    <span className={`mark mark-${size} abo-${group.slice(0, -1)} ${negative ? "neg" : "pos"}`}>
      <span className="mark-abo" aria-hidden>{group.slice(0, -1)}</span>
      <span className="mark-rh" aria-hidden>{size === "sm" ? (negative ? "−" : "+") : `Rh ${negative ? "negative" : "positive"}`}</span>
      <span className="sr">{group.slice(0, -1)} {negative ? "negative" : "positive"}</span>
    </span>
  );
}

type Labelled = Pick<PublicRequest, "kind" | "item" | "currency" | "blood_group" | "units" | "units_filled" | "pledged">;

export async function Progress({ r }: { r: Labelled }) {
  const tr = await getSay();
  if (r.kind === "organ") return tr(<p className="units">{r.item}</p>);
  const coming = Math.min(r.pledged, r.units - r.units_filled);
  return tr(
    <div className="units">
      {isBloodKind(r.kind) ? (
        <div className="units-row" aria-hidden>
          {Array.from({ length: r.units }, (_, i) => (
            <i key={i} className={i < r.units_filled ? "full" : i < r.units_filled + coming ? "coming" : ""} />
          ))}
        </div>
      ) : (
        <div className="meter" aria-hidden>
          <i className="full" style={{ width: `${(100 * r.units_filled) / r.units}%` }} />
          <i className="coming" style={{ width: `${(100 * coming) / r.units}%` }} />
        </div>
      )}
      <p>{count(r.units_filled)} of {amount(r, r.units)} secured{coming > 0 && `, ${count(coming)} on the way`}</p>
    </div>
  );
}

const strip = (r: Labelled) => (r.blood_group ? `abo-${r.blood_group.slice(0, -1)}` : "abo-none");

/** The three ruled parts of a label, shared by the linked card and the request page. */
export async function LabelFace({ r, size = "md", where, note }: { r: PublicRequest; size?: "md" | "lg"; where: string; note?: string }) {
  const tr = await getSay();
  return tr(
    <>
      {r.blood_group ? <GroupMark group={r.blood_group} size={size} /> : <span className="item-mark">{summary(r)}</span>}
      <div className="label-side">
        <span className="label-kind">
          <strong>{KIND[r.kind].title}</strong>
          <span className={`urgency ${r.urgency}`}>{URGENCY[r.urgency]}</span>
        </span>
        <Progress r={r} />
      </div>
      <div className="label-foot">
        <strong>{r.hospital}</strong>
        <span>{where}</span>
        <span>{dueText(r.needed_by)}{note && `. ${note}`}</span>
      </div>
    </>
  );
}

export const labelClass = (r: Labelled, size: "md" | "lg") => `label label-${size} ${strip(r)}`;

export async function RequestLabel({ r, size = "md", exact }: { r: PublicRequest; size?: "md" | "lg"; exact?: boolean }) {
  const tr = await getSay();
  return tr(
    <Link href={`/requests/${r.id}`} className={labelClass(r, size)}>
      <LabelFace r={r} size={size} where={`${r.city}, ${countryName(r.country)}`} note={exact ? "Exact match for you" : undefined} />
    </Link>
  );
}

/** The small square at the start of a list row. */
export const RowMark = async ({ r }: { r: Pick<PublicRequest, "kind" | "blood_group"> }) => {
  const tr = await getSay();
  return tr(r.blood_group ? <GroupMark group={r.blood_group} size="sm" /> : <span className="mark-kind">{KIND[r.kind].title}</span>);
};
