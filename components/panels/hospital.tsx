import { getSay } from "@/lib/i18n/server";
import Link from "next/link";
import { addStaffAction, checkInAction, openOrganCardAction, removeStaffAction, staffPasswordAction, stockAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { GroupMark } from "@/components/Label";
import { LocalTime } from "@/components/LocalTime";
import { GROUPS } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { clock } from "@/lib/opd";
import { showDate, showVisit } from "@/lib/format";
import { amount, isBloodKind, KIND, summary } from "@/lib/kinds";
import { activityOf, donorsAt, hospitalStatus, requestsBy, staffOf, stockElsewhere, stockOf } from "@/lib/queries";
import { mailOn } from "@/lib/mail";
import type { SessionUser } from "@/lib/auth";
import { findVisit, visitFinished, type DeskVisit, type User } from "@/lib/service";
import { ActivityRows, LatestAlerts, RequestRows, Tiles } from "./shared";

/** A group with fewer units than this is marked low. */
const LOW = 5;
const MONTH = 30 * 86400_000;

export async function HospitalHome({ user, code }: { user: SessionUser; code?: string }) {
  const tr = await getSay();
  const status = await hospitalStatus(user.id);
  if (status !== "verified") return tr(
    <>
      <h1>{user.name}</h1>
      <p className="empty">{status === "pending"
        ? `${mailOn() && !user.confirmed ? "First open the link we emailed you. Then an" : "An"} admin checks your licence number. Your desk opens as soon as they approve it.`
        : "We could not verify you. Contact the Qatra team."}</p>
      <LatestAlerts userId={user.id} />
    </>
  );
  const pending = (await requestsBy("hospital_id", user.id)).filter((r) => r.status === "pending");
  const coming = await donorsAt(user.id, "pledged");
  const [n] = await (await getDb()).query<{ received: number }>(
    `select count(*)::int received from pledges p join requests r on r.id = p.request_id
     where r.hospital_id = $1 and p.status = 'donated' and p.closed_at >= $2`, [user.id, new Date(Date.now() - MONTH)]);
  const stock = await stockOf(user.id);
  const counted = GROUPS.filter((g) => stock[g] !== undefined);
  const low = counted.filter((g) => stock[g]! < LOW).length;
  const [opd] = await (await getDb()).query<{ day_zone: string; opds: number }>(
    `select h.time_zone day_zone, (select count(*) from opds o where o.hospital_id = h.user_id and o.active)::int opds from hospitals h where h.user_id = $1`, [user.id]);
  const [{ waiting }] = await (await getDb()).query<{ waiting: number }>(
    `select count(*)::int waiting from appointments a join opds o on o.id = a.opd_id where o.hospital_id = $1 and a.day = $2 and a.status = 'booked'`, [user.id, clock(opd.day_zone).day]);
  const visit = code ? await findVisit(await getDb(), user.id, code) : undefined;
  const finished = !!code && !visit && (await visitFinished(await getDb(), user.id, code));

  return tr(
    <>
      <div className="between">
        <h1>{user.name}</h1>
        <Link href="/requests/new" className="btn">Ask for help</Link>
      </div>
      <Tiles items={[
        opd.opds ? { label: "Patients waiting today", value: waiting, href: "/dashboard/opd" } : { label: "Doctors and OPD", value: "Set up", href: "/dashboard/opd" },
        { label: "Requests to confirm", value: pending.length, href: "/dashboard/requests", alarm: pending.length > 0 },
        { label: "Donors on the way", value: coming.length, href: "/dashboard/donations" },
        { label: "Donations in 30 days", value: n.received, href: "/dashboard/donations" },
        { label: "Blood groups low", value: counted.length ? low : "Not set", href: "/dashboard/stock", alarm: low > 0 },
      ]} />

      <section className="panel">
        <h2>Donor at the desk</h2>
        <form method="get" className="inline">
          <fieldset>
            <Field key={finished ? "" : code} label="Donor code" name="code" className="code-input" maxLength={8} autoComplete="off" autoCapitalize="characters" defaultValue={finished ? "" : code} />
            <button className="btn">Find donor</button>
          </fieldset>
        </form>
        {code && <Desk key={code} code={code} visit={visit} finished={finished} />}
        <details>
          <summary>Open an organ donor card</summary>
          <p className="muted">Only when the transplant process needs it. The card holder&apos;s account is told that you opened it.</p>
          <ActionForm action={openOrganCardAction} className="inline">
            <Field label="Card code" name="code" className="code-input" maxLength={8} autoComplete="off" autoCapitalize="characters" />
            <button className="btn btn-ghost">Open card</button>
          </ActionForm>
        </details>
      </section>

      <section>
        <h2>To confirm</h2>
        {pending.length ? <RequestRows items={pending} showHospital={false} /> : <p className="empty">No family is waiting for you to confirm a request.</p>}
      </section>
      <LatestAlerts userId={user.id} />
    </>
  );
}

export async function HospitalRequests({ user }: { user: User }) {
  const tr = await getSay();
  const items = await requestsBy("hospital_id", user.id);
  const pending = items.filter((r) => r.status === "pending");
  const open = items.filter((r) => r.status === "open");
  const past = items.filter((r) => r.status !== "pending" && r.status !== "open");
  return tr(
    <>
      <div className="between">
        <h1>Requests</h1>
        <div className="row"><a href="/export/requests" className="btn btn-ghost" download>Download as a spreadsheet</a><Link href="/requests/new" className="btn">Ask for help</Link></div>
      </div>
      {pending.length > 0 && <section><h2>To confirm</h2><RequestRows items={pending} showHospital={false} /></section>}
      <section>
        <h2>Open</h2>
        {open.length ? <RequestRows items={open} showHospital={false} /> : <p className="empty">No open requests.</p>}
      </section>
      {past.length > 0 && <section><h2>Finished</h2><RequestRows items={past} showHospital={false} /></section>}
    </>
  );
}

export async function HospitalDonations({ user }: { user: User }) {
  const tr = await getSay();
  const coming = await donorsAt(user.id, "pledged");
  const received = await donorsAt(user.id, "donated");
  return tr(
    <>
      <div className="between"><h1>Donations</h1><a href="/export/donations" className="btn btn-ghost" download>Download as a spreadsheet</a></div>
      <section>
        <h2>On the way</h2>
        {coming.length ? (
          <ul className="rows">{coming.map((p) => (
            <li key={p.id}>
              <Link className="grow" href={`/requests/${p.request_id}`}><strong>{p.name}</strong><small>{showVisit(p)}. {summary(p)}, for {p.patient_name}</small></Link>
              <a href={`tel:${p.phone}`}>{p.phone}</a>
              <span className="num">{amount(p, p.quantity)}</span>
            </li>
          ))}</ul>
        ) : <p className="empty">No donor is on the way.</p>}
      </section>
      <section>
        <h2>Received</h2>
        {received.length ? (
          <ul className="rows">{received.map((p) => (
            <li key={p.id}>
              <Link className="grow" href={`/requests/${p.request_id}`}><strong>{p.name}</strong><small>{summary(p)}, for {p.patient_name}. <LocalTime at={new Date(p.closed_at!).toISOString()} /></small></Link>
              <span className="num">{amount(p, p.quantity)}</span>
            </li>
          ))}</ul>
        ) : <p className="empty">Donations you record at the desk appear here.</p>}
      </section>
    </>
  );
}

export async function HospitalStock({ user }: { user: User }) {
  const tr = await getSay();
  const stock = await stockOf(user.id);
  const others = await stockElsewhere(user);
  return tr(
    <>
    <section>
      <h1>Blood stock</h1>
      <p className="muted">Units of red cells. Groups below {LOW} are marked low. Other verified hospitals in your country can see these numbers.</p>
      <div className="stock">
        {GROUPS.map((g) => {
          const units = stock[g];
          return (
            <div key={g} className={units !== undefined && units < LOW ? "cell low" : "cell"}>
              <GroupMark group={g} size="sm" />
              <b>{units ?? <small>Not set</small>}{units !== undefined && units < LOW && <small> low</small>}</b>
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
    <section id="elsewhere">
      <h2>Blood at other hospitals</h2>
      {others.length ? (
        <ul className="rows">{others.map((h) => (
          <li key={h.id}>
            <span className="grow"><strong>{h.name}</strong><small>{h.city}, <a href={`tel:${h.phone}`}>{h.phone}</a></small></span>
            <span className="held">{GROUPS.filter((g) => h.stock[g]).map((g) => <span key={g}><GroupMark group={g} size="sm" /><b className="num">{h.stock[g]}</b></span>)}</span>
          </li>
        ))}</ul>
      ) : <p className="empty">No other verified hospital in your country has listed blood in stock yet.</p>}
      <p className="muted">Call the hospital to arrange a transfer. Qatra does not reserve or move blood.</p>
    </section>
    </>
  );
}

export async function HospitalActivity({ user }: { user: User }) {
  const tr = await getSay();
  const items = await activityOf(user.id);
  return tr(
    <section>
      <h1>Activity</h1>
      <p className="lead">Who did what at your hospital.</p>
      {items.length ? <ActivityRows items={items} /> : <p className="empty">Confirmations, donations and stock changes appear here.</p>}
    </section>
  );
}

export async function HospitalStaff({ user }: { user: User }) {
  const tr = await getSay();
  const staff = await staffOf(user.id);
  return tr(
    <>
      <section>
        <h1>Staff</h1>
        <p className="lead">Give each person their own login, so the activity list shows who did what. Staff can do everything except change this account or the staff list.</p>
        {staff.length ? (
          <ul className="rows">{staff.map((s) => (
            <li key={s.id}>
              <span className="grow"><strong>{s.name}</strong><small>{s.email}, added {showDate(s.joined)}</small></span>
              <details>
                <summary>New password</summary>
                <p className="muted">This also turns off their second login step, in case they lost their phone.</p>
                <ActionForm action={staffPasswordAction} className="inline">
                  <input type="hidden" name="id" value={s.id} />
                  <Field label={`New password for ${s.name}`} name="password" type="password" minLength={8} autoComplete="new-password" />
                  <button className="btn btn-ghost">Save</button>
                </ActionForm>
              </details>
              <ActionForm action={removeStaffAction} confirm={`Remove ${s.name}? They are logged out at once.`}>
                <input type="hidden" name="id" value={s.id} />
                <button className="link danger">Remove</button>
              </ActionForm>
            </li>
          ))}</ul>
        ) : <p className="empty">You have not added anyone yet.</p>}
      </section>
      <section className="panel">
        <h2>Add a staff member</h2>
        <ActionForm action={addStaffAction} className="stack">
          <div className="grid2" key={staff.length}>
            <Field label="Full name" name="name" autoComplete="off" />
            <Field label="Work email" name="email" type="email" autoComplete="off" hint="They log in with this" />
            <Field label="First password" name="password" type="password" minLength={8} autoComplete="new-password" hint="At least 8 characters. They can change it later" />
          </div>
          <button className="btn">Add to staff</button>
        </ActionForm>
      </section>
    </>
  );
}

/** Stays mounted after recording, so that staff see the confirmation. */
async function Desk({ code, visit, finished }: { code: string; visit?: DeskVisit; finished: boolean }) {
  const tr = await getSay();
  const goods = visit && !isBloodKind(visit.kind);
  return tr(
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
      ) : <p>{finished ? "This visit is finished. Type the next donor's code above." : `No donor is waiting under the code ${code.toUpperCase()}. Check it with the donor.`}</p>}
    </ActionForm>
  );
}
