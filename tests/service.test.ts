import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { addDays, today } from "../lib/blood";
import { openLocal, type DB } from "../lib/db";
import * as account from "../lib/account";
import { prepareDemo, resetStory } from "../lib/seed";
import * as offers from "../lib/offers";
import * as second from "../lib/second-step";
import { codeAt, matchCode, stepAt } from "../lib/totp";
import * as opd from "../lib/opd";
import { runDaily } from "../lib/daily";
import { toCsv } from "../lib/csv";
import { safeNext, withNext } from "../lib/next";
import * as s from "../lib/service";

const OK = { agree: "on", visit_on: today(), visit_part: "morning" };
let db: DB;
let hospital: s.User, other: s.User, family: s.User;
let admin = 0;
let n = 0;

const base = () => ({ email: `u${++n}@x.pk`, password: "password1", consent: "on", phone: "+92 300 1234567", country: "PK", city: "Karachi", type: "clinic", time_zone: "Asia/Karachi" });
const load = async (id: number) => (await db.query<s.User>(`select * from users where id = $1`, [id]))[0];
const donor = async (blood_group: string, extra = {}) =>
  s.register(db, { ...base(), role: "donor", gives: ["blood"], name: `Donor ${n}`, blood_group, gender: "male", dob: "1995-01-01", weight_kg: 70, ...extra });
const ask = (extra = {}, by = family) =>
  s.createRequest(db, by, { hospital_id: hospital.id, patient_name: "Test Patient", kind: "blood", blood_group: "B+", units: 1, urgency: "critical", needed_by: today(), ...extra });
const request = async (id: number) => (await db.query<s.BloodRequest>(`select * from requests where id = $1`, [id]))[0];
const pledge = async (donorId: number) =>
  (await db.query<{ code: string; status: string }>(`select code, status from pledges where donor_id = $1 order by id desc`, [donorId]))[0];
const alerted = async (id: number) =>
  (await db.query<{ user_id: number }>(`select user_id from notifications where request_id = $1 and kind = 'call' order by user_id`, [id])).map((r) => r.user_id);
const fails = (p: Promise<unknown>, message: RegExp) => assert.rejects(p, (e) => e instanceof s.UserError && message.test(e.message));

before(async () => { db = await openLocal(); });
after(() => db.close());
beforeEach(async () => {
  await db.query(`truncate users, attempts, daily_runs restart identity cascade`);
  const h = { role: "hospital", address: "Road 1", license_no: "L1", currency: "PKR" };
  hospital = await load(await s.register(db, { ...base(), ...h, name: "H1" }));
  other = await load(await s.register(db, { ...base(), ...h, name: "H2" }));
  admin = (await db.query<{ id: number }>(
    `insert into users (role, name, email, phone, country, city, password_hash) values ('admin','A','a@x.pk','-','-','-','') returning id`))[0].id;
  await s.reviewHospital(db, admin, hospital.id, true);
  await s.reviewHospital(db, admin, other.id, true);
  family = await load(await s.register(db, { ...base(), role: "requester", name: "Family" }));
});

test("request to donation, end to end", async () => {
  const d = await donor("O+");
  const id = await ask();
  await fails(s.acceptRequest(db, d, id, OK), /no longer open/);
  assert.deepEqual(await alerted(id), []);
  assert.equal(await s.verifyRequest(db, hospital.id, id), 1);
  await s.acceptRequest(db, d, id, OK);
  const { code } = await pledge(d);
  await fails(s.checkInDonor(db, other.id, code, "donated"), /No donor/);
  await s.checkInDonor(db, hospital.id, ` ${code.toLowerCase()} `, "donated");
  await fails(s.checkInDonor(db, hospital.id, code, "donated"), /already been used/);
  const r = await request(id);
  assert.equal(r.status, "fulfilled");
  assert.equal(r.units_filled, 1);
  // The donor is now resting, so cannot accept or be alerted again.
  const next = await ask({}, hospital);
  assert.deepEqual(await alerted(next), []);
  await fails(s.acceptRequest(db, d, next, OK), /recovering/);
});

test("only suitable donors are alerted", async () => {
  const good = await donor("B+");
  await donor("A+");
  const typed = await donor("B+", { city: " karachi " });
  await donor("B+", { city: "Lahore" });
  await donor("B+", { country: "GB" });
  await donor("B+", { weight_kg: 45 });
  await donor("B+", { last_donation: addDays(today(), -10) });
  await s.setAvailable(db, await donor("B+"), false);
  assert.deepEqual(await alerted(await ask({}, hospital)), [good, typed]);
});

test("a hospital can widen a call without alerting anyone twice", async () => {
  const ids: number[] = [];
  for (let i = 0; i < 5; i++) ids.push(await donor("O+"));
  const id = await ask({ urgency: "urgent" }, hospital);
  assert.equal((await alerted(id)).length, 3);
  assert.equal(await s.alertMore(db, hospital.id, id), 2);
  assert.deepEqual(await alerted(id), ids);
  await fails(s.alertMore(db, hospital.id, id), /already been alerted/);
});

test("two donors cannot take the last place, and one donor cannot take two", async () => {
  const [a, b] = [await donor("B+"), await donor("B+")];
  const id = await ask({}, hospital);
  const results = await Promise.allSettled([s.acceptRequest(db, a, id, OK), s.acceptRequest(db, b, id, OK)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await fails(s.acceptRequest(db, a, await ask({}, hospital), OK), /already accepted/);
});

test("withdrawing or being deferred reopens the place", async () => {
  const [a, b] = [await donor("B+"), await donor("B+")];
  const id = await ask({}, hospital);
  await s.acceptRequest(db, a, id, OK);
  await s.withdrawPledge(db, a, id);
  await s.acceptRequest(db, b, id, OK);
  await s.checkInDonor(db, hospital.id, (await pledge(b)).code, "deferred");
  assert.equal((await request(id)).units_filled, 0);
  await s.acceptRequest(db, a, id, OK);
});

test("stock covers a request, checks compatibility, and releases donors", async () => {
  const d = await donor("B+");
  const id = await ask({ units: 2 }, hospital);
  await s.acceptRequest(db, d, id, OK);
  await s.setStock(db, hospital.id, "O-", 2);
  await s.setStock(db, hospital.id, "A+", 5);
  await fails(s.issueStock(db, hospital.id, id, "A+", 1), /not suitable/);
  await fails(s.issueStock(db, hospital.id, id, "O-", 3), /Only 2 more/);
  await fails(s.issueStock(db, hospital.id, id, "B+", 1), /do not have/);
  await s.issueStock(db, hospital.id, id, "O-", 2);
  assert.equal((await request(id)).status, "fulfilled");
  assert.equal((await pledge(d)).status, "released");
  assert.equal((await db.query<{ units: number }>(`select units from stock where blood_group = 'O-'`))[0].units, 0);
});

test("only the right people can act on a request", async () => {
  const id = await ask();
  await fails(s.verifyRequest(db, other.id, id), /not found/);
  await fails(s.rejectRequest(db, other.id, id, "no"), /not found/);
  await fails(s.closeRequest(db, other.id, id), /not found/);
  await s.closeRequest(db, family.id, id);
  await fails(s.verifyRequest(db, hospital.id, id), /already been checked/);
});

test("unverified hospitals cannot receive requests", async () => {
  const h = await s.register(db, { ...base(), role: "hospital", name: "H3", address: "x", license_no: "y", currency: "PKR" });
  await fails(ask({ hospital_id: h }), /Choose a hospital/);
  await fails(s.setStock(db, h, "O+", 5), /not been verified/);
});

test("people cannot register as admin, and bad input is refused", async () => {
  await fails(s.register(db, { ...base(), role: "admin", name: "X" }), /account type/);
  await fails(ask({ units: 11 }), /Quantity/);
  await fails(ask({ needed_by: "2026-02-31" }), /valid date/);
  await fails(ask({ needed_by: addDays(today(), -1) }), /already passed/);
});

test("a donor cannot edit away a recorded donation", async () => {
  const d = await donor("B+");
  await s.acceptRequest(db, d, await ask({}, hospital), OK);
  await s.checkInDonor(db, hospital.id, (await pledge(d)).code, "donated");
  await fails(s.updateDonor(db, d, { name: "Donor", gives: ["blood"], weight_kg: 70, last_donation: "", country: "PK", city: "Karachi", phone: "+92 300 1234567" }), /more recent/);
});

test("login checks the password and slows down guessing", async () => {
  assert.deepEqual(await s.login(db, family.email.toUpperCase(), "password1"), { userId: family.id, staffId: null });
  for (let i = 0; i < 8; i++) await fails(s.login(db, family.email, "wrong"), /do not match/);
  await fails(s.login(db, family.email, "password1"), /Too many/);
});

test("money is pledged in parts, recorded as received, and never overshoots", async () => {
  const [a, b] = [await donor("", { gives: ["funds"] }), await donor("", { gives: ["funds", "medicine"] })];
  const id = await ask({ kind: "funds", item: "Dialysis", units: 10000 }, hospital);
  assert.deepEqual(await alerted(id), [a, b]);
  await s.acceptRequest(db, a, id, { ...OK, quantity: 6000 });
  await fails(s.acceptRequest(db, a, id, { ...OK, quantity: 10 }), /already offered/);
  await fails(s.acceptRequest(db, b, id, { ...OK, quantity: 4001 }), /from 1 to 4000/);
  await s.acceptRequest(db, b, id, { ...OK, quantity: 4000 });
  const { code } = await pledge(a);
  await fails(s.checkInDonor(db, hospital.id, code, "donated", 6001), /from 1 to 6000/);
  await s.checkInDonor(db, hospital.id, code, "donated", 5000);
  assert.equal((await request(id)).units_filled, 5000);
  await s.checkInDonor(db, hospital.id, (await pledge(b)).code, "donated");
  await s.acceptRequest(db, a, id, { ...OK, quantity: 1000 });
  await s.checkInDonor(db, hospital.id, (await pledge(a)).code, "donated", 1000);
  assert.equal((await request(id)).status, "fulfilled");
});

test("people who only give goods cannot take a blood request", async () => {
  const d = await donor("", { gives: ["equipment"] });
  const id = await ask({}, hospital);
  assert.deepEqual(await alerted(id), []);
  await fails(s.acceptRequest(db, d, id, OK), /Add your blood group/);
  await s.updateDonor(db, d, { name: "Donor", gives: ["blood"], blood_group: "B+", gender: "male", dob: "1995-01-01", weight_kg: 70, country: "PK", city: "Karachi", phone: "+92 300 1234567" });
  await s.acceptRequest(db, d, id, OK);
});

test("platelet donors rest four weeks but keep their blood record", async () => {
  const d = await donor("B+", { gives: ["platelets"], last_donation: addDays(today(), -40) });
  const id = await ask({ kind: "platelets" }, hospital);
  await fails(s.acceptRequest(db, d, await ask({}, hospital), OK), /recovering/);
  await s.acceptRequest(db, d, id, OK);
  await s.checkInDonor(db, hospital.id, (await pledge(d)).code, "donated");
  const [row] = await db.query<s.Donor>(`select * from donors where user_id = $1`, [d]);
  assert.equal(row.last_donation, addDays(today(), -40));
  assert.equal(row.last_apheresis, today());
});

test("organ requests alert nobody and cannot be accepted", async () => {
  const d = await donor("B+", { gives: ["blood", "platelets", "plasma", "funds", "medicine", "equipment"] });
  const id = await ask({ kind: "organ", organ: "Kidney", needed_by: undefined });
  assert.equal(await s.verifyRequest(db, hospital.id, id), 0);
  assert.deepEqual(await alerted(id), []);
  await fails(s.acceptRequest(db, d, id, OK), /no longer open/);
  await fails(donor("B+", { gives: ["organ"] }), /at least one thing/);
});

test("organ cards open by code for verified hospitals, and the holder is told", async () => {
  const d = await donor("B+");
  const card = { organs: ["Kidney"], kin_name: "Brother", kin_phone: "+92 300 1234567" };
  await fails(s.saveOrganCard(db, d, card), /18 or older/);
  await s.saveOrganCard(db, d, { ...card, adult: "on" });
  const [{ code }] = await db.query<{ code: string }>(`select code from organ_cards`);
  const h3 = await load(await s.register(db, { ...base(), role: "hospital", name: "H3", address: "x", license_no: "y", currency: "PKR" }));
  await fails(s.openOrganCard(db, h3, code), /not been verified/);
  assert.equal((await s.openOrganCard(db, hospital, code)).kin_name, "Brother");
  const told = await db.query(`select 1 from notifications where user_id = $1 and body like '%opened your organ%'`, [d]);
  assert.equal(told.length, 1);
  await s.removeOrganCard(db, d);
  await fails(s.openOrganCard(db, hospital, code), /No organ donor card/);
});

test("a request uses its hospital's currency, and the new kinds work", async () => {
  const d = await donor("", { gives: ["milk", "volunteer"] });
  const money = await ask({ kind: "funds", item: "Dialysis", units: 10 }, hospital);
  assert.equal((await db.query<{ currency: string }>(`select currency from requests where id = $1`, [money]))[0].currency, "PKR");
  for (const extra of [{ kind: "milk", units: 500 }, { kind: "volunteer", item: "Reading to children", units: 5 }]) {
    const id = await ask(extra, hospital);
    assert.deepEqual(await alerted(id), [d]);
    await s.acceptRequest(db, d, id, { ...OK, quantity: extra.units });
  }
  await fails(s.register(db, { ...base(), role: "requester", name: "X", country: "XX" }), /country/);
});

test("each account changes only its own allowed profile fields", async () => {
  const f = { name: "New Name", phone: "+44 20 7946 0000", country: "GB", city: "London", address: "Road 2", time_zone: "Asia/Karachi", currency: "GBP" };
  await s.updateProfile(db, family, f);
  const { name, country, city } = await load(family.id);
  assert.deepEqual({ name, country, city }, { name: "New Name", country: "GB", city: "London" });
  // An approved hospital keeps its approved name and place.
  await s.updateProfile(db, hospital, f);
  const h = await load(hospital.id);
  assert.deepEqual([h.name, h.city, h.phone], ["H1", "Karachi", f.phone]);
});

test("changing login details needs the current password and ends other sessions", async () => {
  await db.query(`insert into sessions values ('x', $1, now() + interval '1 day')`, [family.id]);
  const change = { email: "new@x.pk", new_password: "password2", current_password: "password1" };
  await fails(s.changeLogin(db, family, { ...change, current_password: "wrong" }), /not correct/);
  await fails(s.changeLogin(db, family, { ...change, email: hospital.email }), /already uses/);
  await fails(s.changeLogin(db, family, { ...change, new_password: "short" }), /at least 8/);
  await s.changeLogin(db, family, change);
  assert.equal((await db.query(`select 1 from sessions where user_id = $1`, [family.id])).length, 0);
  assert.equal((await s.login(db, "new@x.pk", "password2")).userId, family.id);
  await fails(s.login(db, "new@x.pk", "password1"), /do not match/);
});

test("the demo fills an empty database once and keeps its dates current", async () => {
  await db.query(`truncate users restart identity cascade`);
  await prepareDemo(db);
  const total = async () => (await db.query<{ n: number }>(`select count(*)::int n from requests where status in ('open','pending')`))[0].n;
  const before = await total();
  await db.query(`update requests set needed_by = '2020-01-01' where needed_by is not null`);
  await prepareDemo(db);
  assert.equal(await total(), before);
  const late = await db.query(`select 1 from requests where status in ('open','pending') and needed_by < $1`, [today()]);
  assert.equal(late.length, 0);
  // The queue and the patient's visit come back once their day has passed.
  await db.query(`update appointments set day = day - 30`);
  await prepareDemo(db);
  const next = await db.query(`select 1 from appointments where status = 'booked' and day >= $1`, [today()]);
  assert.equal(next.length, 4);
  assert.ok((await db.query(`select 1 from offers`)).length >= 10);
  // The story can be played again and again.
  const [ayesha] = await db.query<{ id: number }>(`select id from users where email = 'donor@qatra.example'`);
  for (let i = 0; i < 12; i++) {
    await resetStory(db);
    const [r] = await db.query<s.BloodRequest>(`select * from requests where patient_name = 'Khadija Bibi' and status = 'pending' and kind = 'blood'`);
    await s.verifyRequest(db, r.hospital_id, r.id);
    await s.acceptRequest(db, ayesha.id, r.id, OK);
    await s.checkInDonor(db, r.hospital_id, (await pledge(ayesha.id)).code, "donated");
    await db.query(`update pledges set closed_at = closed_at - interval '2 hours' where request_id = $1`, [r.id]);
  }
});

test("a suspended hospital takes no donors until it is restored", async () => {
  const d = await donor("B+");
  const id = await ask({}, hospital);
  await s.reviewHospital(db, admin, hospital.id, false);
  await fails(s.acceptRequest(db, d, id, OK), /no longer open/);
  await fails(s.setStock(db, hospital.id, "O+", 1), /not been verified/);
  await s.reviewHospital(db, admin, hospital.id, true);
  await s.acceptRequest(db, d, id, OK);
});

test("deleting an account removes personal details and frees the places it held", async () => {
  const d = await donor("B+");
  const offered = await ask({}, hospital);
  await s.acceptRequest(db, d, offered, OK);
  const user = await load(d);
  await fails(account.deleteAccount(db, user, { current_password: "wrong" }), /not correct/);
  await account.deleteAccount(db, user, { current_password: "password1" });
  assert.equal((await pledge(d)).status, "withdrawn");
  const [gone] = await db.query<Record<string, unknown>>(`select u.name, u.phone, d.blood_group, d.dob from users u join donors d on d.user_id = u.id where u.id = $1`, [d]);
  assert.deepEqual(gone, { name: "Deleted account", phone: "-", blood_group: null, dob: null });
  await fails(s.login(db, user.email, "password1"), /do not match/);
  await fails(s.login(db, `deleted-${d}`, ""), /do not match/);

  const mine = await ask();
  await account.deleteAccount(db, family, { current_password: "password1" });
  const r = await request(mine);
  assert.deepEqual([r.status, r.patient_name], ["cancelled", "Removed"]);
  assert.equal((await db.query(`select 1 from notifications where body like '%Test Patient%' and request_id = $1`, [mine])).length, 0);
  await fails(account.deleteAccount(db, hospital, { current_password: "password1" }), /Contact/);
});

test("the first admin comes from settings, and only the first", async () => {
  await db.query(`delete from users where role = 'admin'`).catch(() => db.query(`truncate users restart identity cascade`));
  process.env.ADMIN_EMAIL = "Boss@x.pk";
  process.env.ADMIN_PASSWORD = "a long password";
  await account.ensureAdmin(db);
  process.env.ADMIN_EMAIL = "second@x.pk";
  await account.ensureAdmin(db);
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  assert.deepEqual(await db.query(`select email from users where role = 'admin'`), [{ email: "boss@x.pk" }]);
  await s.login(db, "boss@x.pk", "a long password");
});

test("signing up needs consent, and repeated attempts are limited", async () => {
  await fails(s.register(db, { ...base(), consent: undefined, role: "requester", name: "X" }), /privacy/);
  await s.limit(db, "k", 1, 60);
  await fails(s.limit(db, "k", 1, 60), /Too many/);
  for (let i = 0; i < 10; i++) await ask();
  await fails(ask(), /10 requests today/);
});

test("staff log in for their own hospital, are named in the activity, and can be removed", async () => {
  const f = { name: "Nurse Rabia", email: "Rabia@x.pk", password: "password1" };
  await s.addStaff(db, hospital.id, f);
  await fails(s.addStaff(db, other.id, f), /already has an account/);
  await fails(s.addStaff(db, hospital.id, { ...f, email: family.email }), /already has an account/);
  await fails(s.register(db, { ...base(), role: "requester", name: "X", email: "rabia@x.pk" }), /already has an account/);
  await fails(s.changeLogin(db, family, { email: "rabia@x.pk", current_password: "password1" }), /already uses/);

  const login = await s.login(db, "rabia@x.pk", "password1");
  assert.equal(login.userId, hospital.id);
  await s.actingStaff.run(login.staffId, () => s.setStock(db, hospital.id, "O+", 4));
  const [last] = await db.query(`select st.name, a.action from activity a join staff st on st.id = a.staff_id order by a.id desc limit 1`);
  assert.deepEqual(last, { name: "Nurse Rabia", action: "set O+ stock to 4" });

  await fails(s.removeStaff(db, other.id, login.staffId!), /not on your staff list/);
  await fails(s.setStaffPassword(db, other.id, login.staffId!, "password9"), /not on your staff list/);
  await s.setStaffPassword(db, hospital.id, login.staffId!, "password2");
  await fails(s.login(db, "rabia@x.pk", "password1"), /do not match/);
  await db.query(`insert into sessions (token_hash, user_id, staff_id, expires_at) values ('s', $1, $2, now() + interval '1 day')`, [hospital.id, login.staffId]);
  await s.removeStaff(db, hospital.id, login.staffId!);
  assert.equal((await db.query(`select 1 from sessions`)).length, 0);
  await fails(s.login(db, "rabia@x.pk", "password2"), /do not match/);
  await s.addStaff(db, hospital.id, f);
});

test("a donor says when they will come, and can change it", async () => {
  const id = await ask({ needed_by: addDays(today(), 3) }, hospital);
  const d = await donor("B+");
  await fails(s.acceptRequest(db, d, id, { agree: "on" }), /not a valid date/);
  await fails(s.acceptRequest(db, d, id, { ...OK, visit_on: addDays(today(), 4) }), /needed-by/);
  await fails(s.acceptRequest(db, d, id, { ...OK, visit_part: "midnight" }), /time of day/);
  await s.acceptRequest(db, d, id, OK);
  await s.changeVisit(db, d, id, { visit_on: addDays(today(), 2), visit_part: "evening" });
  const [p] = await db.query(`select visit_on, visit_part from pledges`);
  assert.deepEqual(p, { visit_on: addDays(today(), 2), visit_part: "evening" });
  await fails(s.changeVisit(db, await donor("B+"), id, OK), /no active offer/);
});

test("the daily jobs remind donors and close old requests, once a day", async () => {
  const reminders = async (id: number) => (await db.query<{ body: string }>(`select body from notifications where user_id = $1 and kind = 'remind'`, [id])).map((r) => r.body);
  const id = await ask({ needed_by: addDays(today(), 3), units: 2 }, hospital);
  const [coming, given] = [await donor("B+"), await donor("B+")];
  await s.acceptRequest(db, coming, id, { ...OK, visit_on: addDays(today(), 1) });
  await s.acceptRequest(db, given, id, OK);
  await s.checkInDonor(db, hospital.id, (await pledge(given)).code, "donated");

  assert.equal(await runDaily(db), true);
  assert.equal(await runDaily(db), false);
  assert.match((await reminders(coming))[0], /tomorrow/);
  assert.equal((await reminders(given)).length, 0);

  await db.query(`update donors set last_donation = $2 where user_id = $1`, [given, addDays(today(), -200)]);
  await db.query(`update requests set needed_by = $2 where id = $1`, [id, addDays(today(), -5)]);
  await runDaily(db, addDays(today(), 1));
  await runDaily(db, addDays(today(), 2));
  assert.deepEqual(await reminders(given), ["Your rest period is over, so you can give blood again."]);
  assert.equal((await reminders(coming)).length, 1);
  assert.equal((await request(id)).status, "cancelled");
  assert.equal((await pledge(coming)).status, "released");
});

test("downloads cannot run formulas, and keep commas and phone numbers", () => {
  const csv = toCsv([["a", "Name"], ["b", "Phone"]], [{ a: '=HYPERLINK("x"),y', b: "+92 300 1" }, { a: null, b: "-5" }]);
  assert.equal(csv, `\uFEFFName,Phone\r\n"'=HYPERLINK(""x""),y",+92 300 1\r\n,-5\r\n`);
});

const ALL_DAY = { name: "Children", days: ["0", "1", "2", "3", "4", "5", "6"], starts: "00:00", ends: "23:59", capacity: 2 };
const openOpd = async (extra = {}) => {
  await opd.saveOpd(db, hospital.id, { ...ALL_DAY, ...extra });
  return (await opd.opdsOf(db, hospital.id)).at(-1)!;
};
const bookFor = (id: number, patient_name: string, day: string, by = family) => opd.book(db, by, id, { patient_name, phone: "+92 300 1234567", day });

test("OPD places: tokens in order, never over the daily number, and only on open days", async () => {
  const o = await openOpd();
  const now = opd.clock("Asia/Karachi").day;
  const day = addDays(now, 1);
  const results = await Promise.allSettled(["A", "B", "C", "D"].map((p) => bookFor(o.id, p, day)));
  assert.deepEqual(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])).sort(), [1, 2]);
  await fails(bookFor(o.id, "E", day), /full/);
  await fails(bookFor(o.id, "E", addDays(now, 31)), /next 30 days/);
  await fails(bookFor(o.id, "E", addDays(now, -1)), /next 30 days/);
  await fails(bookFor(o.id, "E", addDays(now, 2), hospital), /as a patient/);
  await bookFor(o.id, "E", addDays(now, 2));
  await fails(bookFor(o.id, "e", addDays(now, 2)), /already has a place/);
  const days = (await opd.openDays(db, o, "Asia/Karachi")).map((d) => d.day);
  assert.ok(!days.includes(day) && days.includes(addDays(now, 2)));

  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const other2 = await openOpd({ name: "Eyes", days: [String((weekday + 1) % 7)] });
  await fails(bookFor(other2.id, "A", day), /closed on that day/);
  await fails(opd.saveOpd(db, hospital.id, { ...ALL_DAY, days: [] }), /day of the week/);
  await fails(opd.saveOpd(db, hospital.id, { ...ALL_DAY, starts: "14:00", ends: "09:00" }), /closing time/);
  await fails(opd.saveOpd(db, other.id, ALL_DAY, o.id), /not found/);
});

test("the OPD queue calls in order, tells patients, and corrects mistakes", async () => {
  const o = await openOpd({ capacity: 10 });
  const now = opd.clock("Asia/Karachi").day;
  for (const p of ["A", "B", "C"]) await bookFor(o.id, p, now);
  assert.equal(await opd.addWalkIn(db, hospital.id, o.id, { patient_name: "Walk" }), 4);
  await fails(opd.callNext(db, other.id, o.id, 0), /not open/);

  assert.equal(await opd.callNext(db, hospital.id, o.id, 0), 1);
  await fails(opd.callNext(db, hospital.id, o.id, 0), /just moved the queue/);
  const told = (await db.query<{ body: string }>(`select body from notifications where user_id = $1 and kind = 'opd' order by id`, [family.id])).map((n) => n.body);
  assert.match(told[0], /A's turn: token 1/);
  assert.match(told[1], /ahead of C/);
  const place = async (token: number) => (await opd.queueOf(db, o.id, now)).find((a) => a.token === token)!;
  await opd.setPlace(db, hospital.id, (await place(1)).id, "missed");
  assert.equal(await opd.callNext(db, hospital.id, o.id, 0), 2);
  await opd.setPlace(db, hospital.id, (await place(1)).id, "booked");
  await fails(opd.setPlace(db, other.id, (await place(1)).id, "seen"), /not open/);
  assert.equal(await opd.callNext(db, hospital.id, o.id, 2), 1);
  assert.equal((await place(2)).status, "seen");
  await fails(opd.cancelBooking(db, family.id, (await place(1)).id), /no longer/);
  await opd.cancelBooking(db, family.id, (await place(3)).id);
  assert.equal(await opd.callNext(db, hospital.id, o.id, 1), 4);
  assert.equal(await opd.callNext(db, hospital.id, o.id, 4), null);
});

test("cancelling an OPD day tells patients and stops booking, and reminders go out once", async () => {
  const o = await openOpd({ capacity: 10 });
  const now = opd.clock("Asia/Karachi").day;
  const [soon, later] = [addDays(today(), 1), addDays(now, 5)];
  await bookFor(o.id, "A", soon);
  await bookFor(o.id, "B", later);
  await runDaily(db);
  const news = async () => (await db.query<{ body: string }>(`select body from notifications where user_id = $1 and kind = 'opd' order by id`, [family.id])).map((n) => n.body);
  assert.equal((await news()).filter((b) => /^Reminder/.test(b)).length, 1);
  assert.equal(await opd.closeDay(db, hospital.id, o.id, later), 1);
  assert.match((await news()).at(-1)!, /cancelled the Children OPD/);
  await fails(bookFor(o.id, "B", later), /closed on that day/);
  await opd.reopenDay(db, hospital.id, o.id, later);
  assert.equal(await bookFor(o.id, "B", later), 2);
  await account.deleteAccount(db, family, { current_password: "password1" });
  assert.equal((await db.query(`select 1 from appointments where patient_name <> 'Removed' or status = 'booked' or phone <> ''`)).length, 0);
  await opd.removeOpd(db, hospital.id, o.id);
  assert.equal((await opd.opdsOf(db, hospital.id)).length, 0);
});

test("the hospital's own clock decides the day, and times are spread over the session", () => {
  const at = new Date("2026-03-01T20:30:00Z");
  assert.deepEqual(opd.clock("Asia/Karachi", at), { day: "2026-03-02", time: "01:30" });
  assert.deepEqual(opd.clock("America/Los_Angeles", at), { day: "2026-03-01", time: "12:30" });
  const o = { starts: "09:00", ends: "13:00", capacity: 24 } as opd.Opd;
  assert.deepEqual([1, 2, 24, 90].map((t) => opd.expectedTime(o, t)), ["09:00", "09:10", "12:50", "13:00"]);
});

test("dropping a weekday from an OPD cancels only the bookings on it", async () => {
  const o = await openOpd({ capacity: 10 });
  const now = opd.clock("Asia/Karachi").day;
  const [a, b] = [addDays(now, 1), addDays(now, 2)];
  await bookFor(o.id, "A", a);
  await bookFor(o.id, "B", b);
  const dropped = new Date(`${a}T00:00:00Z`).getUTCDay();
  await opd.saveOpd(db, hospital.id, { ...ALL_DAY, days: ALL_DAY.days.filter((d) => Number(d) !== dropped) }, o.id);
  assert.deepEqual(await db.query(`select patient_name, status from appointments order by token, patient_name`), [
    { patient_name: "A", status: "cancelled" }, { patient_name: "B", status: "booked" }]);
});

test("phone numbers for accounts need a country code", async () => {
  assert.equal(s.worldPhone("0092 300 1234567"), "+92 300 1234567");
  assert.equal(s.worldPhone("+44 20 7946 0000"), "+44 20 7946 0000");
  await fails((async () => s.worldPhone("0300 1234567"))(), /country code/);
});

test("logging in returns only to pages of this site", () => {
  assert.equal(safeNext("/requests/12"), "/requests/12");
  assert.equal(safeNext("/hospitals/3"), "/hospitals/3");
  for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/requests/1/../../x", "/requests/1\n", "/requests/1?x=//evil.example", "/logout", "", undefined, ["/requests/1"]])
    assert.equal(safeNext(bad), undefined, String(bad));
  assert.equal(withNext("/register?role=donor", "/requests/1"), "/register?role=donor&next=%2Frequests%2F1");
  assert.equal(withNext("/login"), "/login");
});

const DOCTOR = { name: "Skin", doctor: "Dr A", days: ["0", "1", "2", "3", "4", "5", "6"], starts: "09:00", ends: "10:00", slot_minutes: "20" };
const openDoctor = async (extra = {}) => {
  await opd.saveOpd(db, hospital.id, { ...DOCTOR, ...extra });
  return (await opd.findDoctors(db, {})).at(-1)!;
};
const timeWith = (id: number, patient_name: string, day: string, time: string, by = family) => opd.book(db, by, id, { patient_name, phone: "+92 300 1234567", day, time });
const timesOn = async (id: number, day: string) => (await opd.openTimes(db, [(await opd.opdById(db, id))!])).get(id)!.find((d) => d.day === day)?.times ?? [];
const newsFor = async (id: number) => (await db.query<{ body: string }>(`select body from notifications where user_id = $1 and kind = 'opd' order by id`, [id])).map((n) => n.body);

test("a doctor's time goes to one patient only, and only real times can be booked", async () => {
  const o = await openDoctor();
  const day = addDays(opd.clock("Asia/Karachi").day, 1);
  assert.deepEqual(await timesOn(o.id, day), ["09:00", "09:20", "09:40"]);
  const race = await Promise.allSettled(["A", "B", "C"].map((p) => timeWith(o.id, p, day, "09:20")));
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(await timesOn(o.id, day), ["09:00", "09:40"]);
  for (const bad of ["09:10", "10:00", "08:40", "nonsense"]) await fails(timeWith(o.id, "D", day, bad), /no longer free/);
  await fails(timeWith(o.id, "D", day, ""), /Choose a time/);
  await fails(timeWith(o.id, "D", addDays(day, 31), "09:00"), /next 30 days/);
  await fails(opd.saveOpd(db, hospital.id, { ...DOCTOR, slot_minutes: "90" }), /shorter than one visit/);
  await fails(opd.saveOpd(db, hospital.id, { ...DOCTOR, doctor: "" }), /Doctor is required/);
  await fails(opd.saveOpd(db, hospital.id, { ...DOCTOR, slot_minutes: "", capacity: 5 }, o.id), /not found/);
});

test("free times leave out the past and anything a longer booking covers", () => {
  const o = { starts: "09:00", ends: "11:00", slot_minutes: 30 };
  const now = { day: "2026-03-02", time: "09:30" };
  assert.deepEqual(opd.freeTimes(o, "2026-03-02", now, []), ["10:00", "10:30"]);
  assert.deepEqual(opd.freeTimes(o, "2026-03-03", now, [{ due: "09:20", minutes: 20 }]), ["10:00", "10:30"]);
  assert.deepEqual(opd.freeTimes(o, "2026-03-03", now, [{ due: "09:30", minutes: 0 }]), ["09:00", "09:30", "10:00", "10:30"]);
});

test("moving an appointment frees the old time, and only its owner can move it", async () => {
  const o = await openDoctor();
  const [a, b] = [1, 2].map((n) => addDays(opd.clock("Asia/Karachi").day, n));
  await timeWith(o.id, "A", a, "09:00");
  await timeWith(o.id, "B", a, "09:20");
  const [mine] = (await opd.placesOf(db, family.id)).filter((p) => p.patient_name === "A");
  await fails(opd.moveBooking(db, family.id, mine.place_id, { day: a, time: "09:20" }), /no longer free/);
  await fails(opd.moveBooking(db, hospital.id, mine.place_id, { day: b, time: "09:00" }), /can no longer be moved/);
  await opd.moveBooking(db, family.id, mine.place_id, { day: a, time: "09:40" });
  assert.deepEqual(await timesOn(o.id, a), ["09:00"]);
  await opd.moveBooking(db, family.id, mine.place_id, { day: b, time: "09:00" });
  assert.deepEqual(await timesOn(o.id, a), ["09:00", "09:40"]);
  assert.deepEqual(await timesOn(o.id, b), ["09:20", "09:40"]);
  await opd.cancelBooking(db, family.id, mine.place_id);
  await fails(opd.moveBooking(db, family.id, mine.place_id, { day: a, time: "09:00" }), /can no longer be moved/);
});

test("staff book follow-ups and cancel single bookings, and the patient is told", async () => {
  const o = await openDoctor();
  const [a, b] = [1, 2].map((n) => addDays(opd.clock("Asia/Karachi").day, n));
  await timeWith(o.id, "A", a, "09:00");
  const [first] = await opd.queueOf(db, o.id, a);
  await fails(opd.bookForPatient(db, other.id, o.id, { from: first.id, day: b, time: "09:00" }), /not open/);
  const made = await opd.bookForPatient(db, hospital.id, o.id, { from: first.id, patient_name: "Ignored", day: b, time: "09:00" });
  assert.deepEqual(made, { day: b, time: "09:00", token: 1 });
  assert.match((await newsFor(family.id)).at(-1)!, /booked A with Dr A .* at 09:00/);
  await opd.bookForPatient(db, hospital.id, o.id, { patient_name: "Caller", day: b, time: "09:20" });
  await fails(opd.cancelForPatient(db, other.id, first.id), /not open/);
  await opd.cancelForPatient(db, hospital.id, first.id);
  assert.match((await newsFor(family.id)).at(-1)!, /had to cancel A's appointment/);
  await fails(opd.cancelForPatient(db, hospital.id, first.id), /already changed/);
  assert.deepEqual((await opd.queueOf(db, o.id, b)).map((x) => x.patient_name), ["A", "Caller"]);
});

test("changing a doctor's hours cancels only what no longer fits, and the name stays while patients are booked", async () => {
  const o = await openDoctor();
  const day = addDays(opd.clock("Asia/Karachi").day, 1);
  await timeWith(o.id, "Early", day, "09:00");
  await timeWith(o.id, "Late", day, "09:40");
  await fails(opd.saveOpd(db, hospital.id, { ...DOCTOR, doctor: "Dr B" }, o.id), /Patients have booked Dr A/);
  await opd.saveOpd(db, hospital.id, { ...DOCTOR, starts: "09:15", ends: "10:15", slot_minutes: "15" }, o.id);
  assert.deepEqual((await opd.queueOf(db, o.id, day)).map((x) => x.patient_name), ["Late"]);
  assert.deepEqual(await timesOn(o.id, day), ["09:15", "10:00"]);
  assert.equal((await newsFor(family.id)).filter((n) => /Early's appointment/.test(n)).length, 1);
});

test("a doctor's queue goes by time, not by who booked first", async () => {
  const o = await openDoctor({ starts: "00:00", ends: "23:59" });
  const { day } = opd.clock("Asia/Karachi");
  for (const [name, due] of [["Third", "23:20"], ["First", "00:20"], ["Second", "12:00"]])
    await db.query(`insert into appointments (opd_id, user_id, patient_name, day, token, due, minutes) select $1, $2, $3, $4::date, count(*) + 1, $5, 20 from appointments`, [o.id, family.id, name, day, due]);
  assert.deepEqual((await opd.queueOf(db, o.id, day)).map((a) => a.patient_name), ["First", "Second", "Third"]);
  assert.equal(await opd.callNext(db, hospital.id, o.id, 0), 2);
  assert.equal((await opd.placesOf(db, family.id)).find((p) => p.patient_name === "Third")!.ahead, 1);
});

test("hospital times become the right moment, also across a clock change", () => {
  assert.equal(opd.instant("Asia/Karachi", "2026-03-02", "09:00").toISOString(), "2026-03-02T04:00:00.000Z");
  assert.equal(opd.instant("Europe/London", "2026-03-29", "09:00").toISOString(), "2026-03-29T08:00:00.000Z");
  assert.equal(opd.instant("America/New_York", "2026-11-01", "09:00").toISOString(), "2026-11-01T14:00:00.000Z");
});

test("many guesses sent together are still limited, for passwords and for organ card codes", async () => {
  const tries = await Promise.allSettled(Array.from({ length: 30 }, () => s.login(db, family.email, "wrong-password")));
  const said = (re: RegExp) => tries.filter((t) => t.status === "rejected" && re.test(t.reason.message)).length;
  assert.deepEqual([said(/do not match/), said(/Too many/)], [8, 22]);
  const codes = await Promise.allSettled(Array.from({ length: 25 }, () => s.openOrganCard(db, hospital, "AAAAAA")));
  assert.equal(codes.filter((c) => c.status === "rejected" && /Too many/.test(c.reason.message)).length, 5);
});

test("a suspended hospital cannot alert donors", async () => {
  const id = await s.createRequest(db, hospital, { patient_name: "P", kind: "blood", blood_group: "A+", units: 1, urgency: "planned", needed_by: addDays(today(), 5) });
  await s.reviewHospital(db, admin, hospital.id, false);
  await fails(s.alertMore(db, hospital.id, id), /not been verified/);
});

test("one press alerts at most 200 people, and the next press reaches the others", async () => {
  const people = await db.query<{ id: number }>(
    `insert into users (role, name, email, phone, country, city, password_hash) select 'donor', 'D', 'many' || g, '-', 'PK', 'Karachi', '' from generate_series(1, 250) g returning id`);
  await db.query(`insert into donors (user_id, gives) select unnest($1::int[]), '{volunteer}'`, [people.map((p) => p.id)]);
  const id = await s.createRequest(db, hospital, { patient_name: "P", kind: "volunteer", item: "Reading", units: 5, urgency: "planned", needed_by: addDays(today(), 5) });
  const called = async () => (await db.query(`select 1 from notifications where request_id = $1 and kind = 'call'`, [id])).length;
  assert.equal(await called(), 200);
  assert.equal(await s.alertMore(db, hospital.id, id), 50);
  assert.equal(await called(), 250);
  await fails(s.alertMore(db, hospital.id, id), /already been alerted/);

  await db.query(`update donors set gives = '{blood}', blood_group = 'A+', gender = 'male', dob = '1990-01-01', weight_kg = 70 where user_id = any($1::int[])`, [people.map((p) => p.id)]);
  const critical = await s.createRequest(db, hospital, { patient_name: "P", kind: "blood", blood_group: "A+", units: 2, urgency: "critical", needed_by: addDays(today(), 1) });
  assert.equal((await db.query(`select 1 from notifications where request_id = $1 and kind = 'call'`, [critical])).length, 200);
});

test("a donor lists what they have, a hospital asks for it, and the list goes down when it arrives", async () => {
  const d = await donor("O+", { city: "Lahore" });
  const mri = { kind: "tests", item: "MRI scan", quantity: "3", free: "on" };
  await fails(offers.addOffer(db, d, { ...mri, item: "Call 0300 1234567" }), /Leave phone numbers/);
  await fails(offers.addOffer(db, d, { ...mri, kind: "blood" }), /Choose what you have/);
  await fails(offers.addOffer(db, d, { ...mri, free: undefined }), /free of charge/);
  await fails(offers.addOffer(db, family.id, mri), /Only donors/);
  await offers.addOffer(db, d, mri);
  const [mine] = await offers.offersOf(db, d);

  // The public list has no name and no account number.
  assert.deepEqual(Object.keys((await offers.allOffers(db, {}))[0]).sort(), ["city", "country", "currency", "id", "item", "kind", "quantity"]);

  const id = await ask({ kind: "tests", item: "MRI of the brain", units: 2, blood_group: undefined }, family);
  await fails(offers.askDonor(db, hospital.id, id, mine.id), /no longer open/);
  await s.verifyRequest(db, hospital.id, id);
  await fails(offers.askDonor(db, other.id, id, mine.id), /no longer open/);
  assert.equal((await offers.offersFor(db, await request(id)))[0].asked, false);
  await offers.askDonor(db, hospital.id, id, mine.id);
  await fails(offers.askDonor(db, hospital.id, id, mine.id), /already asked/);

  await fails(s.acceptRequest(db, d, id, { ...OK, quantity: 1, offer_id: 9999 }), /no longer on your list/);
  await s.acceptRequest(db, d, id, { ...OK, quantity: 2, offer_id: mine.id });
  await s.checkInDonor(db, hospital.id, (await pledge(d)).code, "donated", "2");
  assert.equal((await offers.offersOf(db, d))[0].quantity, 1);

  assert.deepEqual((await offers.givenBy(db, d)).map((g) => [g.item, g.quantity]), [["MRI of the brain", 2]]);
  assert.deepEqual((await offers.receivedBy(db, family.id)).map((r) => [r.patient_name, r.units_filled]), [["Test Patient", 2]]);
  await fails(offers.removeOffer(db, family, mine.id), /already removed/);
  await offers.removeOffer(db, { id: admin, role: "admin" }, mine.id);
  assert.equal((await offers.offersOf(db, d)).length, 0);
});

test("hospitals see donors' profiles, but only the families that asked them", async () => {
  const d = await donor("O+");
  assert.equal((await offers.personFor(db, hospital.id, d))?.role, "donor");
  assert.equal(await offers.personFor(db, hospital.id, family.id), undefined);
  assert.equal(await offers.personFor(db, hospital.id, other.id), undefined);
  const id = await ask({ blood_group: "O+" });
  await s.verifyRequest(db, hospital.id, id);
  await s.acceptRequest(db, d, id, OK);
  await s.checkInDonor(db, hospital.id, (await pledge(d)).code, "donated");
  assert.equal((await offers.personFor(db, hospital.id, family.id))?.name, "Family");
  assert.equal(await offers.personFor(db, other.id, family.id), undefined);
  assert.equal((await offers.receivedBy(db, family.id, other.id)).length, 0);
  await s.reviewHospital(db, admin, hospital.id, false);
  assert.equal(await offers.personFor(db, hospital.id, d), undefined);
});

test("authenticator codes follow the standard", () => {
  // The published test values of RFC 6238, cut to six digits.
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  for (const [seconds, code] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const)
    assert.equal(codeAt(secret, stepAt(seconds * 1000)), code);
  assert.equal(matchCode(secret, "287082", 0, 80_000), 1);
  assert.equal(matchCode(secret, "287082", 0, 120_000), null);
});

test("the second login step asks for a code once, takes backup codes, and can be turned off", async () => {
  const who = { userId: hospital.id, staffId: null };
  assert.equal(await second.needsCode(db, who), false);
  await second.startStep(db, who);
  const { secret } = await second.stepState(db, who);
  await fails(second.confirmStep(db, who, "000000x"), /not right/);
  assert.equal(await second.needsCode(db, who), false);
  const now = () => codeAt(secret!, stepAt(Date.now()));
  const codes = await second.confirmStep(db, who, now());
  assert.equal(codes.length, 8);
  assert.equal(await second.needsCode(db, who), true);
  assert.equal((await second.stepState(db, who)).secret, undefined);
  await fails(second.startStep(db, who), /already on/);

  await fails(second.checkStep(db, who, now()), /not right/); // already used
  await second.checkStep(db, who, codeAt(secret!, stepAt(Date.now()) + 1));
  await second.checkStep(db, who, codes[0].toLowerCase());
  await fails(second.checkStep(db, who, codes[0]), /not right/);
  for (let i = 0; i < 9; i++) await fails(second.checkStep(db, who, "111111"), /not right/);
  await fails(second.checkStep(db, who, codes[1]), /Too many attempts/);

  await fails(second.stopStep(db, who, hospital.email, "wrong"), /not correct/);
  await second.stopStep(db, who, hospital.email, "password1");
  assert.equal(await second.needsCode(db, who), false);
  await fails(second.resetHospitalStep(db, admin, hospital.id), /already off/);
});

test("staff have their own second step, and a new password from the hospital clears it", async () => {
  await s.addStaff(db, hospital.id, { name: "Nurse", email: "nurse@x.pk", password: "password1" });
  const who = await s.login(db, "nurse@x.pk", "password1");
  await second.startStep(db, who);
  const { secret } = await second.stepState(db, who);
  await second.confirmStep(db, who, codeAt(secret!, stepAt(Date.now())));
  assert.equal(await second.needsCode(db, who), true);
  assert.equal(await second.needsCode(db, { userId: hospital.id, staffId: null }), false);
  await s.setStaffPassword(db, hospital.id, who.staffId!, "password2");
  assert.equal(await second.needsCode(db, who), false);
});
