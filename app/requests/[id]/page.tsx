import { getT, getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { acceptAction, alertMoreAction, askDonorAction, changeVisitAction, closeRequestAction, issueStockAction, rejectRequestAction, verifyRequestAction, withdrawAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Field, Select } from "@/components/fields";
import { labelClass, LabelFace, RowMark } from "@/components/Label";
import { currentUser } from "@/lib/auth";
import { canGive, donorsFor, eligibility, todayAtEarliest, todayAtLatest } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { dueText, plural, showDate, showVisit } from "@/lib/format";
import { amount, isBloodKind, KIND, summary, type Kind } from "@/lib/kinds";
import { withNext } from "@/lib/next";
import { offersFor, offersOf } from "@/lib/offers";
import { countryName } from "@/lib/places";
import { mailOn } from "@/lib/mail";
import { fullRequest, pledgesFor, stockOf, type FullRequest, type PledgeRow } from "@/lib/queries";
import { siteUrl } from "@/lib/site";
import { asBloodDonor, CALL_AT_ONCE, isLive, waitingDonors, type Donor, VISIT_PARTS, type PledgeStatus, type User, type VisitPart } from "@/lib/service";

export const generateMetadata = titled("Request");

const STATUS = {
  pending: "Waiting for the hospital to confirm",
  open: "Open to donors",
  fulfilled: "Everything is secured",
  rejected: "Not confirmed by the hospital",
  cancelled: "Closed",
};
const PLEDGE: Record<PledgeStatus, string> = {
  pledged: "On the way", donated: "Received", deferred: "Not accepted", withdrawn: "Withdrew", released: "No longer needed",
};

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getSay();
  const { id } = await params;
  const r = /^\d{1,9}$/.test(id) ? await fullRequest(Number(id)) : undefined;
  const user = await currentUser();
  // A suspended hospital loses sight of patients and donors at once.
  const isHospital = !!r && user?.id === r.hospital_id && r.hospital_status === "verified";
  const isOwner = !!r && user?.id === r.requester_id;
  const insider = isHospital || isOwner;
  // Organ cases, and requests the hospital has not confirmed, look the same as a page that does not exist.
  if (!r || (!insider && (r.kind === "organ" || r.hospital_status !== "verified" || r.status === "pending" || r.status === "rejected"))) {
    // Someone who followed a link from an email may only need to log in. The answer is the same for a page that does not exist.
    if (!user && /^\d{1,9}$/.test(id)) redirect(withNext("/login", `/requests/${id}`));
    notFound();
  }

  const live = isLive(r);
  const organ = r.kind === "organ";
  const pledges = insider ? await pledgesFor(r.id) : [];
  const status = r.status === "open" && !live ? "The needed-by date has passed"
    : organ && live ? "With the transplant team" : STATUS[r.status];

  return tr(
    <div className="medium">
      {user && <p><Link href="/dashboard">Back to your dashboard</Link></p>}
      <h1 className="sr">{summary(r)} at {r.hospital}</h1>
      <p className={`status status-${r.status}`}>{status}</p>
      <div className={labelClass(r, "lg")}><LabelFace r={r} size="lg" where={`${r.address}, ${r.city}, ${countryName(r.country)}`} /></div>

      {insider && (
        <dl className="facts">
          <div><dt>Patient</dt><dd>{r.patient_name}</dd></div>
          {r.note && <div><dt>Note</dt><dd>{r.note}</dd></div>}
          {isHospital && !isOwner && <div><dt>Asked by</dt><dd><Link href={`/people/${r.requester_id}`}>{r.requester}</Link>, <a href={`tel:${r.requester_phone}`}>{r.requester_phone}</a></dd></div>}
          {r.reject_reason && <div><dt>Reason</dt><dd>{r.reject_reason}</dd></div>}
        </dl>
      )}

      {isOwner && !isHospital && r.status === "pending" && (
        <section className="panel">
          <h2>Sent to {r.hospital}</h2>
          <p>Staff will check it against their records. {organ ? "Then the transplant team contacts you." : "As soon as they confirm it, we alert donors nearby."} You will get an alert here{mailOn() && " and by email"}.</p>
          <p>If it is critical, call them now: <a href={`tel:${r.hospital_phone}`}>{r.hospital_phone}</a></p>
        </section>
      )}
      {isHospital && r.status === "pending" && <Review id={r.id} organ={organ} />}
      {organ && live && (
        <section className="panel">
          <h2>What happens next</h2>
          <p>{isHospital
            ? "This case is private. Follow your country's transplant process, then close the request here."
            : "The transplant team will contact you about tests and lawful donors. Never pay for an organ or answer an offer to sell one."}</p>
        </section>
      )}
      {!insider && <DonorPanel r={r} user={user} live={live} />}
      {insider && pledges.length > 0 && <Donors r={r} pledges={pledges} showContact={isHospital} />}
      {isHospital && !organ && r.status === "open" && <Supply r={r} live={live} />}
      {live && !organ && <Share r={r} />}
      {insider && (r.status === "open" || r.status === "pending") && (
        <ActionForm action={closeRequestAction} confirm="Close this request? Donors on their way will be told not to come.">
          <input type="hidden" name="id" value={r.id} />
          <button className="link danger">Close this request</button>
        </ActionForm>
      )}
    </div>
  );
}

async function Review({ id, organ }: { id: number; organ: boolean }) {
  const tr = await getSay();
  return tr(
    <section className="panel">
      <h2>Is this request real?</h2>
      <p>Check the patient and the need against your records. {organ
        ? "Confirming adds the case to your private list. No donor is contacted."
        : "Confirming alerts donors straight away."}</p>
      <ActionForm action={verifyRequestAction}>
        <input type="hidden" name="id" value={id} />
        <button className="btn">{organ ? "Confirm the case" : "Confirm and alert donors"}</button>
      </ActionForm>
      <details>
        <summary>Cannot confirm it</summary>
        <ActionForm action={rejectRequestAction} className="inline">
          <input type="hidden" name="id" value={id} />
          <Field label="Reason the family will see" name="reason" maxLength={300} />
          <button className="btn btn-ghost">Reject request</button>
        </ActionForm>
      </details>
    </section>
  );
}

async function DonorPanel({ r, user, live }: { r: FullRequest; user: User | null; live: boolean }) {
  const tr = await getSay();
  const kind = r.kind;
  const product = KIND[kind].title.toLowerCase();
  const groups = isBloodKind(kind) ? donorsFor(r.blood_group!, kind).join(", ") : null;
  if (!user) return tr(live ? (
    <section className="panel">
      <h2>Can you help?</h2>
      <p>{groups
        ? `Donors with ${groups} can give ${product} to this patient.`
        : "You give it directly to the hospital, which records it for the patient."}</p>
      <div className="row"><Link href={withNext("/register?role=donor", `/requests/${r.id}`)} className="btn">Become a donor</Link><Link href={withNext("/login", `/requests/${r.id}`)} className="btn btn-ghost">Log in</Link></div>
    </section>
  ) : null);
  if (user.role !== "donor") return null;

  const db = await getDb();
  const [donor] = await db.query<Donor>(`select * from donors where user_id = $1`, [user.id]);
  const active = await db.query<{ request_id: number; code: string; kind: Kind; quantity: number } & Visit>(
    `select request_id, code, kind, quantity, visit_on, visit_part from pledges where donor_id = $1 and status = 'pledged'`, [user.id]);
  const here = active.find((p) => p.request_id === r.id);
  if (here) return tr(<Ticket r={r} code={here.code} quantity={here.quantity} visit={here} />);
  if (!live) return null;

  const left = r.units - r.units_filled - r.pledged;
  const blocked = left <= 0 ? "Enough donors have already offered. Thank you." : bloodBlock();
  if (blocked) return tr(<section className="panel"><p>{blocked}</p></section>);

  function bloodBlock(): string | null {
    if (!isBloodKind(kind)) return null;
    const blood = asBloodDonor(donor);
    if (!blood) return "Add your blood group and health details on your profile to help here.";
    if (!canGive(blood.blood_group, r.blood_group!, kind))
      return `Your ${blood.blood_group} ${product} does not suit a ${r.blood_group} patient. Please share this with someone who has ${groups}.`;
    const e = eligibility(blood, kind);
    if (!e.ok) return `${e.reason}${e.nextDate ? ` You can give ${product} from ${showDate(e.nextDate)}.` : ""}`;
    if (active.some((p) => isBloodKind(p.kind))) return "You have already accepted a blood request. Finish or withdraw that one first.";
    return null;
  }

  const listed = (await offersOf(db, user.id)).filter((o) => o.kind === kind && (kind !== "funds" || o.currency === r.currency));
  return tr(
    <section className="panel">
      <h2>You can help this patient</h2>
      <ActionForm action={acceptAction}>
        <input type="hidden" name="id" value={r.id} />
        {KIND[kind].quantity && <Field label={kind === "funds" ? `Amount in ${r.currency}` : KIND[kind].quantity} name="quantity" type="number" min={1} max={left} hint={`Up to ${amount(r, left)} still needed`} />}
        {listed.length > 0 && <Select label="Take it from your list" name="offer_id" defaultValue={listed[0].id}
          options={[...listed.map((o): [number, string] => [o.id, `${o.item || KIND[o.kind].title}, ${amount(o, o.quantity)}`]), [0, "Not from my list"]]} hint="Your list goes down when the hospital receives it" />}
        <VisitFields r={r} />
        <label className="check">
          <input type="checkbox" name="agree" required />
          <span>{PROMISE[kind]}</span>
        </label>
        <button className="btn">{isBloodKind(kind) ? "I will donate" : kind === "volunteer" ? "I will volunteer" : "I will give this"}</button>
      </ActionForm>
      <p className="muted">You will get a code and the hospital&apos;s phone number. The hospital will see your name and number.</p>
    </section>
  );
}

const WELL = "I feel well today, with no fever or infection. I have had no tattoo in the past 6 months, and I am not pregnant or breastfeeding.";
const PROMISE: Partial<Record<Kind, string>> = {
  blood: WELL, platelets: WELL, plasma: WELL,
  funds: "I will pay at the hospital's own cash desk and ask for a receipt. Qatra never collects money.",
  medicine: "The packs are sealed, in date and were stored correctly. The hospital pharmacy may refuse them.",
  equipment: "It works, it is clean, and I give it free of charge.",
  tests: "I will pay for the test at the hospital's own desk and ask for a receipt. Qatra never collects money.",
  beds: "I will pay the bed rent at the hospital's own cash desk and ask for a receipt. Qatra never collects money.",
  milk: "I am healthy and do not smoke. I understand that the hospital's milk bank will screen me and test the milk before any baby receives it.",
  volunteer: "I will report to the hospital desk first, follow staff instructions and stay away if I feel ill.",
};

type Visit = { visit_on: string | null; visit_part: VisitPart | null };

const PARTS = VISIT_PARTS.map((p): [string, string] => [p, p[0].toUpperCase() + p.slice(1)]);

async function VisitFields({ r, visit }: { r: FullRequest; visit?: Visit }) {
  const tr = await getSay();
  // The donor's own today may already be a day ahead, but never later than the last day.
  const now = todayAtEarliest() > r.needed_by! ? r.needed_by! : todayAtEarliest();
  return tr(
    <div className="grid2 full">
      <Field label="Day you will come" name="visit_on" type="date" min={todayAtLatest()} max={r.needed_by!} defaultValue={visit?.visit_on ?? now} />
      <Select label="Time of day" name="visit_part" options={PARTS} defaultValue={visit?.visit_part ?? ""} hint="Call the hospital for its opening hours" />
    </div>
  );
}

async function Ticket({ r, code, quantity, visit }: { r: FullRequest; code: string; quantity: number; visit: Visit }) {
  const tr = await getSay();
  const blood = isBloodKind(r.kind);
  return tr(
    <section className="ticket">
      <p>Show this code at the hospital {r.kind === "funds" ? "cash desk" : "desk"}</p>
      <strong className="code">{code}</strong>
      <p><strong>{showVisit(visit)}</strong></p>
      <p>{!blood && `${amount(r, quantity)}. `}{r.hospital}, {r.address}, {r.city}</p>
      <p><a href={`tel:${r.hospital_phone}`}>Call {r.hospital_phone}</a></p>
      {blood && <p className="muted">Eat a meal, drink water and bring a photo ID.</p>}
      {r.kind === "funds" && <p className="muted">Pay only at the hospital, never to a person who messages you.</p>}
      {r.needed_by && r.needed_by >= todayAtLatest() && (
        <details>
          <summary>Change when you come</summary>
          <ActionForm action={changeVisitAction} className="stack">
            <input type="hidden" name="id" value={r.id} />
            <VisitFields r={r} visit={visit} />
            <button className="btn btn-ghost">Save the new time</button>
          </ActionForm>
        </details>
      )}
      <ActionForm action={withdrawAction} confirm="Withdraw? The hospital will look for another donor.">
        <input type="hidden" name="id" value={r.id} />
        <button className="link danger">I can no longer help</button>
      </ActionForm>
    </section>
  );
}

async function Donors({ r, pledges, showContact }: { r: FullRequest; pledges: PledgeRow[]; showContact: boolean }) {
  const tr = await getSay();
  return tr(
    <section>
      <h2>Donors</h2>
      <ul className="rows">
        {pledges.map((p) => (
          <li key={p.id}>
            <RowMark r={{ kind: p.kind, blood_group: isBloodKind(p.kind) ? p.blood_group : null }} />
            <span className="grow">
              {showContact ? <Link href={`/people/${p.donor_id}`}>{p.name}</Link> : p.name.split(" ")[0]}
              {showContact && p.status === "pledged" && <>, <a href={`tel:${p.phone}`}>{p.phone}</a></>}
              {p.status === "pledged" && <small>{showVisit(p)}</small>}
            </span>
            <span className="num">{amount(r, p.quantity)}</span>
            <span className="tag">{PLEDGE[p.status]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Supply({ r, live }: { r: FullRequest; live: boolean }) {
  const tr = await getSay();
  const waiting = live ? await waitingDonors(await getDb(), r) : 0;
  const offers = live && !isBloodKind(r.kind) ? await offersFor(await getDb(), r) : [];
  const stock = r.kind === "blood" ? await stockOf(r.hospital_id) : {};
  // Exact group first, O- last.
  const usable = r.kind !== "blood" ? [] : donorsFor(r.blood_group!).filter((g) => stock[g]).reverse()
    .sort((a, b) => Number(b === r.blood_group) - Number(a === r.blood_group));
  return tr(
    <section className="panel">
      <h2>Find more donors</h2>
      {live && (waiting > 0 ? (
        <ActionForm action={alertMoreAction}>
          <input type="hidden" name="id" value={r.id} />
          <p>{waiting > CALL_AT_ONCE ? `More than ${CALL_AT_ONCE} suitable donors` : plural(waiting, "suitable donor")} in {r.city} {waiting === 1 ? "has" : "have"} not been alerted yet.</p>
          <button className="btn">Alert {waiting === 1 ? "this donor" : waiting > CALL_AT_ONCE ? `the next ${CALL_AT_ONCE}` : "them too"}</button>
        </ActionForm>
      ) : <p>Every suitable donor in {r.city} has been alerted.</p>)}
      {offers.length > 0 && (
        <>
          <h3>Donors who have this available</h3>
          <ul className="rows">{offers.map((o) => (
            <li key={o.id}>
              <Link className="grow" href={`/people/${o.donor_id}`}><strong>{o.item || KIND[o.kind].title}</strong><small>{o.name}, {o.city}</small></Link>
              <span className="num">{amount(o, o.quantity)}</span>
              {o.asked ? <span className="tag">Asked</span> : (
                <ActionForm action={askDonorAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <button className="btn btn-ghost btn-small" name="offer" value={o.id}>Ask<span className="sr"> {o.name}</span></button>
                </ActionForm>
              )}
            </li>
          ))}</ul>
        </>
      )}
      {usable.length > 0 ? (
        <ActionForm action={issueStockAction} className="inline">
          <input type="hidden" name="id" value={r.id} />
          <Select label="Use your stock" name="blood_group" defaultValue={usable[0]} options={usable.map((g): [string, string] => [g, `${g}, ${stock[g]} in stock`])} />
          <Field label="Units" name="units" type="number" min={1} max={r.units - r.units_filled} defaultValue={1} />
          <button className="btn btn-ghost">Issue units</button>
        </ActionForm>
      ) : r.kind === "blood" && <p className="muted">You have no compatible blood in stock. <Link href="/dashboard/stock#elsewhere">See what other hospitals hold</Link></p>}
    </section>
  );
}

async function Share({ r }: { r: FullRequest }) {
  const tr = await getSay();
  const t = await getT();
  const text = `${t(`${summary(r)} needed at ${r.hospital}, ${r.city}. ${dueText(r.needed_by)}. The hospital has confirmed this request:`)} ${siteUrl()}/requests/${r.id}`;
  return tr(
    <p><a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a></p>
  );
}
