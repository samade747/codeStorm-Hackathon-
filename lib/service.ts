// Every rule that changes data lives here. Pages and server actions call these
// functions; the tests call them directly.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomInt } from "node:crypto";
import {
  addDays, canGive, donorsFor, eligibility, firstCall, isGroup, rankDonors, today, todayAtEarliest, todayAtLatest,
  type Candidate, type Gender, type Group, type Urgency,
} from "./blood";
import { amount, isBloodKind, isKind, KIND, ORGANS, PUBLIC_KINDS, summary, TRANSPLANTS, type Kind } from "./kinds";
import { FACILITY, isCountry, isCurrency, isTimeZone, type Facility } from "./places";
import type { DB, Q } from "./db";
import type { Lang } from "./i18n/translate";
import { mailOn } from "./mail";
import { checkPassword, hashPassword } from "./password";

/** An error whose message is safe and useful to show to the person. */
export class UserError extends Error {}

export type Role = "donor" | "requester" | "hospital" | "admin";
export type User = { id: number; role: Role; name: string; email: string; phone: string; country: string; city: string };
export type RequestStatus = "pending" | "open" | "fulfilled" | "rejected" | "cancelled";
export type PledgeStatus = "pledged" | "donated" | "deferred" | "withdrawn" | "released";
export type BloodRequest = {
  id: number; requester_id: number; hospital_id: number; patient_name: string;
  kind: Kind; item: string; currency: string; blood_group: Group | null; units: number; units_filled: number; urgency: Urgency;
  needed_by: string | null; note: string; status: RequestStatus; reject_reason: string | null;
};

export type Donor = {
  user_id: number; gives: Kind[]; available: boolean; blood_group: Group | null; gender: Gender | null;
  dob: string | null; weight_kg: number | null; last_donation: string | null; last_apheresis: string | null;
};
/** The donor's health details, or null if they do not offer blood. */
export const asBloodDonor = (d: Donor): Candidate | null => (d.blood_group ? (d as unknown as Candidate) : null);
export const isLive = (r: { status: RequestStatus; needed_by: string | null }) =>
  r.status === "open" && (r.needed_by === null || r.needed_by >= todayAtLatest());

const first = <T>(rows: T[]): T | undefined => rows[0];

export function text(value: unknown, label: string, max = 120): string {
  const v = String(value ?? "").replaceAll("\0", "").trim();
  if (!v) throw new UserError(`${label} is required.`);
  if (v.length > max) throw new UserError(`${label} is too long.`);
  return v;
}
export function whole(value: unknown, label: string, min: number, max: number): number {
  const n = Number(value);
  if (String(value ?? "").trim() === "" || !Number.isInteger(n) || n < min || n > max)
    throw new UserError(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}
export function date(value: unknown, label: string): string {
  const v = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)) || addDays(v, 0) !== v)
    throw new UserError(`${label} is not a valid date.`);
  return v;
}
function oneOf<T extends string>(value: unknown, options: readonly T[], label: string): T {
  if (!options.includes(value as T)) throw new UserError(`Choose a valid ${label}.`);
  return value as T;
}
function group(value: unknown): Group {
  if (!isGroup(value)) throw new UserError("Choose a blood group.");
  return value;
}
export function phone(value: unknown): string {
  const v = text(value, "Phone number", 20);
  if (!/^\+?[\d\s-]{9,18}$/.test(v)) throw new UserError("Enter a valid phone number.");
  return v;
}
/** For accounts, because the people calling each other can be in different countries. */
export function worldPhone(value: unknown): string {
  const v = phone(value).replace(/^00/, "+");
  if (!v.startsWith("+")) throw new UserError("Start the phone number with + and the country code, such as +44 or +92.");
  return v;
}

function emailAddress(value: unknown): string {
  const v = text(value, "Email").toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new UserError("Enter a valid email address.");
  return v;
}
export function newPassword(value: unknown): string {
  const v = String(value ?? "");
  if (v.length < 8 || v.length > 200) throw new UserError("Use a password of at least 8 characters.");
  return v;
}
function place(f: Record<string, unknown>) {
  if (!isCountry(f.country)) throw new UserError("Choose a country.");
  // Cities are typed, so tidy the spacing. Matching ignores capital letters.
  return { country: f.country, city: text(f.city, "City", 80).replace(/\s+/g, " ") };
}
function currency(value: unknown): string {
  if (!isCurrency(value)) throw new UserError("Choose a currency.");
  return value;
}

function timeZone(value: unknown): string {
  if (!isTimeZone(value)) throw new UserError("Choose a time zone.");
  return value;
}
const facility = (f: Record<string, unknown>) => ({
  type: oneOf(f.type, Object.keys(FACILITY) as Facility[], "kind of place"), zone: timeZone(f.time_zone),
});

export function notify(q: Q, userIds: number[], requestId: number | null, kind: string, body: string) {
  return q.query(
    `insert into notifications (user_id, request_id, kind, body)
     select u, $2::int, $3, $4 from unnest($1::int[]) u`,
    [userIds, requestId, kind, body],
  );
}

/** The staff member behind the current action, so that the activity list can name them. */
export const actingStaff = new AsyncLocalStorage<number | null>();

/** Records an action for the activity list. Never include a patient's name. */
export const log = (q: Q, actorId: number, action: string) =>
  q.query(`insert into activity (actor_id, staff_id, action) values ($1, $2, $3)`, [actorId, actingStaff.getStore() ?? null, action]);

/** Refuses once a key has been used too often. Every call counts as one use. */
export async function limit(db: DB, key: string, max: number, minutes: number) {
  await db.query(`delete from attempts where at < now() - interval '1 day'`);
  const allowed = await db.tx(async (q) => {
    // One at a time for each key, or many tries sent together would all see a low count.
    await q.query(`select pg_advisory_xact_lock(727002, hashtext($1))`, [key]);
    const [{ n }] = await q.query<{ n: number }>(
      `select count(*)::int n from attempts where key = $1 and at > now() - make_interval(mins => $2)`, [key, minutes]);
    if (n < max) await q.query(`insert into attempts (key) values ($1)`, [key]);
    return n < max;
  });
  if (!allowed) throw new UserError("Too many attempts. Please wait a while and try again.");
}

/** When email is on, people must prove their address before they act on requests. */
export async function requireConfirmed(q: Q, userId: number) {
  if (!mailOn()) return;
  const [u] = await q.query<{ ok: boolean }>(`select email_confirmed_at is not null ok from users where id = $1`, [userId]);
  if (!u.ok) throw new UserError("Confirm your email first. Open the link we sent you, or send it again from your profile.");
}

// ---------- Accounts ----------

/** Form fields. A field that can hold several answers arrives as a list. */
export type Fields = Record<string, unknown>;

function choices<T extends string>(value: unknown, options: readonly T[], message: string): T[] {
  const list = [...new Set(Array.isArray(value) ? value : value ? [value] : [])];
  if (!list.length || !list.every((v) => options.includes(v))) throw new UserError(message);
  return list;
}

function pastDate(value: unknown, label: string): string | null {
  const d = value ? date(value, label) : null;
  if (d && d > todayAtEarliest()) throw new UserError(`${label} cannot be in the future.`);
  return d;
}

function donorFields(f: Fields) {
  const dob = date(f.dob, "Date of birth");
  if (dob > today() || dob < "1900-01-01") throw new UserError("Date of birth is not a valid date.");
  return {
    blood_group: group(f.blood_group),
    gender: oneOf<Gender>(f.gender, ["male", "female"], "gender"),
    dob,
    weight: whole(f.weight_kg, "Weight in kg", 30, 250),
    last: pastDate(f.last_donation, "Last blood donation"),
  };
}

export async function register(db: DB, f: Fields): Promise<number> {
  const role = oneOf(f.role, ["donor", "requester", "hospital"] as const, "account type");
  const name = text(f.name, role === "hospital" ? "Name" : "Full name");
  if (!f.consent) throw new UserError("Agree to the privacy notice to sign up.");
  const email = emailAddress(f.email);
  const password = newPassword(f.password);
  const tel = worldPhone(f.phone);
  const { country, city } = place(f);
  const gives = role === "donor" ? choices(f.gives, PUBLIC_KINDS, "Choose at least one thing you can give.") : [];
  const health = gives.some(isBloodKind) ? donorFields(f) : null;
  const hospital =
    role === "hospital"
      ? { address: text(f.address, "Address", 200), license: text(f.license_no, "Licence number", 60), currency: currency(f.currency), ...facility(f) }
      : null;
  const hash = await hashPassword(password);

  return db.tx(async (q) => {
    if (await staffUses(q, email)) throw new UserError("That email already has an account. Log in instead.");
    const user = first(
      await q.query<{ id: number }>(
        `insert into users (role, name, email, phone, country, city, password_hash, consented_at)
         values ($1,$2,$3,$4,$5,$6,$7,now()) on conflict (email) do nothing returning id`,
        [role, name, email, tel, country, city, hash],
      ),
    );
    if (!user) throw new UserError("That email already has an account. Log in instead.");
    if (role === "donor")
      await q.query(
        `insert into donors (user_id, gives, blood_group, gender, dob, weight_kg, last_donation)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [user.id, gives, health?.blood_group ?? null, health?.gender ?? null, health?.dob ?? null,
          health?.weight ?? null, health?.last ?? null],
      );
    if (hospital) {
      await q.query(`insert into hospitals (user_id, address, license_no, currency, type, time_zone) values ($1,$2,$3,$4,$5,$6)`, [
        user.id, hospital.address, hospital.license, hospital.currency, hospital.type, hospital.zone,
      ]);
      const admins = await q.query<{ id: number }>(`select id from users where role = 'admin'`);
      await notify(q, admins.map((a) => a.id), null, "review", `${name} asked to join. Check its licence.`);
    }
    return user.id;
  });
}

const staffUses = async (q: Q, email: string) => (await q.query(`select 1 from staff where email = $1`, [email])).length > 0;

const MAX_FAILURES = 8;
const NO_PASSWORD = `${"0".repeat(32)}:${"0".repeat(128)}`;

/** Who logged in. Staff act for their hospital, so userId is the hospital's account. */
export type Login = { userId: number; staffId: number | null };

/** Checks a password, and slows down repeated guesses for the same email. */
export async function verifyPassword(db: DB, email: string, password: unknown, mismatch: string): Promise<Login> {
  const key = `login:${email.slice(0, 200)}`;
  await limit(db, key, MAX_FAILURES, 15);
  const user = first(
    await db.query<Login & { password_hash: string }>(
      `select id "userId", null::int "staffId", password_hash from users where email = $1
       union all select hospital_id, id, password_hash from staff where email = $1 and active`, [email],
    ),
  );
  // An unknown email takes as long as a wrong password, so the time does not tell them apart.
  if (!(await checkPassword(String(password ?? ""), user?.password_hash ?? NO_PASSWORD)) || !user) throw new UserError(mismatch);
  await db.query(`delete from attempts where key = $1`, [key]);
  return { userId: user.userId, staffId: user.staffId };
}

export const login = (db: DB, email: unknown, password: unknown) =>
  verifyPassword(db, String(email ?? "").trim().toLowerCase(), password, "That email and password do not match.");

/** Changes the email, the password or both. Every device is logged out afterwards. */
export async function changeLogin(db: DB, user: User, f: Fields) {
  const email = emailAddress(f.email);
  const next = f.new_password ? await hashPassword(newPassword(f.new_password)) : null;
  await verifyPassword(db, user.email, f.current_password, "Your current password is not correct.");
  await db.tx(async (q) => {
    if ((await q.query(`select 1 from users where email = $1 and id <> $2`, [email, user.id])).length || (await staffUses(q, email)))
      throw new UserError("Another account already uses that email.");
    await q.query(`update users set email = $2, password_hash = coalesce($3, password_hash),
         email_confirmed_at = case when email = $2 then email_confirmed_at end where id = $1`, [user.id, email, next]);
    await q.query(`delete from sessions where user_id = $1 and staff_id is null`, [user.id]);
    await log(q, user.id, "changed their login details");
  });
}

/** Saves the profile fields that this kind of account may change. */
export async function updateProfile(db: DB, user: User, f: Fields) {
  if (user.role === "donor") return updateDonor(db, user.id, f);
  const tel = worldPhone(f.phone);
  if (user.role === "hospital") {
    // The name, city and licence were checked by an admin, so they stay as they were approved.
    const address = text(f.address, "Address", 200);
    const cash = currency(f.currency);
    const zone = timeZone(f.time_zone);
    return db.tx(async (q) => {
      await q.query(`update users set phone = $2 where id = $1`, [user.id, tel]);
      await q.query(`update hospitals set address = $2, currency = $3, time_zone = $4 where user_id = $1`, [user.id, address, cash, zone]);
    });
  }
  const name = text(f.name, "Full name");
  const { country, city } = user.role === "admin" ? user : place(f);
  await db.query(`update users set name = $2, phone = $3, country = $4, city = $5 where id = $1`, [user.id, name, tel, country, city]);
}

export async function updateDonor(db: DB, donorId: number, f: Fields) {
  const gives = choices(f.gives, PUBLIC_KINDS, "Choose at least one thing you can give.");
  const name = text(f.name, "Full name");
  const { country, city } = place(f);
  const tel = worldPhone(f.phone);
  await db.tx(async (q) => {
    const [d] = await q.query<Donor>(`select * from donors where user_id = $1 for update`, [donorId]);
    if (gives.some(isBloodKind)) {
      // Group, gender and date of birth are set once; the rest can change.
      const h = donorFields({ ...f, ...(d.blood_group && { blood_group: d.blood_group, gender: d.gender, dob: d.dob }) });
      // A donation that a hospital recorded here can't be edited away.
      const [{ recorded }] = await q.query<{ recorded: string | null }>(
        `select max((closed_at at time zone 'UTC')::date) recorded from pledges
         where donor_id = $1 and status = 'donated' and kind = 'blood'`, [donorId]);
      if (recorded && (!h.last || h.last < recorded))
        throw new UserError("A hospital recorded a more recent donation than that date.");
      await q.query(
        `update donors set blood_group = $2, gender = $3, dob = $4, weight_kg = $5, last_donation = $6 where user_id = $1`,
        [donorId, h.blood_group, h.gender, h.dob, h.weight, h.last]);
    }
    await q.query(`update donors set gives = $2 where user_id = $1`, [donorId, gives]);
    await q.query(`update users set name = $2, country = $3, city = $4, phone = $5 where id = $1`, [donorId, name, country, city, tel]);
  });
}

export const setAvailable = (db: DB, donorId: number, available: boolean) =>
  db.query(`update donors set available = $2 where user_id = $1`, [donorId, available]);

export const setLanguage = (db: DB, userId: number, lang: Lang) =>
  db.query(`update users set lang = $2 where id = $1`, [userId, lang]);

export const setEmailAlerts = (db: DB, userId: number, on: boolean) =>
  db.query(`update users set email_alerts = $2 where id = $1`, [userId, on]);

// ---------- Hospital staff ----------

export async function addStaff(db: DB, hospitalId: number, f: Fields): Promise<string> {
  const name = text(f.name, "Full name");
  const email = emailAddress(f.email);
  const hash = await hashPassword(newPassword(f.password));
  await db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    if ((await q.query(`select 1 from users where email = $1`, [email])).length)
      throw new UserError("That email already has an account. Use another one.");
    const added = await q.query(
      `insert into staff (hospital_id, name, email, password_hash) values ($1,$2,$3,$4) on conflict (email) do nothing returning id`,
      [hospitalId, name, email, hash]);
    if (!added.length) throw new UserError("That email already has an account. Use another one.");
    await log(q, hospitalId, `added ${name} to the staff`);
  });
  return name;
}

/** Ends a staff member's access at once. Their name stays on what they did. */
export async function removeStaff(db: DB, hospitalId: number, staffId: number) {
  await db.tx(async (q) => {
    const s = first(await q.query<{ name: string }>(
      `update staff set active = false, email = 'removed-' || id, password_hash = '' where id = $1 and hospital_id = $2 and active returning name`,
      [staffId, hospitalId]));
    if (!s) throw new UserError("That person is not on your staff list.");
    await q.query(`delete from sessions where staff_id = $1`, [staffId]);
    await log(q, hospitalId, `removed ${s.name} from the staff`);
  });
}

/** The hospital's main account sets a new password for someone who forgot theirs. */
export async function setStaffPassword(db: DB, hospitalId: number, staffId: number, password: unknown) {
  const hash = await hashPassword(newPassword(password));
  await db.tx(async (q) => {
    const s = first(await q.query<{ name: string }>(
      `update staff set password_hash = $3 where id = $1 and hospital_id = $2 and active returning name`, [staffId, hospitalId, hash]));
    if (!s) throw new UserError("That person is not on your staff list.");
    await q.query(`delete from sessions where staff_id = $1`, [staffId]);
    // They may be locked out because they lost their phone.
    await q.query(`delete from second_steps where staff_id = $1`, [staffId]);
    await log(q, hospitalId, `set a new password for ${s.name}`);
  });
}

export async function changeOwnStaffPassword(db: DB, staff: { id: number; email: string }, f: Fields) {
  const hash = await hashPassword(newPassword(f.new_password));
  await verifyPassword(db, staff.email, f.current_password, "Your current password is not correct.");
  await db.tx(async (q) => {
    await q.query(`update staff set password_hash = $2 where id = $1`, [staff.id, hash]);
    await q.query(`delete from sessions where staff_id = $1`, [staff.id]);
  });
}

/** Approves, rejects, suspends or restores a hospital. */
export async function reviewHospital(db: DB, adminId: number, hospitalId: number, approve: boolean) {
  await db.tx(async (q) => {
    if (approve && mailOn()) {
      const [u] = await q.query<{ ok: boolean }>(`select email_confirmed_at is not null ok from users where id = $1`, [hospitalId]);
      if (!u?.ok) throw new UserError("This hospital has not confirmed its email yet.");
    }
    const status = approve ? "verified" : "rejected";
    const rows = await q.query(
      `update hospitals set status = $2 where user_id = $1 and status <> $2 returning user_id`, [hospitalId, status]);
    if (!rows.length) throw new UserError("That hospital has already been reviewed.");
    await notify(q, [hospitalId], null, "review", approve
      ? "You are verified. You can now check requests, receive donors, and add your doctors and OPD."
      : "You are not verified, so your requests are hidden. Contact the Qatra team.");
    await log(q, adminId, `${approve ? "approved" : "refused or suspended"} hospital ${hospitalId}`);
  });
}

// ---------- Matching ----------

type Match = { user_id: number; blood: Candidate | null };

/** Everyone suitable for a request who has not been called for it, best first. Organs never match anyone. `most` stops the search early. */
async function matchingDonors(q: Q, r: BloodRequest, most: number | null = null): Promise<Match[]> {
  if (r.kind === "organ") return [];
  const rows = await q.query<Donor>(
    `select d.* from donors d join users u on u.id = d.user_id join users h on h.id = $1
     where u.country = h.country and lower(u.city) = lower(h.city) and d.available and d.user_id <> $2
       and $3 = any(d.gives) and ($6::text[] is null or d.blood_group = any($6))
       and not exists (select 1 from notifications n where n.request_id = $4 and n.kind = 'call' and n.user_id = d.user_id)
       and not exists (select 1 from pledges p where p.donor_id = d.user_id and p.status = 'pledged'
         and (p.request_id = $4 or ($5::boolean and p.kind in ('blood','platelets','plasma'))))
     order by d.user_id limit $7`,
    [r.hospital_id, r.requester_id, r.kind, r.id, isBloodKind(r.kind), isBloodKind(r.kind) ? donorsFor(r.blood_group!, r.kind) : null, most],
  );
  if (!isBloodKind(r.kind)) return rows.map((d) => ({ user_id: d.user_id, blood: null }));
  const donors = rows.map(asBloodDonor).filter((d) => d !== null);
  return rankDonors(donors, r.blood_group!, r.kind).map((blood) => ({ user_id: blood.user_id, blood }));
}

/** Keeps one press from emailing a whole city. The hospital can alert the next ones. */
export const CALL_AT_ONCE = 200;

/** Alerts the first of these donors, who come best match first. */
async function call(q: Q, r: BloodRequest, suitable: { user_id: number }[]) {
  const donors = suitable.slice(0, CALL_AT_ONCE);
  const [h] = await q.query<{ name: string }>(`select name from users where id = $1`, [r.hospital_id]);
  await notify(q, donors.map((d) => d.user_id), r.id, "call",
    `${r.urgency === "critical" ? "Critical: " : ""}${summary(r)} needed at ${h.name}. You can help.`);
  return donors.length;
}

/** The first alert: the best blood matches, or people nearby who offer this kind of help. */
async function callFirst(q: Q, r: BloodRequest) {
  const matches = await matchingDonors(q, r);
  if (!isBloodKind(r.kind)) return call(q, r, matches);
  return call(q, r, firstCall(matches.map((m) => m.blood!), r.blood_group!, r.urgency, r.units));
}

/** How many suitable donors have not been alerted yet, for the hospital's screen. In a big city the count stops early. */
export const waitingDonors = async (db: DB, r: BloodRequest) => 
  (await matchingDonors(db, r, 500)).length || (await matchingDonors(db, r)).length;

// ---------- Requests ----------

const lockRequest = async (q: Q, id: number) =>
  first(await q.query<BloodRequest>(`select * from requests where id = $1 for update`, [id]));

async function lockForHospital(q: Q, id: number, hospitalId: number) {
  const r = await lockRequest(q, id);
  if (!r || r.hospital_id !== hospitalId) throw new UserError("Request not found.");
  return r;
}

export async function requireVerified(q: Q, hospitalId: number) {
  const h = first(await q.query<{ status: string }>(`select status from hospitals where user_id = $1`, [hospitalId]));
  if (h?.status !== "verified") throw new UserError("Your hospital has not been verified yet.");
}

export async function createRequest(db: DB, user: User, f: Fields): Promise<number> {
  const own = user.role === "hospital";
  const hospitalId = own ? user.id : whole(f.hospital_id, "Hospital", 1, 2 ** 31 - 1);
  if (!isKind(f.kind)) throw new UserError("Choose what is needed.");
  const kind = f.kind;
  const organ = kind === "organ";
  const values = {
    patient: text(f.patient_name, "Patient name"),
    item: organ ? oneOf(f.organ, TRANSPLANTS, "organ") : KIND[kind].item ? text(f.item, KIND[kind].item, 80) : "",
    group: organ || isBloodKind(kind) ? group(f.blood_group) : null,
    units: organ ? 1 : whole(f.units, "Quantity", 1, KIND[kind].max),
    urgency: oneOf<Urgency>(f.urgency, ["critical", "urgent", "planned"], "urgency"),
    needed: organ ? null : date(f.needed_by, "Needed by"),
    note: String(f.note ?? "").trim().slice(0, 500),
  };
  if (values.needed && values.needed < todayAtLatest()) throw new UserError("The needed-by date has already passed.");
  if (values.needed && values.needed > addDays(today(), 90)) throw new UserError("Choose a date within the next 90 days.");

  return db.tx(async (q) => {
    await requireConfirmed(q, user.id);
    if (!own) {
      const [{ n }] = await q.query<{ n: number }>(
        `select count(*)::int n from requests where requester_id = $1 and created_at > now() - interval '1 day'`, [user.id]);
      if (n >= 10) throw new UserError("You have sent 10 requests today. Speak to the hospital if you need more.");
    }
    const h = first(await q.query<{ status: string; currency: string }>(
      `select status, currency from hospitals where user_id = $1`, [hospitalId]));
    if (h?.status !== "verified")
      throw new UserError(own ? "Your hospital has not been verified yet." : "Choose a hospital from the list.");
    const [r] = await q.query<BloodRequest>(
      `insert into requests (requester_id, hospital_id, patient_name, kind, item, blood_group, units, urgency, needed_by, note, status, currency)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
      [user.id, hospitalId, values.patient, kind, values.item, values.group, values.units, values.urgency,
        values.needed, values.note, own ? "open" : "pending", h.currency],
    );
    if (own) {
      await callFirst(q, r);
      await log(q, hospitalId, `opened request ${r.id}`);
    }
    else await notify(q, [hospitalId], r.id, "review", `New request to check: ${summary(r)} for ${r.patient_name}.`);
    return r.id;
  });
}

export async function verifyRequest(db: DB, hospitalId: number, id: number): Promise<number> {
  return db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const r = await lockForHospital(q, id, hospitalId);
    if (r.status !== "pending") throw new UserError("This request has already been checked.");
    if (r.needed_by && r.needed_by < todayAtLatest())
      throw new UserError("The needed-by date has passed. Reject this request instead.");
    await q.query(`update requests set status = 'open' where id = $1`, [id]);
    await log(q, hospitalId, `confirmed request ${id}`);
    await notify(q, [r.requester_id], id, "update", r.kind === "organ"
      ? "The hospital confirmed the case. Its transplant team will contact you."
      : "The hospital confirmed your request. Donors are being alerted.");
    return callFirst(q, r);
  });
}

export async function rejectRequest(db: DB, hospitalId: number, id: number, reasonInput: unknown) {
  const reason = text(reasonInput, "Reason", 300);
  await db.tx(async (q) => {
    const r = await lockForHospital(q, id, hospitalId);
    if (r.status !== "pending") throw new UserError("This request has already been checked.");
    await q.query(`update requests set status = 'rejected', reject_reason = $2 where id = $1`, [id, reason]);
    await log(q, hospitalId, `rejected request ${id}`);
    await notify(q, [r.requester_id], id, "update", `The hospital could not confirm your request: ${reason}`);
  });
}

export async function alertMore(db: DB, hospitalId: number, id: number): Promise<number> {
  return db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const r = await lockForHospital(q, id, hospitalId);
    if (!isLive(r)) throw new UserError("This request is no longer open.");
    const donors = await matchingDonors(q, r);
    if (!donors.length) throw new UserError("Every suitable donor in your city has already been alerted.");
    return call(q, r, donors);
  });
}

export async function releasePledges(q: Q, requestId: number, message: string) {
  const freed = await q.query<{ donor_id: number }>(
    `update pledges set status = 'released', closed_at = now()
     where request_id = $1 and status = 'pledged' returning donor_id`, [requestId],
  );
  await notify(q, freed.map((p) => p.donor_id), requestId, "update", message);
}

export async function closeRequest(db: DB, userId: number, id: number) {
  await db.tx(async (q) => {
    const r = await lockRequest(q, id);
    if (!r || (r.requester_id !== userId && r.hospital_id !== userId)) throw new UserError("Request not found.");
    if (r.status !== "open" && r.status !== "pending") throw new UserError("This request is already closed.");
    await q.query(`update requests set status = 'cancelled' where id = $1`, [id]);
    await log(q, userId, `closed request ${id}`);
    await releasePledges(q, id, "The request you accepted was closed, so you do not need to come. Thank you for offering.");
    const other = userId === r.requester_id ? r.hospital_id : r.requester_id;
    if (other !== userId) await notify(q, [other], id, "update", `The request for ${r.patient_name} (${summary(r)}) was closed.`);
  });
}

/** Adds units to a locked, open request and closes it when it is complete. */
async function fill(q: Q, r: BloodRequest, units: number) {
  const filled = r.units_filled + units;
  const done = filled >= r.units;
  await q.query(`update requests set units_filled = $2, status = $3 where id = $1`, [
    r.id, filled, done ? "fulfilled" : "open",
  ]);
  await notify(q, [r.requester_id], r.id, "update", done
    ? `Everything is secured for ${r.patient_name}: ${amount(r, r.units)}.`
    : `${amount(r, filled)} of ${amount(r, r.units)} secured for ${r.patient_name}.`);
  if (done) await releasePledges(q, r.id, "The patient now has everything needed, so you do not need to come. Thank you.");
}

// ---------- Donating ----------

const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const newCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");

export const VISIT_PARTS = ["morning", "afternoon", "evening"] as const;
export type VisitPart = (typeof VISIT_PARTS)[number];

/** When the donor plans to come: on or before the day the request ends. */
function visitFields(f: Fields, r: BloodRequest) {
  const on = date(f.visit_on, "The day you will come");
  if (on < todayAtLatest() || on > r.needed_by!) throw new UserError("Choose a day from today until the needed-by date.");
  return { on, part: oneOf<VisitPart>(f.visit_part, VISIT_PARTS, "time of day") };
}

export async function acceptRequest(db: DB, donorId: number, requestId: number, f: Fields) {
  if (!f.agree) throw new UserError("Confirm the statement first.");
  await db.tx(async (q) => {
    const r = await lockRequest(q, requestId);
    if (!r || r.kind === "organ" || !isLive(r)) throw new UserError("This request is no longer open.");
    await requireConfirmed(q, donorId);
    const h = first(await q.query<{ status: string }>(`select status from hospitals where user_id = $1`, [r.hospital_id]));
    if (h?.status !== "verified") throw new UserError("This request is no longer open.");
    const d = first(await q.query<Donor>(`select * from donors where user_id = $1 for update`, [donorId]));
    if (!d) throw new UserError("Only donors can accept a request.");

    if (isBloodKind(r.kind)) {
      const blood = asBloodDonor(d);
      if (!blood) throw new UserError("Add your blood group and health details on your profile first.");
      if (!canGive(blood.blood_group, r.blood_group!, r.kind))
        throw new UserError(`${blood.blood_group} ${KIND[r.kind].title.toLowerCase()} is not suitable for a ${r.blood_group} patient.`);
      const e = eligibility(blood, r.kind);
      if (!e.ok) throw new UserError(e.reason!);
    }

    const active = await q.query<{ request_id: number; donor_id: number; kind: Kind; quantity: number }>(
      `select request_id, donor_id, kind, quantity from pledges where status = 'pledged' and (donor_id = $1 or request_id = $2)`,
      [donorId, requestId],
    );
    const mine = active.filter((p) => p.donor_id === donorId);
    if (mine.some((p) => p.request_id === requestId)) throw new UserError("You have already offered to help here.");
    if (isBloodKind(r.kind) && mine.some((p) => isBloodKind(p.kind)))
      throw new UserError("You have already accepted a blood request. Finish or withdraw that one first.");
    const left = r.units - r.units_filled - active.filter((p) => p.request_id === requestId).reduce((n, p) => n + p.quantity, 0);
    if (left <= 0) throw new UserError("Enough donors have already offered. Thank you.");
    const quantity = isBloodKind(r.kind) ? 1 : whole(f.quantity, KIND[r.kind].quantity!, 1, left);

    const visit = visitFields(f, r);

    // "0" or nothing means that it does not come from the donor's list.
    let offer: number | null = null;
    if (Number(f.offer_id)) {
      const o = first(await q.query<{ id: number; quantity: number; currency: string }>(
        `select id, quantity, currency from offers where id = $1 and donor_id = $2 and kind = $3`, [whole(f.offer_id, "Your list", 1, 2 ** 31 - 1), donorId, r.kind]));
      if (!o) throw new UserError("That is no longer on your list.");
      // An amount in another currency cannot be compared, so the donor updates it themselves.
      if (r.kind !== "funds" || o.currency === r.currency) {
        if (quantity > o.quantity) throw new UserError(`Your list has only ${amount(r, o.quantity)} left of this.`);
        offer = o.id;
      }
    }

    await q.query(`insert into pledges (request_id, donor_id, kind, quantity, code, visit_on, visit_part, offer_id) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [requestId, donorId, r.kind, quantity, newCode(), visit.on, visit.part, offer]);
    await notify(q, [...new Set([r.requester_id, r.hospital_id])], requestId, "update",
      `A donor offered ${amount(r, quantity)} for ${r.patient_name}.`);
  });
}

export async function changeVisit(db: DB, donorId: number, requestId: number, f: Fields) {
  await db.tx(async (q) => {
    const r = await lockRequest(q, requestId);
    if (!r) throw new UserError("Request not found.");
    const visit = visitFields(f, r);
    const moved = await q.query(
      `update pledges set visit_on = $3, visit_part = $4, reminded = false
       where donor_id = $1 and request_id = $2 and status = 'pledged' returning id`, [donorId, requestId, visit.on, visit.part]);
    if (!moved.length) throw new UserError("You have no active offer here.");
    await notify(q, [r.hospital_id], r.id, "update", `A donor for ${r.patient_name} changed when they will come.`);
  });
}

export async function withdrawPledge(db: DB, donorId: number, requestId: number) {
  await db.tx(async (q) => {
    const p = first(await q.query<{ id: number }>(
      `update pledges set status = 'withdrawn', closed_at = now()
       where donor_id = $1 and request_id = $2 and status = 'pledged' returning id`, [donorId, requestId],
    ));
    if (!p) throw new UserError("You have no active offer to withdraw.");
    const [r] = await q.query<BloodRequest>(`select * from requests where id = $1`, [requestId]);
    await notify(q, [...new Set([r.requester_id, r.hospital_id])], r.id, "update",
      `A donor for ${r.patient_name} can no longer help. The place is open again.`);
  });
}

const cleanCode = (input: unknown) => String(input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export type DeskVisit = { code: string; name: string; phone: string; blood_group: Group | null; quantity: number; kind: Kind; item: string; currency: string; patient_name: string };

/** What the desk sees after typing a donor's code, before recording anything. */
export async function findVisit(db: DB, hospitalId: number, codeInput: unknown): Promise<DeskVisit | undefined> {
  return first(await db.query<DeskVisit>(
    `select p.code, u.name, u.phone, d.blood_group, p.quantity, r.kind, r.item, r.currency, r.patient_name
     from pledges p join requests r on r.id = p.request_id
     join users u on u.id = p.donor_id join donors d on d.user_id = p.donor_id
     where p.code = $1 and r.hospital_id = $2 and p.status = 'pledged'`, [cleanCode(codeInput), hospitalId]));
}

/** Whether a code was good but its visit is over, so that the desk does not say it is wrong. */
export const visitFinished = async (db: DB, hospitalId: number, codeInput: unknown) =>
  (await db.query(`select 1 from pledges p join requests r on r.id = p.request_id where p.code = $1 and r.hospital_id = $2 and p.status <> 'pledged'`,
    [cleanCode(codeInput), hospitalId])).length > 0;

/** Records what happened at the desk. Less than the promised quantity may arrive, never more. */
export async function checkInDonor(
  db: DB, hospitalId: number, codeInput: unknown, outcome: "donated" | "deferred", received?: unknown,
) {
  const code = cleanCode(codeInput);
  return db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const found = first(await q.query<{ request_id: number }>(
      `select p.request_id from pledges p join requests r on r.id = p.request_id
       where p.code = $1 and r.hospital_id = $2`, [code, hospitalId],
    ));
    if (!found) throw new UserError("No donor for this hospital has that code.");
    // Lock the request before the pledge, in the same order as every other flow.
    const r = await lockForHospital(q, found.request_id, hospitalId);
    const p = first(await q.query<{ donor_id: number; name: string; quantity: number }>(
      `select p.donor_id, p.quantity, u.name from pledges p join users u on u.id = p.donor_id
       where p.code = $1 and p.status = 'pledged' for update of p`, [code],
    ));
    if (!p) throw new UserError("That code has already been used or cancelled.");
    const blood = isBloodKind(r.kind);
    const quantity = outcome === "donated" && !blood && received !== undefined
      ? whole(received, "Quantity received", 1, p.quantity) : p.quantity;
    await q.query(`update pledges set status = $2, quantity = $3, closed_at = now() where code = $1`, [code, outcome, quantity]);
    await log(q, hospitalId, `${outcome === "donated" ? "recorded" : "refused"} a donation for request ${r.id}`);

    if (outcome === "donated") {
      await q.query(`update offers set quantity = greatest(0, quantity - $2) where id = (select offer_id from pledges where code = $1)`, [code, quantity]);
      if (blood) {
        const column = r.kind === "blood" ? "last_donation" : "last_apheresis";
        await q.query(`update donors set ${column} = $2 where user_id = $1`, [p.donor_id, today()]);
      }
      await notify(q, [p.donor_id], r.id, "update", blood
        ? "Thank you. Your donation was recorded, and your rest period starts today."
        : `Thank you. The hospital received ${amount(r, quantity)}.`);
      await fill(q, r, quantity);
    } else {
      await notify(q, [p.donor_id], r.id, "update", "Thank you for coming. The hospital could not accept your donation today.");
      await notify(q, [r.requester_id], r.id, "update", `One donation for ${r.patient_name} could not be accepted. The place is open again.`);
    }
    return p.name;
  });
}

// ---------- Organ donor cards ----------

export type OrganCard = { user_id: number; organs: string[]; kin_name: string; kin_phone: string; code: string };

export async function saveOrganCard(db: DB, userId: number, f: Fields) {
  if (!f.adult) throw new UserError("You must be 18 or older and have told your family.");
  await db.query(
    `insert into organ_cards (user_id, organs, kin_name, kin_phone, code) values ($1,$2,$3,$4,$5)
     on conflict (user_id) do update set organs = excluded.organs, kin_name = excluded.kin_name, kin_phone = excluded.kin_phone`,
    [userId, choices(f.organs, ORGANS, "Choose at least one organ."), text(f.kin_name, "Family member"), worldPhone(f.kin_phone), newCode()],
  );
}

export const removeOrganCard = (db: DB, userId: number) =>
  db.query(`delete from organ_cards where user_id = $1`, [userId]);

/** A verified hospital can open a card by its code. The card holder is always told. */
export async function openOrganCard(db: DB, hospital: User, codeInput: unknown) {
  await requireVerified(db, hospital.id);
  // Codes are short, so nobody may try them one after another.
  await limit(db, `card:${hospital.id}`, 20, 60);
  const card = first(await db.query<OrganCard & { name: string }>(
    `select c.*, u.name from organ_cards c join users u on u.id = c.user_id where c.code = $1`, [cleanCode(codeInput)]));
  if (!card) throw new UserError("No organ donor card has that code.");
  await notify(db, [card.user_id], null, "update", `${hospital.name} opened your organ donor card.`);
  await log(db, hospital.id, `opened the organ donor card of account ${card.user_id}`);
  return card;
}

// ---------- Stock ----------

export async function setStock(db: DB, hospitalId: number, groupInput: unknown, unitsInput: unknown) {
  await requireVerified(db, hospitalId);
  const g = group(groupInput);
  const units = whole(unitsInput, "Units", 0, 9999);
  await db.tx(async (q) => {
    await q.query(
      `insert into stock (hospital_id, blood_group, units) values ($1,$2,$3)
       on conflict (hospital_id, blood_group) do update set units = excluded.units`, [hospitalId, g, units]);
    await log(q, hospitalId, `set ${g} stock to ${units}`);
  });
}

export async function issueStock(db: DB, hospitalId: number, requestId: number, groupInput: unknown, unitsInput: unknown) {
  const g = group(groupInput);
  const units = whole(unitsInput, "Units", 1, 10);
  await db.tx(async (q) => {
    await requireVerified(q, hospitalId);
    const r = await lockForHospital(q, requestId, hospitalId);
    if (r.status !== "open") throw new UserError("This request is not open.");
    if (r.kind !== "blood") throw new UserError("Stock only covers blood requests.");
    if (!canGive(g, r.blood_group!)) throw new UserError(`${g} red cells are not suitable for a ${r.blood_group} patient.`);
    if (units > r.units - r.units_filled) throw new UserError(`Only ${r.units - r.units_filled} more needed.`);
    const taken = await q.query(
      `update stock set units = units - $3 where hospital_id = $1 and blood_group = $2 and units >= $3 returning units`,
      [hospitalId, g, units],
    );
    if (!taken.length) throw new UserError(`You do not have ${units} units of ${g} in stock.`);
    await log(q, hospitalId, `issued ${units} of ${g} from stock to request ${r.id}`);
    await fill(q, r, units);
  });
}
