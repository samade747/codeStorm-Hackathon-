// Email confirmation, password reset, the first admin, and account deletion.
import { withNext } from "./next";
import { createHash, randomBytes } from "node:crypto";
import type { DB } from "./db";
import type { Lang } from "./i18n/translate";
import { sendMail } from "./mail";
import { hashPassword } from "./password";
import { closeRequest, limit, log, newPassword, UserError, verifyPassword, withdrawPledge, type Fields, type User } from "./service";
import { siteUrl } from "./site";

type Purpose = "confirm" | "reset";
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

async function issueLink(db: DB, user: { id: number; email: string }, purpose: Purpose, hours: number, next?: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query(`delete from email_tokens where expires_at < now() or (user_id = $1 and purpose = $2)`, [user.id, purpose]);
  await db.query(
    `insert into email_tokens (token_hash, user_id, purpose, email, expires_at)
     values ($1, $2, $3, $4, now() + make_interval(hours => $5))`,
    [digest(token), user.id, purpose, user.email, hours],
  );
  return withNext(`${siteUrl()}/${purpose}?token=${token}`, next);
}

/** Uses up a link. It stops working if the account's email has changed since it was sent. */
async function redeem(db: DB, token: unknown, purpose: Purpose): Promise<number> {
  const [row] = await db.query<{ user_id: number }>(
    `delete from email_tokens t using users u
     where t.token_hash = $1 and t.purpose = $2 and t.expires_at > now() and u.id = t.user_id and u.email = t.email
     returning t.user_id`, [digest(String(token ?? "")), purpose]);
  if (!row) throw new UserError("This link has expired or was already used. Ask for a new one.");
  return row.user_id;
}

export async function sendConfirmation(db: DB, user: { id: number; email: string; lang: Lang }, next?: string) {
  await limit(db, `confirm:${user.id}`, 5, 60);
  const link = await issueLink(db, user, "confirm", 48, next);
  await sendMail(user.email, user.lang, "Confirm your email for Qatra",
    `Confirm this address so that you can ask for help, book a visit, donate and get alerts:\n\n${link}\n\nThe link works for 48 hours. If you did not sign up, ignore this email.\n`);
}

export async function confirmEmail(db: DB, token: unknown) {
  const id = await redeem(db, token, "confirm");
  await db.query(`update users set email_confirmed_at = now() where id = $1`, [id]);
}

/** Never says whether the account exists. */
export async function sendReset(db: DB, emailInput: unknown) {
  const email = String(emailInput ?? "").trim().toLowerCase().slice(0, 200);
  const [user] = await db.query<{ id: number; email: string; lang: Lang }>(`select id, email, lang from users where email = $1`, [email]);
  if (!user) return;
  await limit(db, `reset:${email}`, 3, 60);
  const link = await issueLink(db, user, "reset", 1);
  await sendMail(user.email, user.lang, "Choose a new password for Qatra",
    `Use this link to choose a new password:\n\n${link}\n\nThe link works for one hour. If you did not ask for it, ignore this email and your password stays the same.\n`);
}

export async function resetPassword(db: DB, token: unknown, passwordInput: unknown) {
  const hash = await hashPassword(newPassword(passwordInput));
  const id = await redeem(db, token, "reset");
  // Opening the link also proves that the address is theirs.
  await db.query(
    `update users set password_hash = $2, email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1`, [id, hash]);
  await db.query(`delete from sessions where user_id = $1`, [id]);
}

/** Creates the first admin from settings. Once any admin exists, the settings are ignored. */
export async function ensureAdmin(db: DB) {
  if ((await db.query(`select 1 from users where role = 'admin' limit 1`)).length) return;
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    console.warn("There is no admin yet, so no hospital can be approved. Set ADMIN_EMAIL and ADMIN_PASSWORD (12 characters or more).");
    return;
  }
  const rows = await db.query(
    `insert into users (role, name, email, phone, country, city, password_hash, email_confirmed_at)
     values ('admin', 'Admin', $1, '-', '-', '-', $2, now()) on conflict (email) do nothing returning id`,
    [ADMIN_EMAIL.trim().toLowerCase(), await hashPassword(ADMIN_PASSWORD)],
  );
  if (!rows.length && !(await db.query(`select 1 from users where role = 'admin' limit 1`)).length)
    console.warn("ADMIN_EMAIL already belongs to an account that is not an admin. Use another address.");
}

/**
 * Removes a donor's or family's personal details. Anonymous counts stay, because the
 * hospital still needs to know how many units it received.
 */
export async function deleteAccount(db: DB, user: User, f: Fields) {
  if (user.role !== "donor" && user.role !== "requester")
    throw new UserError("Contact the Qatra team to close a hospital or admin account.");
  await verifyPassword(db, user.email, f.current_password, "Your current password is not correct.");
  const open = await db.query<{ id: number }>(`select id from requests where requester_id = $1 and status in ('pending','open')`, [user.id]);
  for (const r of open) await closeRequest(db, user.id, r.id);
  const active = await db.query<{ request_id: number }>(`select request_id from pledges where donor_id = $1 and status = 'pledged'`, [user.id]);
  for (const p of active) await withdrawPledge(db, user.id, p.request_id);

  await db.tx(async (q) => {
    await q.query(`delete from notifications where user_id = $1 or request_id in (select id from requests where requester_id = $1)`, [user.id]);
    await q.query(`update requests set patient_name = 'Removed', note = '' where requester_id = $1`, [user.id]);
    await q.query(`update appointments set status = case when status = 'booked' then 'cancelled' else status end, patient_name = 'Removed', phone = '', user_id = null where user_id = $1`, [user.id]);
    await q.query(`delete from organ_cards where user_id = $1`, [user.id]);
    await q.query(`delete from offers where donor_id = $1`, [user.id]);
    await q.query(
      `update donors set gives = '{}', available = false, blood_group = null, gender = null, dob = null,
         weight_kg = null, last_donation = null, last_apheresis = null where user_id = $1`, [user.id]);
    await q.query(`delete from email_tokens where user_id = $1`, [user.id]);
    await q.query(`delete from sessions where user_id = $1`, [user.id]);
    await q.query(
      `update users set name = 'Deleted account', email = 'deleted-' || id, phone = '-', city = '-', country = '-',
         password_hash = '', email_confirmed_at = null, email_alerts = false where id = $1`, [user.id]);
    await log(q, user.id, "deleted their account");
  });
}
