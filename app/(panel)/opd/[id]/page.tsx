import Link from "next/link";
import { notFound } from "next/navigation";
import { callNextAction, closeDayAction, reopenDayAction, setPlaceAction, walkInAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Field } from "@/components/fields";
import { opdFacts, opdTitle } from "@/components/panels/opd";
import { requireUser } from "@/lib/auth";
import { addDays } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { plural, showDate } from "@/lib/format";
import { clock, isClosed, opdById, queueOf, type Appointment } from "@/lib/opd";

export const metadata = { title: "OPD queue" };

const DONE = { seen: "Seen", missed: "Did not come" } as Record<string, string>;

/** The screen a doctor's assistant keeps open. Other days can be looked at, but only today's queue moves. */
export default async function Queue({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const db = await getDb();
  const o = user.role === "hospital" && /^\d{1,9}$/.test(id) ? await opdById(db, Number(id)) : undefined;
  if (!o || o.hospital_id !== user.id) notFound();

  const now = clock(o.time_zone);
  const asked = (await searchParams).day;
  const day = typeof asked === "string" && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : now.day;
  const today = day === now.day;
  const queue = await queueOf(db, o.id, day);
  const closed = await isClosed(db, o.id, day);
  const current = queue.find((a) => a.status === "called");
  const waiting = queue.filter((a) => a.status === "booked");
  const done = queue.filter((a) => a.status === "seen" || a.status === "missed");

  return (
    <>
      {today && <AutoRefresh seconds={20} />}
      <div className="between">
        <div><h1>{opdTitle(o)}</h1><p className="lead">{opdFacts(o)}</p></div>
        <Link href={`/queue/${o.id}`} className="btn btn-ghost" target="_blank">Waiting-room screen</Link>
      </div>
      <nav className="row" aria-label="Day">
        <Link href={`/opd/${o.id}?day=${addDays(day, -1)}`}>Day before</Link>
        <strong>{today ? "Today" : showDate(day)}</strong>
        <Link href={`/opd/${o.id}?day=${addDays(day, 1)}`}>Day after</Link>
      </nav>

      {closed ? (
        <section className="panel">
          <p>This day is cancelled. Patients cannot book it.</p>
          {day >= now.day && <ActionForm action={reopenDayAction}><Hidden id={o.id} day={day} /><button className="btn btn-ghost">Reopen the day</button></ActionForm>}
        </section>
      ) : today && (
        <section className="panel">
          <h2>In the room</h2>
          {current ? (
            <>
              <p className="token"><small>Token</small><b>{current.token}</b></p>
              <p><strong>{current.patient_name}</strong>{current.phone && <>, <a href={`tel:${current.phone}`}>{current.phone}</a></>}</p>
              <div className="row"><Mark a={current} to="missed">Did not come</Mark><Mark a={current} to="booked">Back to waiting</Mark><AskDonors a={current} /></div>
            </>
          ) : <p>Nobody yet.</p>}
          <ActionForm action={callNextAction}>
            <input type="hidden" name="id" value={o.id} />
            <input type="hidden" name="in_room" value={current?.token ?? 0} />
            <button className="btn">{waiting.length ? `Call token ${waiting[0].token}` : current ? "Finish this patient" : "Call next"}</button>
          </ActionForm>
        </section>
      )}

      <section>
        <h2>{plural(waiting.length, "patient")} waiting</h2>
        {waiting.length ? (
          <ul className="rows">{waiting.map((a) => (
            <li key={a.id}>
              <b className="token-small">{a.token}</b>
              <span className="grow"><strong>{a.patient_name}</strong><small>{a.phone ? <a href={`tel:${a.phone}`}>{a.phone}</a> : "No phone"}{!a.user_id && ". Walk-in"}</small></span>
              {today && <Mark a={a} to="missed">Did not come</Mark>}
            </li>
          ))}</ul>
        ) : <p className="empty">Nobody is waiting.</p>}
      </section>

      {today && !closed && (
        <section className="panel">
          <h2>Add a walk-in</h2>
          <ActionForm action={walkInAction} className="inline">
            <input type="hidden" name="id" value={o.id} />
            <Field key={`n${queue.length}`} label="Patient name" name="patient_name" maxLength={120} autoComplete="off" />
            <Field key={`p${queue.length}`} label="Phone, if they have one" name="phone" type="tel" required={false} autoComplete="off" />
            <button className="btn btn-ghost">Give a token</button>
          </ActionForm>
        </section>
      )}

      {done.length > 0 && (
        <section>
          <h2>Done</h2>
          <ul className="rows">{done.map((a) => (
            <li key={a.id}>
              <b className="token-small">{a.token}</b>
              <span className="grow"><strong>{a.patient_name}</strong><small>{DONE[a.status]}</small></span>
              {today && a.status === "missed" ? <Mark a={a} to="booked">Came late, add back</Mark> : a.status === "seen" && <AskDonors a={a} />}
            </li>
          ))}</ul>
        </section>
      )}

      {!closed && day >= now.day && (
        <ActionForm action={closeDayAction} confirm={`Cancel the OPD on ${showDate(day)}? Everyone who booked is told.`}>
          <Hidden id={o.id} day={day} /><button className="link danger">Cancel {today ? "today" : "this day"}</button>
        </ActionForm>
      )}
    </>
  );
}

const Hidden = ({ id, day }: { id: number; day: string }) => <><input type="hidden" name="id" value={id} /><input type="hidden" name="day" value={day} /></>;

const Mark = ({ a, to, children }: { a: Appointment; to: string; children: string }) => (
  <ActionForm action={setPlaceAction}>
    <input type="hidden" name="id" value={a.id} />
    <button name="to" value={to} className="btn btn-ghost btn-small">{children}</button>
  </ActionForm>
);

/** The link from outpatients to donors: the doctor finds a need, and the hospital asks at once. */
const AskDonors = ({ a }: { a: Appointment }) => <Link href={`/requests/new?appointment=${a.id}`}>Ask donors for this patient</Link>;
