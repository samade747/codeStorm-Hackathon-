import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "./db";
import type { User } from "./service";

const COOKIE = "qatra_session";
const DAYS = 14;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function startSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const db = await getDb();
  await db.query(`delete from sessions where expires_at < now()`);
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [digest(token), userId, DAYS],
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

export type SessionUser = User & { confirmed: boolean; email_alerts: boolean };

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const rows = await (await getDb()).query<SessionUser>(
    `select u.id, u.role, u.name, u.email, u.phone, u.email_alerts, u.email_confirmed_at is not null confirmed, u.country, u.city
     from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [digest(token)],
  );
  return rows[0] ?? null;
});

export async function requireUser(): Promise<SessionUser> {
  return (await currentUser()) ?? redirect("/login");
}
