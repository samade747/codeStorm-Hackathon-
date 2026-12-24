// Outpatient departments and doctors: setting them up, booking a place or a time, and running the queue.
import { addDays } from "./blood";
import type { DB, Q } from "./db";
import { DAYS, showDate } from "./format";
import { date, log, notify, phone, requireConfirmed, requireVerified, text, UserError, whole, type Fields, type User } from "./service";

/** How far ahead a place can be booked. */
const AHEAD = 30;
const MAX_UPCOMING = 6;

export type Opd = {
  id: number; hospital_id: number; name: string; doctor: string; days: number[]; starts: string; ends: string;
  capacity: number; fee: number; active: boolean;
  /** Minutes for each patient when they choose a time. 0 means tokens. */
  slot_minutes: number; about: string; bring: string;
};
export type AppointmentStatus = "booked" | "called" | "seen" | "missed" | "cancelled";
export type Appointment = {
  id: number; opd_id: number; user_id: number | null; patient_name: string; phone: string; day: string; token: number; status: AppointmentStatus;
  /** The expected time, or empty in a token queue. `minutes` is 0 unless the time was chosen. */
  due: string; minutes: number;
};

/** The date and time on the wall at a hospital. */
export function clock(timeZone: string, at = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(at);
  const [day, time] = parts.split(", ");
  return { day, time };
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const wall = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Days in week order, starting on Monday. */
export const showDays = (days: number[]) =>
  days.length === 7 ? "Every day" : [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAYS[d].slice(0, 3)).join(", ");

/** Roughly when a token will be called, if every patient takes the same time. */
export function expectedTime(o: Pick<Opd, "starts" | "ends" | "capacity">, token: number): string {
  const from = minutes(o.starts);
  return wall(Math.min(from + Math.floor(((minutes(o.ends) - from) * (token - 1)) / o.capacity / 5) * 5, minutes(o.ends)));
}

/** The moment a clock at the hospital shows this day and time. */
export function instant(timeZone: string, day: string, time: string): Date {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  let at = wanted;
  // The second pass corrects a guess that fell on the other side of a clock change.
  for (let i = 0; i < 2; i++) {
    const shown = clock(timeZone, new Date(at));
    at += wanted - Date.parse(`${shown.day}T${shown.time}:00Z`);
  }
  return new Date(at);
}

type Taken = Pick<Appointment, "due" | "minutes">;
/** The times on a day that nobody has. A booking made before the visit length changed can cover more than one. */
export function freeTimes(o: Pick<Opd, "starts" | "ends" | "slot_minutes">, day: string, now: { day: string; time: string }, taken: Taken[]): string[] {
  const free: string[] = [];
  for (let at = minutes(o.starts); at + o.slot_minutes <= minutes(o.ends); at += o.slot_minutes) {
    const time = wall(at);
    if (day === now.day && time <= now.time) continue;
    if (!taken.some((a) => a.minutes && minutes(a.due) < at + o.slot_minutes && minutes(a.due) + a.minutes > at)) free.push(time);
  }
  return free;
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

export type OpenDay = { day: string; times: string[] };
/** For doctors with chosen times: the days ahead that still have a free time, or only the next `most` of them. */
export async function openTimes(db: Q, doctors: OpdRow[], most = AHEAD + 1): Promise<Map<number, OpenDay[]>> {
  const ids = doctors.map((o) => o.id);
  const from = addDays(new Date().toISOString().slice(0, 10), -1);
  const taken = await db.query<Taken & { opd_id: number; day: string }>(
    `select opd_id, day, due, minutes from appointments where opd_id = any($1::int[]) and day >= $2 and minutes > 0 and status <> 'cancelled'`, [ids, from]);
  const closed = new Set((await db.query<{ opd_id: number; day: string }>(
    `select opd_id, day from opd_closures where opd_id = any($1::int[]) and day >= $2`, [ids, from])).map((c) => `${c.opd_id} ${c.day}`));
  return new Map(doctors.map((o) => {
    const now = clock(o.time_zone);
    const mine = taken.filter((a) => a.opd_id === o.id);
    const open: OpenDay[] = [];
    for (let i = 0; i <= AHEAD && open.length < most; i++) {
      const day = addDays(now.day, i);
      if (dayProblem(o, day, now, closed.has(`${o.id} ${day}`), 0)) continue;
      const times = freeTimes(o, day, now, mine.filter((a) => a.day === day));
      if (times.length) open.push({ day, times });
    }
    return [o.id, open];
  }));
}

// ---------- Setting up ----------

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function opdFields(f: Fields) {
  const days = [...new Set((Array.isArray(f.days) ? f.days : []).map(Number))].filter((d) => DAYS[d]).sort();
  if (!days.length) throw new UserError("Choose at least one day of the week.");
  const [starts, ends] = [String(f.starts ?? ""), String(f.ends ?? "")];
  if (!TIME.test(starts) || !TIME.test(ends) || ends <= starts) throw new UserError("The closing time must be after the opening time.");
  const slot = f.slot_minutes ? whole(f.slot_minutes, "Minutes for each patient", 5, 240) : 0;
  const slots = slot && Math.floor((minutes(ends) - minutes(starts)) / slot);
  if (slot && !slots) throw new UserError("The hours are shorter than one visit.");
  const short = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  return [
    text(f.name, slot ? "Speciality" : "Department", 80), slot ? text(f.doctor, "Doctor", 80) : short(f.doctor, 80), days, starts, ends,
    slot ? slots : whole(f.capacity, "Patients a day", 1, 500), f.fee ? whole(f.fee, "Fee", 0, 100_000_000) : 0,
    slot, short(f.about, 160), short(f.bring, 200),
  ];
}

export async function saveOpd(db: DB, hospitalId: number, f: Fields, id?: number) {
  const values = opdFields(f);
  await db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    if (id) await keepsPatients(q, hospitalId, id, String(values[1]));
    const rows = id
      ? await q.query(`update opds set name = $3, doctor = $4, days = $5, starts = $6, ends = $7, capacity = $8, fee = $9, slot_minutes = $10, about = $11, bring = $12
                       where id = $2 and hospital_id = $1 and active and (slot_minutes > 0) = ($10::int > 0) returning id`, [hospitalId, id, ...values])
      : await q.query(`insert into opds (hospital_id, name, doctor, days, starts, ends, capacity, fee, slot_minutes, about, bring)
                       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`, [hospitalId, ...values]);
    if (!rows.length) throw new UserError("OPD not found.");
    await log(q, hospitalId, `${id ? "changed" : "opened"} ${values[7] ? `appointments with ${values[1]}` : `the ${values[0]} OPD`}`);
    // Bookings on a weekday or at a time that is no longer open would leave patients at a closed door.
    if (id) {
      const o = await lockOpd(q, id, hospitalId);
      await cancelBookings(q, o, clock(o.time_zone).day, null, (a) =>
        !o.days.includes(weekday(a.day)) || (a.minutes > 0 && (a.due < o.starts || minutes(a.due) + a.minutes > minutes(o.ends))));
    }
  });
}

/** Patients chose this doctor, so the name cannot change under them. */
async function keepsPatients(q: Q, hospitalId: number, id: number, doctor: string) {
  const [o] = await q.query<{ doctor: string }>(
    `select doctor from opds where id = $1 and hospital_id = $2 and slot_minutes > 0 and doctor <> $3 for update`, [id, hospitalId, doctor]);
  if (o && (await q.query(`select 1 from appointments where opd_id = $1 and status = 'booked' and day >= current_date - 1 limit 1`, [id])).length)
    throw new UserError(`Patients have booked ${o.doctor}. Add the other doctor separately instead of changing the name.`);
}

async function lockOpd(q: Q, id: number, hospitalId?: number) {
  const [o] = await q.query<Opd & { time_zone: string; hospital: string }>(
    `select o.*, h.time_zone, u.name hospital from opds o join hospitals h on h.user_id = o.hospital_id join users u on u.id = h.user_id
     where o.id = $1 and o.active and h.status = 'verified' and ($2::int is null or o.hospital_id = $2) for update of o`, [id, hospitalId ?? null]);
  if (!o) throw new UserError("This OPD is not open.");
  return o;
}

/** Cancels bookings between two days, or only those that `which` picks, and tells the patients. */
async function cancelBookings(q: Q, o: Opd & { hospital: string }, from: string, to: string | null, which: (a: Appointment) => boolean = () => true) {
  const gone = (await q.query<Appointment>(
    `select * from appointments where opd_id = $1 and day >= $2 and ($3::date is null or day <= $3) and status in ('booked','called')`, [o.id, from, to])).filter(which);
  await q.query(`update appointments set status = 'cancelled' where id = any($1::int[])`, [gone.map((a) => a.id)]);
  for (const a of gone)
    await told(q, a, a.minutes ? lostTime(o, a)
      : `${o.hospital} cancelled the ${o.name} OPD on ${showDate(a.day)}, so ${a.patient_name}'s place is cancelled. Please book another day.`);
  return gone.length;
}
const lostTime = (o: Opd & { hospital: string }, a: Appointment) =>
  `${o.hospital} had to cancel ${a.patient_name}'s appointment with ${o.doctor} on ${showDate(a.day)} at ${a.due}. Please book another time.`;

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
async function addToQueue(q: Q, o: Opd, userId: number | null, patient: string, tel: string, day: string, due = "", length = 0): Promise<number> {
  const [a] = await q.query<{ token: number }>(
    `insert into appointments (opd_id, user_id, patient_name, phone, day, due, minutes, token)
     select $1, $2, $3, $4, $5::date, $6, $7, coalesce(max(token), 0) + 1 from appointments where opd_id = $1 and day = $5::date returning token`, [o.id, userId, patient, tel, day, due, length]);
  return a.token;
}

/** Checks that a day, and a time if this doctor has them, can still be booked. The department must be locked. */
async function requireFree(q: Q, o: Opd & { time_zone: string }, day: string, timeInput: unknown, moving = 0): Promise<string> {
  const now = clock(o.time_zone);
  const { closed, taken } = await dayState(q, o.id, day);
  const problem = dayProblem(o, day, now, closed, o.slot_minutes ? 0 : taken);
  if (problem) throw new UserError(problem);
  if (!o.slot_minutes) return "";
  const others = await q.query<Taken>(
    `select due, minutes from appointments where opd_id = $1 and day = $2 and minutes > 0 and status <> 'cancelled' and id <> $3`, [o.id, day, moving]);
  const time = freeTimes(o, day, now, others).find((t) => t === timeInput);
  if (!time) throw new UserError(timeInput ? "That time is no longer free. Choose another time." : "Choose a time.");
  return time;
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
    const time = await requireFree(q, o, day, f.time);
    const mine = await q.query<{ opd_id: number; day: string; patient_name: string; due: string }>(
      `select opd_id, day, patient_name, due from appointments where user_id = $1 and status in ('booked','called') and day >= $2`, [user.id, addDays(clock(o.time_zone).day, -1)]);
    if (mine.some((a) => a.opd_id === id && a.day === day && a.patient_name.toLowerCase() === patient.toLowerCase()))
      throw new UserError(`${patient} already has a place on that day.`);
    if (time && mine.some((a) => a.day === day && a.due === time && a.patient_name.toLowerCase() === patient.toLowerCase()))
      throw new UserError(`${patient} already has an appointment at that time.`);
    if (mine.length >= MAX_UPCOMING) throw new UserError(`You can hold ${MAX_UPCOMING} places at a time. Cancel one first.`);
    return addToQueue(q, o, user.id, patient, tel, day, time, o.slot_minutes);
  });
}

/** Changes the time of an appointment without giving it up first. */
export async function moveBooking(db: DB, userId: number, id: number, f: Fields) {
  const day = date(f.day, "Day");
  await db.tx(async (q) => {
    const find = async () => (await q.query<Appointment>(`select * from appointments where id = $1 and user_id = $2 and minutes > 0 and status = 'booked'`, [id, userId]))[0];
    const before = await find();
    const o = before && await lockOpd(q, before.opd_id);
    const a = before && await find();
    if (!o || !a || a.day < clock(o.time_zone).day) throw new UserError("This appointment can no longer be moved.");
    const time = await requireFree(q, o, day, f.time, id);
    await q.query(
      `update appointments set due = $2, minutes = $3, reminded = false, day = $4::date,
         token = case when day = $4::date then token else (select coalesce(max(token), 0) + 1 from appointments where opd_id = $5 and day = $4::date) end
       where id = $1`, [id, time, o.slot_minutes, day, o.id]);
  });
}

/** Staff book for someone on the phone, or a follow-up for a patient they have seen, who is told if they have an account. */
export async function bookForPatient(db: DB, hospitalId: number, id: number, f: Fields): Promise<{ day: string; time: string; token: number }> {
  const day = date(f.day, "Day");
  return db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    const time = await requireFree(q, o, day, f.time);
    const [seen] = f.from ? await q.query<Appointment>(
      `select a.* from appointments a join opds x on x.id = a.opd_id where a.id = $1 and x.hospital_id = $2`, [whole(f.from, "Patient", 1, 2 ** 31 - 1), hospitalId]) : [];
    if (f.from && !seen) throw new UserError("Patient not found.");
    const patient = seen?.patient_name ?? text(f.patient_name, "Patient name");
    const tel = seen?.phone ?? (f.phone ? phone(f.phone) : "");
    const token = await addToQueue(q, o, seen?.user_id ?? null, patient, tel, day, time, o.slot_minutes);
    await told(q, seen, `${o.hospital} booked ${patient} ${time ? `with ${o.doctor} on ${showDate(day)} at ${time}` : `for the ${o.name} OPD on ${showDate(day)}, token ${token}`}. If that does not suit you, change it in your appointments.`);
    return { day, time, token };
  });
}

/** Staff cancel one booking and the patient is told. */
export async function cancelForPatient(db: DB, hospitalId: number, id: number) {
  await db.tx(async (q) => {
    const [a] = await q.query<{ opd_id: number }>(`select opd_id from appointments where id = $1`, [id]);
    if (!a) throw new UserError("Booking not found.");
    const o = await lockOpd(q, a.opd_id, hospitalId);
    if (!(await cancelBookings(q, o, clock(o.time_zone).day, null, (b) => b.id === id && b.status === "booked"))) throw new UserError("This booking has already changed.");
  });
}

/** Someone who came without booking. Staff may go over the daily number. */
export async function addWalkIn(db: DB, hospitalId: number, id: number, f: Fields): Promise<number> {
  const patient = text(f.patient_name, "Patient name");
  const tel = f.phone ? phone(f.phone) : "";
  return db.tx(async (q) => {
    const o = await lockOpd(q, id, hospitalId);
    const { day, time } = clock(o.time_zone);
    if ((await dayState(q, id, day)).closed) throw new UserError("Today is cancelled. Reopen the day first.");
    // Between chosen times, someone who walks in waits from the moment they came.
    return addToQueue(q, o, null, patient, tel, day, o.slot_minutes ? (time > o.starts ? time : o.starts) : "");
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
      `select * from appointments where opd_id = $1 and day = $2 and status = 'booked' order by due, token limit 3`, [id, day]);
    const [next, , soon] = waiting;
    if (!next) return null;
    await q.query(`update appointments set status = 'called' where id = $1`, [next.id]);
    await told(q, next, `It is ${next.patient_name}'s turn: token ${next.token}, ${o.slot_minutes ? o.doctor : o.name} at ${o.hospital}. Please go in now.`);
    await told(q, soon, `Get ready: two patients are ahead of ${soon?.patient_name} in the queue for ${o.slot_minutes ? o.doctor : o.name} at ${o.hospital}.`);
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

export type OpdRow = Opd & { hospital: string; city: string; country: string; address: string; currency: string; time_zone: string };
const OPD = `select o.*, u.name hospital, u.city, u.country, h.address, h.currency, h.time_zone from opds o
  join hospitals h on h.user_id = o.hospital_id join users u on u.id = o.hospital_id where o.active and h.status = 'verified'`;

export const opdsOf = (db: DB, hospitalId: number) => db.query<OpdRow>(`${OPD} and o.hospital_id = $1 order by o.name, o.id`, [hospitalId]);
export const opdById = async (db: DB, id: number): Promise<OpdRow | undefined> => (await db.query<OpdRow>(`${OPD} and o.id = $1`, [id]))[0];

/** Doctors who take bookings for a chosen time. The words can match the doctor, speciality, hospital or city. */
export const findDoctors = (db: DB, f: { country?: string; words?: string }) => db.query<OpdRow>(
  `${OPD} and o.slot_minutes > 0 and ($1::text is null or u.country = $1)
     and ($2::text is null or strpos(lower(o.doctor || ' ' || o.name || ' ' || o.about || ' ' || u.name || ' ' || u.city), lower($2)) > 0)
   order by o.name, o.doctor, o.id limit 60`, [f.country ?? null, f.words || null]);

export const queueOf = (db: DB, id: number, day: string) =>
  db.query<Appointment>(`select * from appointments where opd_id = $1 and day = $2 and status <> 'cancelled' order by due, token`, [id, day]);
export const isClosed = async (db: DB, id: number, day: string) => (await dayState(db, id, day)).closed;

export type MyPlace = Appointment & OpdRow & { place_id: number; ahead: number; serving: number | null; open: boolean };
/** A person's places, with how many are still in front and which token is in the room. */
export const placesOf = (db: DB, userId: number) => db.query<MyPlace>(
  `select o.*, a.*, a.id place_id, o.active and h.status = 'verified' as open, u.name hospital, u.city, u.country, h.address, h.currency, h.time_zone,
     (select count(*) from appointments b where b.opd_id = a.opd_id and b.day = a.day and b.status = 'booked' and (b.due, b.token) < (a.due, a.token))::int ahead,
     (select max(token) from appointments b where b.opd_id = a.opd_id and b.day = a.day and b.status = 'called') serving
   from appointments a join opds o on o.id = a.opd_id join hospitals h on h.user_id = o.hospital_id join users u on u.id = o.hospital_id
   where a.user_id = $1 order by a.day desc, a.due desc, a.token desc limit 100`, [userId]);
