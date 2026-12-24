import Link from "next/link";
import { checkInAction, openOrganCardAction, stockAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { Field } from "@/components/fields";
import { GroupMark } from "@/components/Label";
import { LocalTime } from "@/components/LocalTime";
import { GROUPS } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { amount, isBloodKind, KIND, summary } from "@/lib/kinds";
import { donorsAt, hospitalStatus, requestsBy, stockOf } from "@/lib/queries";
import { findVisit, type DeskVisit, type User } from "@/lib/service";
import { LatestAlerts, RequestRows, Tiles } from "./shared";

/** A group with fewer units than this is marked low. */
const LOW = 5;
const MONTH = 30 * 86400_000;

export async function HospitalHome({ user, code }: { user: User; code?: string }) {
  const status = await hospitalStatus(user.id);
  if (status !== "verified") return (
    <>
      <h1>{user.name}</h1>
      <p className="empty">{status === "pending"
        ? "An admin is checking your licence number. Your desk opens as soon as they approve it."
        : "Your hospital could not be verified. Contact the Qatra team."}</p>
      <LatestAlerts userId={user.id} />
    </>
  );
  const pending = (await requestsBy("hospital_id", user.id)).filter((r) => r.status === "pending");
  const coming = await donorsAt(user.id, "pledged");
  const [n] = await (await getDb()).query<{ received: number }>(
    `select count(*)::int received from pledges p join requests r on r.id = p.request_id
     where r.hospital_id = $1 and p.status = 'donated' and p.closed_at >= $2`, [user.id, new Date(Date.now() - MONTH)]);
  const stock = await stockOf(user.id);
  const low = GROUPS.filter((g) => (stock[g] ?? 0) < LOW).length;
  const visit = code ? await findVisit(await getDb(), user.id, code) : undefined;

  return (
    <>
      <div className="between">
        <h1>{user.name}</h1>
        <Link href="/requests/new" className="btn">Ask for help</Link>
      </div>
      <Tiles items={[
        { label: "Requests to confirm", value: pending.length, href: "/dashboard/requests", alarm: pending.length > 0 },
        { label: "Donors on the way", value: coming.length, href: "/dashboard/donations" },
        { label: "Donations in 30 days", value: n.received, href: "/dashboard/donations" },
        { label: "Blood groups low", value: low, href: "/dashboard/stock", alarm: low > 0 },
      ]} />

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

      <section>
        <h2>To confirm</h2>
        {pending.length ? <RequestRows items={pending} showHospital={false} /> : <p className="empty">No family is waiting for you to confirm a request.</p>}
      </section>
      <LatestAlerts userId={user.id} />
    </>
  );
}

export async function HospitalRequests({ user }: { user: User }) {
  const items = await requestsBy("hospital_id", user.id);
  const pending = items.filter((r) => r.status === "pending");
  const open = items.filter((r) => r.status === "open");
  const past = items.filter((r) => r.status !== "pending" && r.status !== "open");
  return (
    <>
      <div className="between"><h1>Requests</h1><Link href="/requests/new" className="btn">Ask for help</Link></div>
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
  const coming = await donorsAt(user.id, "pledged");
  const received = await donorsAt(user.id, "donated");
  return (
    <>
      <h1>Donations</h1>
      <section>
        <h2>On the way</h2>
        {coming.length ? (
          <ul className="rows">{coming.map((p) => (
            <li key={p.id}>
              <Link className="grow" href={`/requests/${p.request_id}`}><strong>{p.name}</strong><small>{summary(p)}, for {p.patient_name}</small></Link>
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
  const stock = await stockOf(user.id);
  return (
    <section>
      <h1>Blood stock</h1>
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
