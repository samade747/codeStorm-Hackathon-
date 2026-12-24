import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "./db";
import type { Login, User } from "./service";

const COOKIE = "qatra_session";
const DAYS = 14;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

/** Logs someone in. A waiting session only remembers for ten minutes that the password was right. */
export async function startSession({ userId, staffId }: Login, waiting = false) {
  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  await db.query(`delete from sessions where expires_at < now()`);
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at, staff_id, waiting) values ($1, $2, now() + make_interval(mins => $3), $4, $5)`,
    [digest(token), userId, waiting ? 10 : DAYS * 1440, staffId, waiting],
  );
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DAYS * 86400,
    secure: (await headers()).get("x-forwarded-proto") === "https",
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await (await getDb()).query(`delete from sessions where token_hash = $1`, [digest(token)]);
  jar.delete(COOKIE);
}

/** For hospital staff, the account is their hospital's and `staff` says who they are. */
export type SessionUser = User & {
  confirmed: boolean; email_alerts: boolean; staff: { id: number; name: string; email: string } | null;
};

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await (await getDb()).query<SessionUser>(
    `select u.id, u.role, u.name, u.email, u.phone, u.email_alerts, u.email_confirmed_at is not null confirmed, u.country, u.city,
       case when st.id is not null then json_build_object('id', st.id, 'name', st.name, 'email', st.email) end staff
     from sessions s join users u on u.id = s.user_id left join staff st on st.id = s.staff_id
     where s.token_hash = $1 and s.expires_at > now() and not s.waiting`,
    [digest(token)],
  );
  return rows[0] ?? null;
});

/** Who gave the right password and still has to give the code. */
export async function waitingLogin(): Promise<Login | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const [s] = await (await getDb()).query<Login>(
    `select user_id "userId", staff_id "staffId" from sessions where token_hash = $1 and expires_at > now() and waiting`, [digest(token)]);
  return s ?? null;
}

/** The person who owns the account. Hospital staff cannot change it. */
export async function requireOwner(): Promise<SessionUser> {
  const user = await requireUser();
  return user.staff ? redirect("/dashboard") : user;
}

export async function requireUser(): Promise<SessionUser> {
  return (await currentUser()) ?? redirect("/login");
}
