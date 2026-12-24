import Link from "next/link";
import { cancelBookingAction, removeOpdAction, saveOpdAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Checks, Field } from "@/components/fields";
import { getDb } from "@/lib/db";
import { showDate } from "@/lib/format";
import { count } from "@/lib/kinds";
import { clock, DAYS, expectedTime, opdsOf, placesOf, queueOf, showDays, type AppointmentStatus, type MyPlace, type Opd, type OpdRow } from "@/lib/opd";
import type { User } from "@/lib/service";

export const opdTitle = (o: Pick<Opd, "name" | "doctor">) => `${o.name}${o.doctor && `, ${o.doctor}`}`;
export const opdFacts = (o: Pick<OpdRow, "days" | "starts" | "ends" | "fee" | "currency">) =>
  `${showDays(o.days)}, ${o.starts} to ${o.ends}. ${o.fee ? `Fee ${o.currency} ${count(o.fee)}` : "No fee"}.`;

function OpdFields({ opd, currency }: { opd?: Opd; currency: string }) {
  return (
    <>
      <div className="grid2">
        <Field label="Department" name="name" maxLength={80} placeholder="Children" defaultValue={opd?.name} />
        <Field label="Doctor" name="doctor" maxLength={80} required={false} defaultValue={opd?.doctor} hint="Optional" />
        <Field label="Opens at" name="starts" type="time" defaultValue={opd?.starts ?? "09:00"} />
        <Field label="Closes at" name="ends" type="time" defaultValue={opd?.ends ?? "13:00"} />
        <Field label="Patients a day" name="capacity" type="number" min={1} max={500} defaultValue={opd?.capacity ?? 30} hint="Online booking stops at this number" />
        <Field label={`Fee in ${currency}`} name="fee" type="number" min={0} required={false} defaultValue={opd?.fee || undefined} hint="Leave empty if it is free" />
      </div>
      <Checks legend="Open on" name="days" options={[1, 2, 3, 4, 5, 6, 0].map((d) => [String(d), DAYS[d]])} checked={(opd?.days ?? [1, 2, 3, 4, 5]).map(String)} />
    </>
  );
}

export async function HospitalOpds({ user }: { user: User }) {
  const db = await getDb();
  const opds = await opdsOf(db, user.id);
  const [h] = await db.query<{ currency: string; time_zone: string }>(`select currency, time_zone from hospitals where user_id = $1`, [user.id]);
  const now = clock(h.time_zone);
  const queues = await Promise.all(opds.map((o) => queueOf(db, o.id, now.day)));
  return (
    <>
      <section>
        <div className="between"><h1>OPD</h1><a href="/export/appointments" className="btn btn-ghost" download>Download as a spreadsheet</a></div>
        <p className="lead">Your outpatient departments. Patients find them on your <Link href={`/hospitals/${user.id}`}>public page</Link>, book a day and get a token number.</p>
        {opds.length ? (
          <ul className="rows">{opds.map((o, i) => (
            <li key={o.id}>
              <span className="grow"><strong>{opdTitle(o)}</strong><small>{opdFacts(o)}</small></span>
              <span className="num">{queues[i].filter((a) => a.status === "booked").length} waiting today</span>
              <Link href={`/opd/${o.id}`} className="btn btn-small">Open the queue</Link>
              <details className="wide">
                <summary>Change or close</summary>
                <ActionForm action={saveOpdAction} className="stack">
                  <input type="hidden" name="id" value={o.id} />
                  <OpdFields opd={o} currency={h.currency} />
                  <button className="btn btn-ghost">Save changes</button>
                </ActionForm>
                <ActionForm action={removeOpdAction} confirm={`Close ${o.name} for good? Every booking is cancelled and the patients are told.`}>
                  <input type="hidden" name="id" value={o.id} />
                  <button className="link danger">Close this OPD for good</button>
                </ActionForm>
              </details>
            </li>
          ))}</ul>
        ) : <p className="empty">You have no OPD yet. Add your first one below.</p>}
      </section>
      <section className="panel">
        <h2>Add an OPD</h2>
        <p className="muted">It is {now.time} at your hospital ({h.time_zone.replaceAll("_", " ")}). If that is wrong, change the time zone on your <Link href="/profile">profile</Link>.</p>
        <ActionForm action={saveOpdAction} className="stack">
          <div key={opds.length} className="stack-in"><OpdFields currency={h.currency} /></div>
          <button className="btn">Add OPD</button>
        </ActionForm>
      </section>
    </>
  );
}

const PLACE: Record<AppointmentStatus, string> = { booked: "Booked", called: "Go in now", seen: "Seen", missed: "Missed", cancelled: "Cancelled" };

export async function MyAppointments({ user }: { user: User }) {
  const places = await placesOf(await getDb(), user.id);
  const upcoming = places.filter((p) => (p.status === "booked" || p.status === "called") && p.day >= clock(p.time_zone).day).reverse();
  const past = places.filter((p) => !upcoming.includes(p));
  return (
    <>
      <section>
        <div className="between"><h1>OPD appointments</h1><Link href="/hospitals" className="btn">Book an appointment</Link></div>
        {upcoming.length > 0 && <AutoRefresh seconds={30} />}
        {upcoming.length ? <div className="board">{upcoming.map((p) => <Place key={p.place_id} p={p} />)}</div>
          : <p className="empty">You have no appointment. Find a hospital or clinic and book a day.</p>}
      </section>
      {past.length > 0 && (
        <section>
          <h2>Earlier</h2>
          <ul className="rows">{past.map((p) => (
            <li key={p.place_id}><span className="grow"><strong>{p.patient_name}</strong><small>{p.name}, {p.hospital}. {showDate(p.day)}</small></span><span className="tag">{p.status === "booked" || p.status === "called" ? "Passed" : PLACE[p.status]}</span></li>
          ))}</ul>
        </section>
      )}
    </>
  );
}

function Place({ p }: { p: MyPlace }) {
  const now = clock(p.time_zone);
  const today = p.day === now.day;
  const at = expectedTime(p, p.token);
  return (
    <article className="panel">
      <div className="between"><strong>{p.patient_name}</strong><span className={p.status === "called" ? "urgency critical" : ""}>{today && p.status === "booked" ? "Today" : PLACE[p.status]}</span></div>
      <p className="token"><small>Token</small><b>{p.token}</b></p>
      <p><strong>{opdTitle(p)}</strong><br />{p.hospital}, {p.city}<br />{showDate(p.day)}, {today && at <= now.time ? "come as soon as you can" : `come by about ${at}`}</p>
      {!p.open && <p className="msg-error">This place is not taking patients on Qatra right now. Call before you go.</p>}
      {today && p.status === "booked" && <p className="muted">{p.serving ? `Now seeing token ${p.serving}. ` : ""}{p.ahead === 0 ? "You are next." : `${p.ahead} waiting ahead of you.`}</p>}
      <div className="row">
        {p.open && <Link href={`/queue/${p.opd_id}`}>See the queue</Link>}
        {p.status === "booked" && (
          <ActionForm action={cancelBookingAction} confirm="Cancel this place? Your token goes back and cannot be kept.">
            <input type="hidden" name="id" value={p.place_id} />
            <button className="link danger">Cancel</button>
          </ActionForm>
        )}
      </div>
    </article>
  );
}
