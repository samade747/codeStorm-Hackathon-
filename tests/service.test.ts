import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { addDays, today } from "../lib/blood";
import { openLocal, type DB } from "../lib/db";
import * as account from "../lib/account";
import { prepareDemo } from "../lib/seed";
import * as s from "../lib/service";

const OK = { agree: "on" };
let db: DB;
let hospital: s.User, other: s.User, family: s.User;
let admin = 0;
let n = 0;

const base = () => ({ email: `u${++n}@x.pk`, password: "password1", consent: "on", phone: "+92 300 1234567", country: "PK", city: "Karachi" });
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
  await db.query(`truncate users, attempts restart identity cascade`);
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
  assert.equal(await s.login(db, family.email.toUpperCase(), "password1"), family.id);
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
  const card = { organs: ["Kidney"], kin_name: "Brother", kin_phone: "0300 1234567" };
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
  const f = { name: "New Name", phone: "+44 20 7946 0000", country: "GB", city: "London", address: "Road 2", currency: "GBP" };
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
  assert.equal(await s.login(db, "new@x.pk", "password2"), family.id);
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
