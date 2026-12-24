// The second login step: a code from the person's phone, after the password.
import { createHash, randomInt } from "node:crypto";
import type { DB, Q } from "./db";
import { limit, log, UserError, verifyPassword, type Login } from "./service";
import { matchCode, newSecret } from "./totp";

type Row = { secret: string; active: boolean; last_step: number; backup: string[] };

const WHOSE = `user_id = $1 and staff_id is not distinct from $2::int`;
const digest = (code: string) => createHash("sha256").update(code).digest("hex");
const clean = (v: unknown) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function rowOf(q: Q, who: Login, lock = false): Promise<Row | undefined> {
  return (await q.query<Row>(`select secret, active, last_step, backup from second_steps where ${WHOSE} ${lock ? "for update" : ""}`, [who.userId, who.staffId]))[0];
}

/** Whether a login needs a code after the password. */
export const needsCode = async (db: DB, who: Login) => (await rowOf(db, who))?.active === true;

/** For the profile page. The secret is only given out until the first code is confirmed. */
export async function stepState(db: DB, who: Login): Promise<{ on: boolean; secret?: string; codesLeft?: number }> {
  const row = await rowOf(db, who);
  if (!row) return { on: false };
  return row.active ? { on: true, codesLeft: row.backup.length } : { on: false, secret: row.secret };
}

/** Starts setting it up. Nothing changes at login until a code is confirmed. */
export async function startStep(db: DB, who: Login) {
  if (await needsCode(db, who)) throw new UserError("The second step is already on.");
  await db.query(`delete from second_steps where ${WHOSE} and not active`, [who.userId, who.staffId]);
  await db.query(`insert into second_steps (user_id, staff_id, secret) values ($1, $2, $3)`, [who.userId, who.staffId, newSecret()]);
}

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const backupCode = () => Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** Turns it on once the phone shows the right code. Returns backup codes, which are never shown again. */
export async function confirmStep(db: DB, who: Login, codeInput: unknown): Promise<string[]> {
  await limit(db, `code:${who.userId}:${who.staffId ?? 0}`, 10, 15);
  return db.tx(async (q) => {
    const row = await rowOf(q, who, true);
    if (!row || row.active) throw new UserError("Start the setup again.");
    const step = matchCode(row.secret, clean(codeInput), row.last_step);
    if (step === null) throw new UserError("That code is not right. Check that your phone's clock is correct and use the newest code.");
    const codes = Array.from({ length: 8 }, backupCode);
    await q.query(`update second_steps set active = true, last_step = $3, backup = $4 where ${WHOSE}`, [who.userId, who.staffId, step, codes.map(digest)]);
    await log(q, who.userId, "turned on the second login step");
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  });
}

/** Checks the code after the password. Each code works once. */
export async function checkStep(db: DB, who: Login, codeInput: unknown) {
  const key = `code:${who.userId}:${who.staffId ?? 0}`;
  await limit(db, key, 10, 15);
  await db.tx(async (q) => {
    const row = await rowOf(q, who, true);
    if (!row?.active) return;
    const code = clean(codeInput);
    const step = matchCode(row.secret, code, row.last_step);
    if (step !== null) await q.query(`update second_steps set last_step = $3 where ${WHOSE}`, [who.userId, who.staffId, step]);
    else if (row.backup.includes(digest(code)))
      await q.query(`update second_steps set backup = array_remove(backup, $3) where ${WHOSE}`, [who.userId, who.staffId, digest(code)]);
    else throw new UserError("That code is not right. Use the newest code, or a backup code.");
  });
  await db.query(`delete from attempts where key = $1`, [key]);
}

/** Turns it off. Someone who only found an open screen does not know the password. */
export async function stopStep(db: DB, who: Login, email: string, password: unknown) {
  await verifyPassword(db, email, password, "Your current password is not correct.");
  await db.query(`delete from second_steps where ${WHOSE}`, [who.userId, who.staffId]);
  await log(db, who.userId, "turned off the second login step");
}

/** For a hospital that lost its phone and its backup codes. The admin calls it first. */
export async function resetHospitalStep(db: DB, adminId: number, hospitalId: number) {
  await db.tx(async (q) => {
    const gone = await q.query(`delete from second_steps where user_id = $1 and staff_id is null and active
      and exists (select 1 from hospitals where user_id = $1) returning user_id`, [hospitalId]);
    if (!gone.length) throw new UserError("The second step is already off for this hospital.");
    await log(q, adminId, `turned off the second login step of hospital ${hospitalId}`);
  });
}
