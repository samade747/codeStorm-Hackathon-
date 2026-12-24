import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bookForPatientAction, callNextAction, cancelForPatientAction, closeDayAction, reopenDayAction, setPlaceAction, walkInAction } from "@/app/actions";
import { ActionForm } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Field, Select } from "@/components/fields";
import { opdFacts, opdTitle } from "@/components/panels/opd";
import { TimePicker } from "@/components/TimePicker";
import { requireUser } from "@/lib/auth";
import { addDays } from "@/lib/blood";
import { getDb } from "@/lib/db";
import { DAYS, plural, showDate } from "@/lib/format";
import { clock, isClosed, openDays, openTimes, opdById, queueOf, type Appointment, type OpdRow } from "@/lib/opd";

export const generateMetadata = titled("Queue");

const DONE = { seen: "Seen", missed: "Did not come" } as Record<string, string>;

/** The screen a doctor's assistant keeps open. Other days can be looked at, but only today's queue moves. */
export default async function Queue({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ day?: string; from?: string }> }) {
  const tr = await getSay();
  const user = await requireUser();
  const { id } = await params;
  const db = await getDb();
  const o = user.role === "hospital" && /^\d{1,9}$/.test(id) ? await opdById(db, Number(id)) : undefined;
  if (!o || o.hospital_id !== user.id) notFound();

  const now = clock(o.time_zone);
  const { day: asked, from } = await searchParams;
  const day = typeof asked === "string" && /^\d{4}-\d{2}-\d{2}$/.test(asked) && !Number.isNaN(Date.parse(asked)) ? asked : now.day;
  const today = day === now.day;
  const queue = await queueOf(db, o.id, day);
  const closed = await isClosed(db, o.id, day);
  const current = queue.find((a) => a.status === "called");
  const waiting = queue.filter((a) => a.status === "booked");
  const done = queue.filter((a) => a.status === "seen" || a.status === "missed");

  return tr(
    <>
      {today && <AutoRefresh seconds={20} />}
      <div className="between">
        <div><h1>{o.slot_minutes ? `${o.doctor}, ${o.name}` : opdTitle(o)}</h1><p className="lead">{opdFacts(o)}</p></div>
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
              <p><strong>{current.patient_name}</strong>{current.minutes > 0 && ` at ${current.due}`}{current.phone && <>, <a href={`tel:${current.phone}`}>{current.phone}</a></>}</p>
              <div className="row"><Mark a={current} to="missed">Did not come</Mark><Mark a={current} to="booked">Back to waiting</Mark><AskDonors a={current} /><FollowUp a={current} /></div>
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
        <h2>{plural(waiting.length, "patient")} {today ? "waiting" : "booked"}</h2>
        {waiting.length ? (
          <ul className="rows">{waiting.map((a) => (
            <li key={a.id}>
              <b className="token-small">{a.token}</b>
              <span className="grow"><strong>{a.minutes > 0 && `${a.due} `}{a.patient_name}</strong><small>{a.phone ? <a href={`tel:${a.phone}`}>{a.phone}</a> : "No phone"}{!a.user_id && ". No Qatra account"}</small></span>
              {today ? <Mark a={a} to="missed">Did not come</Mark> : day > now.day && (
                <ActionForm action={cancelForPatientAction} confirm={`Cancel the booking for ${a.patient_name}?${a.user_id ? " They are told." : " They have no account, so please call them."}`}>
                  <input type="hidden" name="id" value={a.id} /><button className="link danger">Cancel booking</button>
                </ActionForm>
              )}
            </li>
          ))}</ul>
        ) : <p className="empty">{today ? "Nobody is waiting." : "Nobody is booked."}</p>}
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

      <BookFor o={o} from={from} day={day} bookings={queue.length} />

      {done.length > 0 && (
        <section>
          <h2>Done</h2>
          <ul className="rows">{done.map((a) => (
            <li key={a.id}>
              <b className="token-small">{a.token}</b>
              <span className="grow"><strong>{a.patient_name}</strong><small>{DONE[a.status]}</small></span>
              {today && a.status === "missed" ? <Mark a={a} to="booked">Came late, add back</Mark> : a.status === "seen" && <><AskDonors a={a} /><FollowUp a={a} /></>}
            </li>
          ))}</ul>
        </section>
      )}

      {!closed && day >= now.day && (
        <ActionForm action={closeDayAction} confirm={`Cancel ${showDate(day)}? Everyone who booked is told.`}>
          <Hidden id={o.id} day={day} /><button className="link danger">Cancel {today ? "today" : "this day"}</button>
        </ActionForm>
      )}
    </>
  );
}

/** For someone on the phone, or a patient the doctor wants to see again. */
async function BookFor({ o, from, day, bookings }: { o: OpdRow; from?: string; day: string; bookings: number }) {
  const tr = await getSay();
  const db = await getDb();
  const [again] = typeof from === "string" && /^\d{1,9}$/.test(from) ? await db.query<{ id: number; patient_name: string; user_id: number | null }>(
    `select a.id, a.patient_name, a.user_id from appointments a join opds x on x.id = a.opd_id where a.id = $1 and x.hospital_id = $2`, [Number(from), o.hospital_id]) : [];
  const times = o.slot_minutes ? (await openTimes(db, [o])).get(o.id)! : [];
  const days = o.slot_minutes ? [] : await openDays(db, o, o.time_zone);
  if (!times.length && !days.length) return null;
  return tr(
    <section className="panel" id="book">
      <h2>{again ? `Book a follow-up for ${again.patient_name}` : "Book for a patient"}</h2>
      <p className="muted">{again ? (again.user_id ? "They get an alert with the new booking." : "They have no account, so tell them the day and time or token.") : "For someone who calls or asks at the desk."}</p>
      <ActionForm action={bookForPatientAction} className="stack">
        <input type="hidden" name="id" value={o.id} />
        {again && <input type="hidden" name="from" value={again.id} />}
        {o.slot_minutes ? <TimePicker key={day} days={times} start={day} />
          : <Select key={day} label="Day" name="day" defaultValue={days.some((d) => d.day === day) ? day : ""} options={days.map(({ day, left }): [string, string] => [day, `${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${showDate(day)} (${left} left)`])} />}
        {!again && (
          <div className="grid2" key={bookings}>
            <Field label="Patient name" name="patient_name" maxLength={120} autoComplete="off" />
            <Field label="Phone" name="phone" type="tel" required={false} autoComplete="off" hint="Optional" />
          </div>
        )}
        <button className="btn btn-ghost">{again ? "Book the follow-up" : "Book"}</button>
      </ActionForm>
    </section>
  );
}

const Hidden = async ({ id, day }: { id: number; day: string }) => {
  const tr = await getSay();
  return tr(<><input type="hidden" name="id" value={id} /><input type="hidden" name="day" value={day} /></>);
};

const Mark = async ({ a, to, children }: { a: Appointment; to: string; children: string }) => {
  const tr = await getSay();
  return tr(<ActionForm action={setPlaceAction}>
    <input type="hidden" name="id" value={a.id} />
    <button name="to" value={to} className="btn btn-ghost btn-small">{children}</button>
  </ActionForm>);
};

/** The link from outpatients to donors: the doctor finds a need, and the hospital asks at once. */
const AskDonors = async ({ a }: { a: Appointment }) => {
  const tr = await getSay();
  return tr(<Link href={`/requests/new?appointment=${a.id}`}>Ask donors for this patient</Link>);
};

const FollowUp = async ({ a }: { a: Appointment }) => {
  const tr = await getSay();
  return tr(<Link href={`/opd/${a.opd_id}?from=${a.id}#book`}>Book a follow-up</Link>);
};
