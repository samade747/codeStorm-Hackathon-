// Outpatient departments: setting them up, booking a place, and running the queue.
import { addDays } from "./blood";
import type { DB, Q } from "./db";
import { showDate } from "./format";
import { date, log, notify, phone, requireConfirmed, requireVerified, text, UserError, whole, type Fields, type User } from "./service";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** How far ahead a place can be booked. */
const AHEAD = 30;
const MAX_UPCOMING = 6;

export type Opd = {
  id: number; hospital_id: number; name: string; doctor: string; days: number[]; starts: string; ends: string;
  capacity: number; fee: number; active: boolean;
};
export type AppointmentStatus = "booked" | "called" | "seen" | "missed" | "cancelled";
export type Appointment = {
  id: number; opd_id: number; user_id: number | null; patient_name: string; phone: string; day: string; token: number; status: AppointmentStatus;
};

/** The date and time on the wall at a hospital. */
export function clock(timeZone: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(at);
  const [day, time] = parts.split(", ");
  return { day, time };
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Days in week order, starting on Monday. */
export const showDays = (days: number[]) =>
  days.length === 7 ? "Every day" : [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAYS[d].slice(0, 3)).join(", ");

/** Roughly when a token will be called, if every patient takes the same time. */
export function expectedTime(o: Pick<Opd, "starts" | "ends" | "capacity">, token: number): string {
  const from = minutes(o.starts);
  const at = Math.min(from + Math.floor(((minutes(o.ends) - from) * (token - 1)) / o.capacity / 5) * 5, minutes(o.ends));
  return `${String(Math.floor(at / 60)).padStart(2, "0")}:${String(at % 60).padStart(2, "0")}`;
}

/** Why a day cannot be booked, or null if it can. */
function dayProblem(o: Opd, day: string, now: { day: string; time: string }, closed: boolean, taken: number): string | null {
  if (day < now.day || day > addDays(now.day, AHEAD)) return `Choose a day in the next ${AHEAD} days.`;
  if (!o.days.includes(weekday(day)) || closed) return "This OPD is closed on that day.";
  if (day === now.day && now.time >= o.ends) return "This OPD has closed for today.";
  if (taken >= o.capacity) return "That day is full. Choose another day.";
  return null;
}

/** The days a patient can still book, with the places left on each. */
export async function openDays(db: DB, o: Opd, timeZone: string): Promise<{ day: string; left: number }[]> {
  const now = clock(timeZone);
  const taken = new Map((await db.query<{ day: string; n: number }>(
    `select day, count(*)::int n from appointments where opd_id = $1 and day >= $2 and status <> 'cancelled' group by day`, [o.id, now.day])).map((r) => [r.day, r.n]));
  const closed = new Set((await db.query<{ day: string }>(`select day from opd_closures where opd_id = $1 and day >= $2`, [o.id, now.day])).map((r) => r.day));
  return Array.from({ length: AHEAD + 1 }, (_, i) => addDays(now.day, i))
    .filter((day) => !dayProblem(o, day, now, closed.has(day), taken.get(day) ?? 0))
    .map((day) => ({ day, left: o.capacity - (taken.get(day) ?? 0) }));
}

// ---------- Setting up ----------

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function opdFields(f: Fields) {
  const days = [...new Set((Array.isArray(f.days) ? f.days : []).map(Number))].filter((d) => DAYS[d]).sort();
  if (!days.length) throw new UserError("Choose at least one day of the week.");
  const [starts, ends] = [String(f.starts ?? ""), String(f.ends ?? "")];
  if (!TIME.test(starts) || !TIME.test(ends) || ends <= starts) throw new UserError("The closing time must be after the opening time.");
  return [
    text(f.name, "Department", 80), String(f.doctor ?? "").trim().slice(0, 80), days, starts, ends,
    whole(f.capacity, "Patients a day", 1, 500), f.fee ? whole(f.fee, "Fee", 0, 100_000_000) : 0,
  ];
}

export async function saveOpd(db: DB, hospitalId: number, f: Fields, id?: number) {
  const values = opdFields(f);
  await db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const rows = id
      ? await q.query(`update opds set name = $3, doctor = $4, days = $5, starts = $6, ends = $7, capacity = $8, fee = $9
                       where id = $2 and hospital_id = $1 and active returning id`, [hospitalId, id, ...values])
      : await q.query(`insert into opds (hospital_id, name, doctor, days, starts, ends, capacity, fee) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [hospitalId, ...values]);
    if (!rows.length) throw new UserError("OPD not found.");
    await log(q, hospitalId, `${id ? "changed" : "opened"} the ${values[0]} OPD`);
    // Bookings on a weekday that is no longer open would leave patients at a closed door.
    if (id) {
      const o = await lockOpd(q, id, hospitalId);
      await cancelBookings(q, o, clock(o.time_zone).day, null, o.days);
    }
  });
}

async function lockOpd(q: Q, id: number, hospitalId?: number) {
  const [o] = await q.query<Opd & { time_zone: string; hospital: string }>(
    `select o.*, h.time_zone, u.name hospital from opds o join hospitals h on h.user_id = o.hospital_id join users u on u.id = h.user_id
     where o.id = $1 and o.active and h.status = 'verified' and ($2::int is null or o.hospital_id = $2) for update of o`, [id, hospitalId ?? null]);
  if (!o) throw new UserError("This OPD is not open.");
  return o;
}

/** Cancels bookings between two days and tells the patients. Weekdays in `keep` are left alone. */
async function cancelBookings(q: Q, o: Opd & { hospital: string }, from: string, to: string | null, keep: number[] = []) {
  const gone = await q.query<Appointment>(
    `update appointments set status = 'cancelled' where opd_id = $1 and day >= $2 and ($3::date is null or day <= $3) and status in ('booked','called')
       and not (extract(dow from day)::int = any($4::int[])) returning *`, [o.id, from, to, keep]);
  for (const a of gone)
    if (a.user_id) await notify(q, [a.user_id], null, "opd", `${o.hospital} cancelled the ${o.name} OPD on ${showDate(a.day)}, so ${a.patient_name}'s place is cancelled. Please book another day.`);
  return gone.length;
}

/** Closes a department for good. Everyone with a place is told. */
export async function removeOpd(db: DB, hospitalId: number, id: number) {
  await db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    await cancelBookings(q, o, clock(o.time_zone).day, null);
    await q.query(`update opds set active = false where id = $1`, [id]);
    await log(q, hospitalId, `closed the ${o.name} OPD`);
  });
}

/** Cancels one day, for example when the doctor is away. */
export async function closeDay(db: DB, hospitalId: number, id: number, dayInput: unknown): Promise<number> {
  const day = date(dayInput, "Day");
  return db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    if (day < clock(o.time_zone).day) throw new UserError("That day has passed.");
    await q.query(`insert into opd_closures (opd_id, day) values ($1, $2) on conflict do nothing`, [id, day]);
    await log(q, hospitalId, `cancelled the ${o.name} OPD on ${day}`);
    return cancelBookings(q, o, day, day);
  });
}

export async function reopenDay(db: DB, hospitalId: number, id: number, dayInput: unknown) {
  const day = date(dayInput, "Day");
  await db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    await q.query(`delete from opd_closures where opd_id = $1 and day = $2`, [id, day]);
    await log(q, hospitalId, `reopened the ${o.name} OPD on ${day}`);
  });
}

// ---------- Booking ----------

/** The department must be locked, so that two people never get the same token. */
async function addToQueue(q: Q, o: Opd, userId: number | null, patient: string, tel: string, day: string): Promise<number> {
  const [a] = await q.query<{ token: number }>(
    `insert into appointments (opd_id, user_id, patient_name, phone, day, token)
     select $1, $2, $3, $4, $5::date, coalesce(max(token), 0) + 1 from appointments where opd_id = $1 and day = $5::date returning token`, [o.id, userId, patient, tel, day]);
  return a.token;
}

async function dayState(q: Q, id: number, day: string) {
  const [s] = await q.query<{ closed: boolean; taken: number }>(
    `select exists (select 1 from opd_closures where opd_id = $1 and day = $2) closed,
            (select count(*) from appointments where opd_id = $1 and day = $2 and status <> 'cancelled')::int taken`, [id, day]);
  return s;
}

export async function book(db: DB, user: User, id: number, f: Fields): Promise<number> {
  if (user.role !== "donor" && user.role !== "requester") throw new UserError("Log in as a patient or donor to book.");
  const patient = text(f.patient_name, "Patient name");
  const tel = phone(f.phone);
  const day = date(f.day, "Day");
  return db.tx(async (q) => {
    await requireConfirmed(q, user.id);
    const o = await lockOpd(q, id);
    // Serialises one person's bookings in different departments, so the limit below holds.
    await q.query(`select 1 from users where id = $1 for update`, [user.id]);
    const { closed, taken } = await dayState(q, id, day);
    const problem = dayProblem(o, day, clock(o.time_zone), closed, taken);
    if (problem) throw new UserError(problem);
    const mine = await q.query<{ opd_id: number; day: string; patient_name: string }>(
      `select opd_id, day, patient_name from appointments where user_id = $1 and status in ('booked','called') and day >= $2`, [user.id, addDays(clock(o.time_zone).day, -1)]);
    if (mine.some((a) => a.opd_id === id && a.day === day && a.patient_name.toLowerCase() === patient.toLowerCase()))
      throw new UserError(`${patient} already has a place on that day.`);
    if (mine.length >= MAX_UPCOMING) throw new UserError(`You can hold ${MAX_UPCOMING} places at a time. Cancel one first.`);
    return addToQueue(q, o, user.id, patient, tel, day);
  });
}

/** Someone who came without booking. Staff may go over the daily number. */
export async function addWalkIn(db: DB, hospitalId: number, id: number, f: Fields): Promise<number> {
  const patient = text(f.patient_name, "Patient name");
  const tel = f.phone ? phone(f.phone) : "";
  return db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    const { day } = clock(o.time_zone);
    if ((await dayState(q, id, day)).closed) throw new UserError("Today is cancelled. Reopen the day first.");
    return addToQueue(q, o, null, patient, tel, day);
  });
}

export async function cancelBooking(db: DB, userId: number, id: number) {
  const rows = await db.query(
    `update appointments set status = 'cancelled' where id = $1 and user_id = $2 and status = 'booked' returning id`, [id, userId]);
  if (!rows.length) throw new UserError("This place can no longer be cancelled.");
}

// ---------- The queue ----------

const told = (q: Q, a: Appointment | undefined, body: string) => (a?.user_id ? notify(q, [a.user_id], null, "opd", body) : undefined);

/**
 * Finishes with the patient in the room and calls the next token. `inRoom` is the token on the
 * caller's screen (0 for nobody), so that two people pressing the button together call one patient.
 */
export async function callNext(db: DB, hospitalId: number, id: number, inRoom: number): Promise<number | null> {
  return db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    const { day } = clock(o.time_zone);
    const [current] = await q.query<{ token: number }>(`select token from appointments where opd_id = $1 and day = $2 and status = 'called'`, [id, day]);
    if ((current?.token ?? 0) !== inRoom) throw new UserError("Someone else has just moved the queue. Check the screen and try again.");
    await q.query(`update appointments set status = 'seen' where opd_id = $1 and day = $2 and status = 'called'`, [id, day]);
    const waiting = await q.query<Appointment>(
      `select * from appointments where opd_id = $1 and day = $2 and status = 'booked' order by token limit 3`, [id, day]);
    const [next, , soon] = waiting;
    if (!next) return null;
    await q.query(`update appointments set status = 'called' where id = $1`, [next.id]);
    await told(q, next, `It is ${next.patient_name}'s turn: token ${next.token}, ${o.name} at ${o.hospital}. Please go in now.`);
    await told(q, soon, `Get ready: two patients are ahead of ${soon?.patient_name} in the ${o.name} queue at ${o.hospital}.`);
    return next.token;
  });
}

/** Corrects one place today: the patient was seen, did not come, or came late and waits again. */
export async function setPlace(db: DB, hospitalId: number, appointmentId: number, to: "seen" | "missed" | "booked") {
  const from = to === "booked" ? ["missed", "called"] : ["booked", "called"];
  await db.tx(async (q) => {
    const [a] = await q.query<{ opd_id: number }>(`select opd_id from appointments where id = $1`, [appointmentId]);
    if (!a) throw new UserError("Place not found.");
    const o = await lockOpd(q, a.opd_id, hospitalId);
    const rows = await q.query(`update appointments set status = $2 where id = $1 and day = $3 and status = any($4::text[]) returning id`,
      [appointmentId, to, clock(o.time_zone).day, from]);
    if (!rows.length) throw new UserError("This place has already changed.");
  });
}

// ---------- Reading ----------

export type OpdRow = Opd & { hospital: string; city: string; currency: string; time_zone: string };
const OPD = `select o.*, u.name hospital, u.city, h.currency, h.time_zone from opds o
  join hospitals h on h.user_id = o.hospital_id join users u on u.id = o.hospital_id where o.active and h.status = 'verified'`;

export const opdsOf = (db: DB, hospitalId: number) => db.query<OpdRow>(`${OPD} and o.hospital_id = $1 order by o.name, o.id`, [hospitalId]);
export const opdById = async (db: DB, id: number): Promise<OpdRow | undefined> => (await db.query<OpdRow>(`${OPD} and o.id = $1`, [id]))[0];

export const queueOf = (db: DB, id: number, day: string) =>
  db.query<Appointment>(`select * from appointments where opd_id = $1 and day = $2 and status <> 'cancelled' order by token`, [id, day]);
export const isClosed = async (db: DB, id: number, day: string) => (await dayState(db, id, day)).closed;

export type MyPlace = Appointment & OpdRow & { place_id: number; ahead: number; serving: number | null; open: boolean };
/** A person's places, with how many are still in front and which token is in the room. */
export const placesOf = (db: DB, userId: number) => db.query<MyPlace>(
  `select o.*, a.*, a.id place_id, o.active and h.status = 'verified' as open, u.name hospital, u.city, h.currency, h.time_zone,
     (select count(*) from appointments b where b.opd_id = a.opd_id and b.day = a.day and b.status = 'booked' and b.token < a.token)::int ahead,
     (select max(token) from appointments b where b.opd_id = a.opd_id and b.day = a.day and b.status = 'called') serving
   from appointments a join opds o on o.id = a.opd_id join hospitals h on h.user_id = o.hospital_id join users u on u.id = o.hospital_id
   where a.user_id = $1 order by a.day desc, a.token limit 100`, [userId]);
