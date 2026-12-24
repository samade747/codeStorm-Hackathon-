import Link from "next/link";
import { availabilityAction, checkInAction, openOrganCardAction, organCardAction, reviewHospitalAction, stockAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Checks, Field } from "@/components/fields";
import { GroupMark, RequestLabel, RowMark } from "@/components/Label";
import { LocalTime } from "@/components/LocalTime";
import { requireUser } from "@/lib/auth";
import { eligibility, GROUPS, today, todayAtLatest, type Group } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { dueText, plural, showDate, URGENCY } from "@/lib/format";
import { amount, count, isBloodKind, KIND, ORGANS, summary, type Kind } from "@/lib/kinds";
import { mailOn } from "@/lib/mail";
import { countryName } from "@/lib/places";
import { openRequests, requestsBy, stockOf, suits, type OwnRequest } from "@/lib/queries";
import { asBloodDonor, findVisit, type DeskVisit, type Donor, type OrganCard, type User } from "@/lib/service";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const user = await requireUser();
  const { code } = await searchParams;
  switch (user.role) {
    case "donor": return <DonorHome user={user} />;
    case "requester": return <FamilyHome user={user} />;
    case "hospital": return <HospitalHome user={user} code={typeof code === "string" ? code : undefined} />;
    case "admin": return <AdminHome />;
  }
}

const STATUS = { pending: "To confirm", open: "Open", fulfilled: "Secured", rejected: "Not confirmed", cancelled: "Closed" };

function RequestRows({ items, showHospital = true }: { items: OwnRequest[]; showHospital?: boolean }) {
  return (
    <ul className="rows">
      {items.map((r) => (
        <li key={r.id}>
          <RowMark r={r} />
          <Link href={`/requests/${r.id}`} className="grow"><strong>{r.patient_name}</strong><small>{summary(r)}{showHospital && `, ${r.hospital}`}. {dueText(r.needed_by)}</small></Link>
          <span className={`urgency ${r.urgency}`}>{URGENCY[r.urgency]}</span>
          {r.kind !== "organ" && <span className="num">{count(r.units_filled)} of {amount(r, r.units)}</span>}
          <span className="tag">{STATUS[r.status]}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Donor ----------

type Offer = {
  request_id: number; code: string; status: string; quantity: number; closed_at: Date;
  kind: Kind; item: string; currency: string; blood_group: Group | null; hospital: string;
};

async function DonorHome({ user }: { user: User }) {
  const db = await getDb();
  const [d] = await db.query<Donor>(`select * from donors where user_id = $1`, [user.id]);
  const [card] = await db.query<OrganCard>(`select * from organ_cards where user_id = $1`, [user.id]);
  const offers = await db.query<Offer>(
    `select p.request_id, p.code, p.status, p.quantity, p.closed_at, r.kind, r.item, r.currency, r.blood_group, h.name hospital
     from pledges p join requests r on r.id = p.request_id join users h on h.id = r.hospital_id
     where p.donor_id = $1 and p.status in ('pledged','donated') order by p.id desc`, [user.id]);
  const active = offers.filter((o) => o.status === "pledged");
  const history = offers.filter((o) => o.status === "donated");
  const own = await requestsBy("requester_id", user.id);

  const blood = d.gives.some(isBloodKind) ? asBloodDonor(d) : null;
  const e = blood && eligibility(blood);
  const resting = e && !e.ok;
  const skip = new Set([...active.map((o) => o.request_id), ...own.map((r) => r.id)]);
  const near = (r: { city: string }) => Number(r.city.toLowerCase() === user.city.toLowerCase());
  const matches = (await openRequests(user.country))
    .filter((r) => d.gives.includes(r.kind) && !skip.has(r.id) && r.units_filled + r.pledged < r.units
      && (!isBloodKind(r.kind) || (blood && suits(r, blood.blood_group) && eligibility(blood, r.kind).ok)))
    .sort((a, b) => near(b) - near(a));

  const [title, lead] =
    active.length ? ["You are expected.", "Show your code when you arrive."]
    : !d.available ? ["Alerts are paused.", "Turn alerts on when you are free to help again."]
    : resting ? ["Rest first, and thank you.", `${e.reason}${e.nextDate ? ` You can give blood from ${showDate(e.nextDate)}.` : ""}`]
    : ["You are ready to give.", `We alert you when a patient in ${user.city} needs what you give.`];

  return (
    <>
      <section className="donor-head">
        {blood && <GroupMark group={blood.blood_group} size="lg" />}
        <div>
          <h1>{title}</h1>
          <p className="lead">{lead}</p>
          {active.map((o) => (
            <Link key={o.code} href={`/requests/${o.request_id}`} className="btn">{o.code}: {!isBloodKind(o.kind) && `${amount(o, o.quantity)}, `}{o.hospital}</Link>
          ))}
          <ActionForm action={availabilityAction}>
            <button name="available" value={d.available ? "0" : "1"} className="btn btn-ghost">{d.available ? "Pause alerts" : "Turn alerts on"}</button>
          </ActionForm>
          <Link href="/profile">Change what you give</Link>
        </div>
      </section>

      <section>
        <h2>Patients you can help</h2>
        {matches.length
          ? <div className="board">{matches.map((r) => <RequestLabel key={r.id} r={r} exact={!!blood && r.blood_group === blood.blood_group} />)}</div>
          : <p className="empty">Nothing you can give is needed right now.</p>}
      </section>

      <section className="split">
        <div>
          <h2>Your donations</h2>
          {history.length ? (
            <ul className="rows">{history.map((o) => (
              <li key={o.code}>
                <Link className="grow" href={`/requests/${o.request_id}`}><strong>{summary(o)}</strong><small>{o.hospital}, <LocalTime at={new Date(o.closed_at).toISOString()} /></small></Link>
                <span className="num">{amount(o, o.quantity)}</span>
              </li>
            ))}</ul>
          ) : <p className="empty">Donations that a hospital records appear here.</p>}
          <h2>Your requests</h2>
          {own.length > 0 && <RequestRows items={own} />}
          <p><Link href="/requests/new" className="btn btn-ghost">Ask for help</Link></p>
        </div>
        <OrganCardPanel card={card} />
      </section>
    </>
  );
}

function OrganCardPanel({ card }: { card?: OrganCard }) {
  return (
    <section className="panel">
      <h2>Organ donor card</h2>
      {card && <p><strong className="card-code">{card.code}</strong><br />{card.organs.join(", ")}. Family contact: {card.kin_name}.</p>}
      <p className="muted">This records your wish. It is not legal consent: also register with your country's official organ donor scheme and tell your family. You can remove it at any time, and we tell you whenever a hospital opens it.</p>
      <details>
        <summary>{card ? "Change your card" : "Set up a card"}</summary>
        <ActionForm action={organCardAction} className="stack">
          <Checks legend="After my death I wish to donate" name="organs" options={ORGANS.map((o) => [o, o])} checked={card?.organs} />
          <Field label="Family member to call" name="kin_name" defaultValue={card?.kin_name} />
          <Field label="Their phone" name="kin_phone" type="tel" defaultValue={card?.kin_phone} />
          <label className="check"><input type="checkbox" name="adult" required defaultChecked={!!card} /><span>I am 18 or older and I have told my family.</span></label>
          <button className="btn btn-ghost">{card ? "Save changes" : "Create my card"}</button>
        </ActionForm>
      </details>
      {card && (
        <ActionForm action={organCardAction} confirm="Remove your organ donor card?">
          <button className="link danger" name="remove" value="1">Remove my card</button>
        </ActionForm>
      )}
    </section>
  );
}

// ---------- Patient or family ----------

async function FamilyHome({ user }: { user: User }) {
  const items = await requestsBy("requester_id", user.id);
  return (
    <section>
      <div className="between"><h1>Your requests</h1><Link href="/requests/new" className="btn">Ask for help</Link></div>
      {items.length ? <RequestRows items={items} />
        : <p className="empty">You have not asked for anything yet. Have the patient&apos;s hospital, blood group and the amount needed ready.</p>}
    </section>
  );
}

// ---------- Hospital ----------

const LOW = 5;

async function HospitalHome({ user, code }: { user: User; code?: string }) {
  const db = await getDb();
  const [h] = await db.query<{ status: string }>(`select status from hospitals where user_id = $1`, [user.id]);
  if (h.status !== "verified") return (
    <div className="medium">
      <h1>{user.name}</h1>
      <p className="empty">{h.status === "pending"
        ? "An admin is checking your licence number. Your desk opens as soon as they approve it."
        : "Your hospital could not be verified. Contact the Qatra team."}</p>
    </div>
  );
  const items = await requestsBy("hospital_id", user.id);
  const stock = await stockOf(user.id);
  const visit = code ? await findVisit(db, user.id, code) : undefined;
  const pending = items.filter((r) => r.status === "pending");
  const open = items.filter((r) => r.status === "open");
  const past = items.filter((r) => r.status !== "pending" && r.status !== "open");

  return (
    <>
      <div className="between">
        <div><h1>{user.name}</h1><p className="lead">{pending.length} to confirm, {open.length} open.</p></div>
        <Link href="/requests/new" className="btn">Ask for help</Link>
      </div>

      <section className="panel">
        <h2>Donor at the desk</h2>
        <form method="get" className="inline">
          <fieldset>
            <Field key={code} label="Donor code" name="code" className="code-input" maxLength={8} autoComplete="off" autoCapitalize="characters" defaultValue={code} />
            <button className="btn">Find donor</button>
          </fieldset>
        </form>
        {code && <Desk key={code} code={code} visit={visit} />}
        <details>
          <summary>Open an organ donor card</summary>
          <p className="muted">Only when the transplant process needs it. The card holder&apos;s account is told that you opened it.</p>
          <ActionForm action={openOrganCardAction} className="inline">
            <Field label="Card code" name="code" className="code-input" maxLength={8} autoComplete="off" autoCapitalize="characters" />
            <button className="btn btn-ghost">Open card</button>
          </ActionForm>
        </details>
      </section>

      {pending.length > 0 && <section><h2>To confirm</h2><RequestRows items={pending} showHospital={false} /></section>}
      <section>
        <h2>Open requests</h2>
        {open.length ? <RequestRows items={open} showHospital={false} /> : <p className="empty">No open requests.</p>}
      </section>

      <section>
        <h2>Your blood stock</h2>
        <p className="muted">Units of red cells. Groups below {LOW} are marked low.</p>
        <div className="stock">
          {GROUPS.map((g) => {
            const units = stock[g] ?? 0;
            return (
              <div key={g} className={units < LOW ? "cell low" : "cell"}>
                <GroupMark group={g} size="sm" />
                <b>{units}{units < LOW && <small> low</small>}</b>
                <ActionForm action={stockAction}>
                  <input type="hidden" name="blood_group" value={g} />
                  <input key={units} name="units" type="number" min={0} max={9999} required defaultValue={units} aria-label={`${g} units`} />
                  <button className="btn btn-ghost btn-small">Set</button>
                </ActionForm>
              </div>
            );
          })}
        </div>
      </section>
      {past.length > 0 && <section><h2>Finished</h2><RequestRows items={past} showHospital={false} /></section>}
    </>
  );
}

/** Stays mounted after recording, so that staff see the confirmation. */
function Desk({ code, visit }: { code: string; visit?: DeskVisit }) {
  const goods = visit && !isBloodKind(visit.kind);
  return (
    <ActionForm action={checkInAction}>
      {visit ? (
        <>
          <input type="hidden" name="code" value={visit.code} />
          <p><strong>{visit.name}</strong>, <a href={`tel:${visit.phone}`}>{visit.phone}</a><br />
            {goods ? `Offered ${amount(visit, visit.quantity)}: ${summary(visit)}.` : `Giving ${visit.kind}. Registered group ${visit.blood_group}.`} For {visit.patient_name}.</p>
          {goods && <Field label={visit.kind === "funds" ? `${visit.currency} received` : `${KIND[visit.kind].quantity} received`} name="received" type="number" min={1} max={visit.quantity} defaultValue={visit.quantity} />}
          <div className="row">
            <button className="btn" name="outcome" value="donated">Record donation</button>
            <button className="btn btn-ghost" name="outcome" value="deferred">Could not accept it</button>
          </div>
        </>
      ) : <p>No donor is waiting under the code {code.toUpperCase()}.</p>}
    </ActionForm>
  );
}

// ---------- Admin ----------

async function AdminHome() {
  const db = await getDb();
  const hospitals = await db.query<{ id: number; name: string; country: string; city: string; phone: string; address: string; license_no: string; status: string; email: string; confirmed: boolean }>(
    `select u.id, u.name, u.country, u.city, u.phone, h.address, h.license_no, h.status, u.email, u.email_confirmed_at is not null confirmed from hospitals h join users u on u.id = h.user_id
     order by (h.status = 'pending') desc, u.name`);
  const [n] = await db.query<{ donors: number; donated: number; open: number }>(
    `select (select count(*) from donors)::int donors,
            (select count(*) from pledges where status = 'donated')::int donated,
            (select count(*) from requests where status = 'open' and kind <> 'organ' and needed_by >= $1)::int open`, [todayAtLatest()]);
  const activity = await db.query<{ id: number; at: Date; name: string; actor_id: number; action: string }>(
    `select a.id, a.at, a.actor_id, a.action, u.name from activity a join users u on u.id = a.actor_id order by a.id desc limit 50`);
  return (
    <>
    <section>
      <h1>Hospitals</h1>
      <p className="lead">{plural(n.donors, "donor")}, {plural(n.open, "open request")}, {plural(n.donated, "recorded donation")}.</p>
      <ul className="rows">
        {hospitals.map((h) => (
          <li key={h.id}>
            <span className="grow"><strong>{h.name}</strong><small>{h.address}, {h.city}, {countryName(h.country)}. Licence {h.license_no}. {h.phone}, {h.email}{mailOn() && !h.confirmed && " (email not confirmed)"}</small></span>
            {h.status === "pending" ? (
              <ActionForm action={reviewHospitalAction} className="row">
                <input type="hidden" name="id" value={h.id} />
                <button className="btn btn-small" name="decision" value="approve">Approve</button>
                <button className="btn btn-ghost btn-small" name="decision" value="reject">Reject</button>
              </ActionForm>
            ) : (
              <ActionForm action={reviewHospitalAction} className="row" confirm={h.status === "verified" ? `Suspend ${h.name}? Its requests will be hidden.` : undefined}>
                <input type="hidden" name="id" value={h.id} />
                <span className="tag">{h.status === "verified" ? "Verified" : "Not verified"}</span>
                <button className="btn btn-ghost btn-small" name="decision" value={h.status === "verified" ? "reject" : "approve"}>{h.status === "verified" ? "Suspend" : "Approve"}</button>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
      {hospitals.length === 0 && <p className="empty">No hospital has signed up yet. New ones wait here for your approval.</p>}
    </section>
    <section>
      <h2>Recent activity</h2>
      {activity.length === 0 && <p className="empty">Confirmations, donations and stock changes appear here.</p>}
      <ul className="rows">
        {activity.map((a) => (
          <li key={a.id}><span className="grow"><strong>{a.name}</strong><small>Account {a.actor_id} {a.action}</small></span><LocalTime at={new Date(a.at).toISOString()} /></li>
        ))}
      </ul>
    </section>
    </>
  );
}
