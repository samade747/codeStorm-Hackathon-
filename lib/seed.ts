// Demo data only. All people and hospitals are invented.
import { addDays, today, type Group } from "./blood";
import type { DB } from "./db";
import { hashPassword } from "./password";
import type { Kind } from "./kinds";
import { addOffer, offersOf } from "./offers";
import { addWalkIn, book, findDoctors, openTimes, saveOpd } from "./opd";
import { acceptRequest, checkInDonor, createRequest, saveOrganCard, setStock, verifyRequest, type User } from "./service";

export const DEMO_PASSWORD = "demo1234";
export const DEMO_ACCOUNTS = [
  { email: "donor@qatra.example", label: "Donor", who: "Ayesha, O+" },
  { email: "giver@qatra.example", label: "Supporter", who: "Farhan, money, scans and beds" },
  { email: "patient@qatra.example", label: "Patient family", who: "Bilal, for his father" },
  { email: "hospital@qatra.example", label: "Hospital desk", who: "Seaview Teaching Hospital" },
  { email: "staff@qatra.example", label: "Hospital staff", who: "Nurse Rabia, Seaview" },
  { email: "admin@qatra.example", label: "Admin", who: "Approves hospitals" },
];

const PLACES = {
  Karachi: { country: "PK", currency: "PKR", zone: "Asia/Karachi", dial: "92" },
  London: { country: "GB", currency: "GBP", zone: "Europe/London", dial: "44" },
  Nairobi: { country: "KE", currency: "KES", zone: "Africa/Nairobi", dial: "254" },
  Toronto: { country: "CA", currency: "CAD", zone: "America/Toronto", dial: "1" },
};

const DONORS: [string, Group, "male" | "female", keyof typeof PLACES, string, number | null][] = [
  ["Ayesha Khan", "O+", "female", "Karachi", "donor@qatra.example", 150],
  ["Hamza Siddiqui", "O-", "male", "Karachi", "", 120],
  ["Sana Mirza", "A+", "female", "Karachi", "", null],
  ["Usman Tariq", "B+", "male", "Karachi", "", 200],
  ["Fatima Noor", "B+", "female", "Karachi", "", 30],
  ["Danish Iqbal", "AB+", "male", "Karachi", "", null],
  ["Zainab Ali", "A-", "female", "Karachi", "", 170],
  ["Omar Farooq", "O+", "male", "Karachi", "", 95],
  ["Hira Shah", "B-", "female", "Karachi", "", null],
  ["Saad Ahmed", "O-", "male", "Karachi", "", 300],
  ["Mariam Yousuf", "O+", "female", "Karachi", "", null],
  ["Kashif Raza", "A+", "male", "Karachi", "", 40],
  ["Grace Turner", "A+", "female", "London", "", 210],
  ["Tom Fletcher", "B+", "male", "London", "", 100],
  ["Priya Nair", "O+", "female", "London", "", null],
  ["Marek Nowak", "AB-", "male", "London", "", 180],
  ["David Otieno", "O-", "male", "Nairobi", "", null],
  ["Wanjiru Kamau", "A-", "female", "Nairobi", "", 130],
];

const DEMO_DOMAIN = "@qatra.example";
export const isDemoAccount = (email: string) => email.endsWith(DEMO_DOMAIN);

/** Fills an empty demo database, and keeps an old one looking current. */
export async function prepareDemo(db: DB) {
  await seedIfEmpty(db).catch((e: { code?: string }) => {
    // Another server started at the same moment and has just added the same people.
    if (e.code !== "23505") throw e;
  });
  await db.query(
    `update requests r set needed_by = $1::date + 1 + r.id % 7 from users u
     where u.id = r.requester_id and u.email like $2 and r.status in ('open', 'pending') and r.needed_by < $1::date`,
    [today(), `%${DEMO_DOMAIN}`],
  );
  const whole = (work: (db: DB) => Promise<void>) => db.tx((q) => work({ query: q.query, tx: (fn) => fn(q), close: async () => {} }));
  // A visitor may have renamed or removed someone, and the site must still open.
  await whole(seedOffers).catch((e: Error) => console.error("Demo offers not added:", e.message));
  await refreshVisits(db).catch((e: Error) => console.error("Demo queue not refreshed:", e.message));
}

/** Puts the story on the demo page back to its start, an hour after someone played it. */
export async function resetStory(db: DB) {
  const [bilal] = await db.query<User>(`select * from users where email = 'patient@qatra.example'`);
  const [seaview] = await db.query<User>(`select * from users where email = 'hospital@qatra.example'`);
  const [ayesha] = await db.query<User>(`select * from users where email = 'donor@qatra.example'`);
  if (!bilal || !seaview || !ayesha) return;
  await db.tx(async (q) => {
    // One at a time, or two visitors would each add a request.
    await q.query(`select pg_advisory_xact_lock(727003)`);
    await q.query(`update pledges set status = 'withdrawn', closed_at = now() where donor_id = $1 and status = 'pledged' and created_at < now() - interval '1 hour'`, [ayesha.id]);
    // Otherwise she would have to rest for months before the next visitor can play.
    await q.query(`update pledges set closed_at = closed_at - interval '150 days' where donor_id = $1 and status = 'donated' and kind = 'blood'
      and closed_at between now() - interval '149 days' and now() - interval '1 hour'`, [ayesha.id]);
    await q.query(`update donors set available = true, last_donation = (select max((closed_at at time zone 'UTC')::date) from pledges
      where donor_id = $1 and status = 'donated' and kind = 'blood') where user_id = $1`, [ayesha.id]);
    const open = await q.query(`select 1 from requests where requester_id = $1 and patient_name = $2 and status in ('pending', 'open') and kind = 'blood' and units_filled = 0`, [bilal.id, STORY.patient]);
    if (open.length) return;
    // A family can send ten requests a day, and here many visitors share one family.
    await q.query(`update requests set created_at = created_at - interval '1 day' where requester_id = $1`, [bilal.id]);
    await stories({ query: q.query, tx: (fn) => fn(q), close: async () => {} }).ask(bilal, seaview, STORY);
  });
}

/** Gives the demo hospital patients in today's queue, and the demo patient a visit to come. */
async function refreshVisits(db: DB) {
  // A visitor playing the admin may have suspended it.
  await db.query(`update hospitals set status = 'verified' where user_id = (select id from users where email = 'hospital@qatra.example')`);
  await db.query(`update hospitals set status = 'pending' where user_id = (select id from users where name = 'New Town Clinic' and email like $1)`, [`%${DEMO_DOMAIN}`]);
  const [children] = await db.query<{ id: number; hospital_id: number; time_zone: string }>(
    `select o.id, o.hospital_id, h.time_zone from opds o join hospitals h on h.user_id = o.hospital_id where o.doctor = 'Dr Nadia Karim' and o.active`);
  if (children && (await db.query<{ n: number }>(
    `select count(*)::int n from appointments where opd_id = $1 and day = (now() at time zone $2)::date and status = 'booked'`, [children.id, children.time_zone]))[0].n < 2)
    for (const patient_name of ["Sadia Aslam", "Yusuf Aslam", "Mehwish Tahir"]) await addWalkIn(db, children.hospital_id, children.id, { patient_name });

  const [bilal] = await db.query<User>(`select * from users where email = 'patient@qatra.example'`);
  const [skin] = await findDoctors(db, { words: "Hira" });
  if (!bilal || !skin || (await db.query(`select 1 from appointments where user_id = $1 and status = 'booked' and day >= $2`, [bilal.id, today()])).length) return;
  const [free] = (await openTimes(db, [skin])).get(skin.id)!.slice(1);
  await book(db, bilal, skin.id, { patient_name: bilal.name, phone: bilal.phone, day: free.day, time: free.times[Math.min(4, free.times.length - 1)] });
}

/** Adds all the demo data or none of it. */
export async function seedIfEmpty(db: DB): Promise<boolean> {
  if ((await db.query(`select 1 from users limit 1`)).length) return false;
  await db.tx((q) => seed({ query: q.query, tx: (fn) => fn(q), close: async () => {} }));
  return true;
}

type Ask = { patient: string; kind?: Kind; what?: string; group?: Group; n: number; urgency: string; days: number; note?: string };

/** Short ways to play a request through from start to finish. */
function stories(db: DB) {
  const ask = (by: User, at: User, { patient, kind = "blood", what, group, n: units, urgency, days, note }: Ask) =>
    createRequest(db, by, {
      hospital_id: at.id, patient_name: patient, kind, blood_group: group, units, urgency, note,
      needed_by: addDays(today(), days), [kind === "organ" ? "organ" : "item"]: what,
    });
  const accept = (who: User, id: number, quantity?: number, offer_id?: number) => acceptRequest(db, who.id, id, { agree: "on", quantity, offer_id, visit_on: today(), visit_part: "afternoon" });
  const receive = async (at: User, who: User, id: number) => {
    const [p] = await db.query<{ code: string }>(`select code from pledges where donor_id = $1 and request_id = $2`, [who.id, id]);
    await checkInDonor(db, at.id, p.code, "donated");
  };
  const done = async (by: User, at: User, who: User, daysAgo: number, wanted: Ask, offer?: number) => {
    const id = await ask(by, at, wanted);
    await verifyRequest(db, at.id, id);
    const last = (await db.query<{ last_donation: string | null }>(`select last_donation from donors where user_id = $1`, [who.id]))[0].last_donation;
    await accept(who, id, wanted.group ? undefined : wanted.n, offer);
    await receive(at, who, id);
    await db.query(`update requests set created_at = now() - make_interval(days => $2 + 1) where id = $1`, [id, daysAgo]);
    await db.query(`update pledges set created_at = now() - make_interval(days => $2), closed_at = now() - make_interval(days => $2) where request_id = $1`, [id, daysAgo]);
    await db.query(`update donors set last_donation = $2 where user_id = $1`, [who.id, last]);
  };
  return { ask, accept, receive, done };
}

/** The request that the demo page follows from start to finish. Ayesha can answer it. */
const STORY: Ask = { patient: "Khadija Bibi", group: "O+", n: 1, urgency: "urgent", days: 3, note: "Planned caesarean on the third floor." };

async function seed(db: DB) {
  const { ask, accept, receive, done } = stories(db);
  const hash = await hashPassword(DEMO_PASSWORD);
  let n = 0;
  const user = async (role: string, name: string, city: keyof typeof PLACES, email = ""): Promise<User> => {
    n += 1;
    const [u] = await db.query<User>(
      `insert into users (role, name, email, phone, country, city, password_hash, email_confirmed_at) values ($1,$2,$3,$4,$5,$6,$7,now()) returning *`,
      [role, name, email || `person${n}@qatra.example`, `+${PLACES[city].dial} 555 01${String(n).padStart(2, "0")}`, PLACES[city].country, city, hash],
    );
    return u;
  };
  const hospital = async (name: string, city: keyof typeof PLACES, address: string, status: string, email = "") => {
    const u = await user("hospital", name, city, email);
    await db.query(`insert into hospitals (user_id, address, license_no, status, currency, time_zone, type) values ($1,$2,$3,$4,$5,$6,$7)`, [
      u.id, address, `DEMO-${1000 + u.id}`, status, PLACES[city].currency, PLACES[city].zone, name.includes("Clinic") ? "clinic" : "hospital",
    ]);
    return u;
  };

  await user("admin", "Qatra Admin", "Karachi", "admin@qatra.example");
  const seaview = await hospital("Seaview Teaching Hospital", "Karachi", "Block 4, Shoreline Avenue", "verified", "hospital@qatra.example");
  const riverside = await hospital("Riverside Memorial Hospital", "London", "12 Canal Bank Road", "verified");
  const acacia = await hospital("Acacia Care Hospital", "Nairobi", "Hillview Road", "verified");
  await hospital("New Town Clinic", "Toronto", "9 Garden Street", "pending");
  const bilal = await user("requester", "Bilal Ahmed", "Karachi", "patient@qatra.example");

  const donors: User[] = [];
  for (const [i, [name, group, gender, city, email, ago]] of DONORS.entries()) {
    const u = await user("donor", name, city, email);
    donors.push(u);
    await db.query(
      `insert into donors (user_id, gives, blood_group, gender, dob, weight_kg, last_donation) values ($1,$2,$3,$4,$5,$6,$7)`,
      [u.id, i % 3 ? ["blood", "platelets", "plasma"] : ["blood", "platelets", "plasma", "medicine"], group, gender, `${1984 + i}-05-14`, 58 + i, ago === null ? null : addDays(today(), -ago)],
    );
  }

  await db.query(`insert into staff (hospital_id, name, email, password_hash) values ($1, $2, $3, $4)`, [seaview.id, "Rabia Anwar", "staff@qatra.example", hash]);
  await setStock(db, riverside.id, "O+", 20);

  const week = ["0", "1", "2", "3", "4", "5", "6"];
  await saveOpd(db, seaview.id, { name: "Children", doctor: "Dr Nadia Karim", days: week, starts: "00:00", ends: "23:59", capacity: 40, fee: 800 });
  await saveOpd(db, seaview.id, { name: "Heart", doctor: "Dr Imran Sheikh", days: ["1", "3", "5"], starts: "10:00", ends: "13:00", capacity: 20, fee: 1500 });
  await saveOpd(db, riverside.id, { name: "General medicine", days: ["1", "2", "3", "4", "5"], starts: "09:00", ends: "17:00", capacity: 60 });
  await saveOpd(db, seaview.id, { name: "Skin", doctor: "Dr Hira Malik", about: "MBBS, FCPS. English and Urdu", bring: "Old prescriptions", slot_minutes: "15", days: week, starts: "09:00", ends: "13:00", fee: 2000 });
  await saveOpd(db, seaview.id, { name: "Bones and joints", doctor: "Dr Omar Siddiqui", about: "MS Orthopaedics", bring: "X-rays and an ID", slot_minutes: "20", days: ["1", "2", "3", "4", "5"], starts: "16:00", ends: "19:00", fee: 2500 });
  await saveOpd(db, riverside.id, { name: "Heart", doctor: "Dr Grace Bennett", about: "MRCP. English and French", slot_minutes: "30", days: ["1", "2", "4"], starts: "10:00", ends: "15:00" });
  await db.query(
    `insert into appointments (opd_id, user_id, patient_name, phone, day, token, status, due, minutes)
     select id, $1, 'Rashid Ahmed', $2, $3, 1, 'seen', '09:30', slot_minutes from opds where name = 'Skin'`, [bilal.id, bilal.phone, addDays(today(), -21)]);

  const levels: Record<Group, number> = { "O-": 2, "O+": 14, "A-": 3, "A+": 11, "B-": 1, "B+": 9, "AB-": 0, "AB+": 6 };
  for (const [g, units] of Object.entries(levels)) await setStock(db, seaview.id, g, units);

  const farhan = await user("donor", "Farhan Malik", "Karachi", "giver@qatra.example");
  await db.query(`insert into donors (user_id, gives) values ($1, $2)`, [farhan.id, ["funds", "medicine", "equipment", "tests", "beds", "volunteer"]]);
  await saveOrganCard(db, donors[0].id, { organs: ["Kidney", "Corneas"], kin_name: "Adnan Khan (brother)", kin_phone: "+92 555 0199", adult: "on" });


  // Finished stories, so that donations, certificates and records are not empty.
  await done(bilal, seaview, donors[0], 150, { patient: "Khadija Bibi", group: "O+", n: 1, urgency: "urgent", days: 2 });
  await done(bilal, seaview, donors[9], 300, { patient: "Rashid Ahmed", group: "O-", n: 1, urgency: "critical", days: 1 });
  await done(bilal, seaview, farhan, 12, { patient: "Rashid Ahmed", kind: "equipment", what: "Folding wheelchair", n: 1, urgency: "planned", days: 5 });

  const father = await ask(bilal, seaview, { patient: "Rashid Ahmed", group: "B+", n: 3, urgency: "critical", days: 1, note: "Surgery ward, bed 14." });
  await verifyRequest(db, seaview.id, father);
  await accept(donors[3], father);
  await receive(seaview, donors[3], father);
  await accept(donors[7], father);

  const dialysis = await ask(seaview, seaview, { patient: "Naseem Akhtar", kind: "funds", what: "Ten dialysis sessions", n: 60000, urgency: "urgent", days: 9 });
  await accept(farhan, dialysis, 15000);
  await receive(seaview, farhan, dialysis);

  await ask(seaview, seaview, { patient: "Dengue ward", kind: "platelets", group: "O+", n: 4, urgency: "critical", days: 1 });
  await ask(seaview, seaview, { patient: "Maternity ward", group: "O-", n: 2, urgency: "urgent", days: 2 });
  await ask(seaview, seaview, { patient: "Thalassaemia centre", group: "A+", n: 4, urgency: "planned", days: 6 });
  await ask(seaview, seaview, { patient: "Burns unit", kind: "plasma", group: "A+", n: 2, urgency: "urgent", days: 3 });
  await ask(seaview, seaview, { patient: "Orthopaedic ward", kind: "equipment", what: "Folding wheelchairs", n: 3, urgency: "planned", days: 14 });
  await ask(seaview, seaview, { patient: "Diabetes clinic", kind: "medicine", what: "Insulin glargine pens, 100 units/ml", n: 40, urgency: "urgent", days: 5 });
  await ask(riverside, riverside, { patient: "Cardiac unit", group: "O+", n: 3, urgency: "planned", days: 5 });
  await ask(acacia, acacia, { patient: "Emergency", group: "A-", n: 1, urgency: "critical", days: 1 });
  await ask(riverside, riverside, { patient: "Newborn unit", kind: "milk", n: 2000, urgency: "urgent", days: 4 });
  await ask(riverside, riverside, { patient: "Mobility fund", kind: "funds", what: "Two electric hospital beds", n: 3200, urgency: "planned", days: 30 });
  await ask(acacia, acacia, { patient: "Outpatients", kind: "volunteer", what: "Swahili sign language interpreting", n: 12, urgency: "planned", days: 10 });
  await ask(bilal, seaview, STORY);
  await ask(bilal, seaview, { patient: "Rashid Ahmed", kind: "organ", what: "Kidney", group: "B+", n: 1, urgency: "urgent", days: 0 });
}

/** What donors have available, and more people with a history. Added on its own, so that a demo made before this existed gets it too. */
async function seedOffers(db: DB) {
  if ((await db.query(`select 1 from offers limit 1`)).length) return;
  const { ask, done } = stories(db);
  const named = async (name: string) => (await db.query<User>(`select * from users where name = $1 and email like $2`, [name, `%${DEMO_DOMAIN}`]))[0];
  const has = async (name: string, kind: Kind, item: string, quantity: number, currency?: string) =>
    addOffer(db, (await named(name)).id, { kind, item, quantity, currency, free: "on" });
  await has("Farhan Malik", "funds", "Treatment for children", 200000, "PKR");
  await has("Farhan Malik", "beds", "Rent for general ward beds, one week", 50);
  await has("Farhan Malik", "tests", "Chest X-ray", 30);
  await has("Farhan Malik", "tests", "MRI scan", 3);
  await has("Ayesha Khan", "medicine", "Paracetamol drip, 1 g", 20);
  await has("Fatima Noor", "equipment", "Oxygen concentrator", 2);
  await has("Grace Turner", "funds", "Travel for cancer patients", 1500, "GBP");
  await has("Tom Fletcher", "equipment", "Folding wheelchair", 4);
  await has("David Otieno", "beds", "Rent for maternity beds, three nights", 10);
  await has("Wanjiru Kamau", "volunteer", "Driving patients home", 40);

  const [seaview, bilal, farhan] = [await named("Seaview Teaching Hospital"), await named("Bilal Ahmed"), await named("Farhan Malik")];
  const mri = (await offersOf(db, farhan.id)).find((o) => o.item === "MRI scan")!;
  await done(bilal, seaview, farhan, 30, { patient: "Khadija Bibi", kind: "tests", what: "MRI scan of the knee", n: 1, urgency: "planned", days: 6 }, mri.id);
  const [riverside, acacia] = [await named("Riverside Memorial Hospital"), await named("Acacia Care Hospital")];
  // Families in other countries, with their own history.
  const family = async (name: string, email: string, like: User) => (await db.query<User>(
    `insert into users (role, name, email, phone, country, city, password_hash, email_confirmed_at) values ('requester', $1, $2, $3, $4, $5, $6, now()) returning *`,
    [name, email + DEMO_DOMAIN, like.phone, like.country, like.city, await hashPassword(DEMO_PASSWORD)]))[0];
  const emma = await family("Emma Clarke", "emma", riverside);
  const peter = await family("Peter Mwangi", "peter", acacia);
  await done(bilal, seaview, await named("Hamza Siddiqui"), 75, { patient: "Rashid Ahmed", kind: "platelets", group: "O+", n: 1, urgency: "critical", days: 1 });
  await done(bilal, seaview, await named("Ayesha Khan"), 45, { patient: "Rashid Ahmed", kind: "medicine", what: "Paracetamol drip, 1 g", n: 10, urgency: "urgent", days: 3 });
  await done(bilal, seaview, farhan, 60, { patient: "Khadija Bibi", kind: "beds", what: "General ward bed, one week", n: 1, urgency: "urgent", days: 3 });
  await done(bilal, seaview, farhan, 90, { patient: "Rashid Ahmed", kind: "funds", what: "Heart surgery", n: 120000, urgency: "critical", days: 5 });
  await done(emma, riverside, await named("Grace Turner"), 20, { patient: "Oliver Clarke", kind: "blood", group: "A+", n: 1, urgency: "urgent", days: 2 });
  await done(emma, riverside, await named("Tom Fletcher"), 8, { patient: "Oliver Clarke", kind: "equipment", what: "Folding wheelchair", n: 1, urgency: "planned", days: 9 });
  await done(peter, acacia, await named("David Otieno"), 33, { patient: "Faith Mwangi", kind: "blood", group: "O-", n: 1, urgency: "critical", days: 1 });
  await done(peter, acacia, await named("Wanjiru Kamau"), 15, { patient: "Faith Mwangi", kind: "volunteer", what: "Driving to physiotherapy", n: 6, urgency: "planned", days: 10 });
  await ask(emma, riverside, { patient: "Oliver Clarke", kind: "tests", what: "Follow-up MRI scan", n: 1, urgency: "planned", days: 14 });
  await ask(peter, acacia, { patient: "Faith Mwangi", kind: "beds", what: "Maternity bed, three nights", n: 1, urgency: "urgent", days: 6 });

  for (const [g, units] of Object.entries({ "O+": 18, "O-": 6, "A+": 12, "B+": 7 })) await setStock(db, acacia.id, g, units);
  for (const [g, units] of Object.entries({ "O-": 4, "A+": 15, "B+": 8, "AB+": 3 })) await setStock(db, riverside.id, g, units);
  const all = ["0", "1", "2", "3", "4", "5", "6"];
  await saveOpd(db, acacia.id, { name: "Women's health", doctor: "Dr Achieng Oduya", about: "MMed. English and Swahili", bring: "Your clinic book", slot_minutes: "20", days: all, starts: "08:30", ends: "12:30", fee: 1500 });
  await saveOpd(db, acacia.id, { name: "General clinic", days: all, starts: "08:00", ends: "16:00", capacity: 80, fee: 300 });
  await saveOpd(db, riverside.id, { name: "Eyes", doctor: "Dr Samuel Reed", about: "FRCOphth", bring: "Your glasses", slot_minutes: "15", days: ["1", "3", "5"], starts: "13:00", ends: "17:00" });

  await ask(seaview, seaview, { patient: "General ward", kind: "beds", what: "General ward beds for poor families, one week", n: 30, urgency: "planned", days: 12 });
  await ask(seaview, seaview, { patient: "Neurology", kind: "tests", what: "MRI scan of the brain", n: 2, urgency: "urgent", days: 4 });
}
