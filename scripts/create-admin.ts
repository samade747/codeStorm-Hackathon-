import { openPostgres } from "../lib/db";
import { hashPassword } from "../lib/password";

async function main() {
  const { DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!DATABASE_URL || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12)
    throw new Error("Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD (12 characters or more).");
  const db = await openPostgres(DATABASE_URL);
  const rows = await db.query(
    `insert into users (role, name, email, phone, country, city, password_hash)
     values ('admin', 'Admin', $1, '-', '-', '-', $2) on conflict (email) do nothing returning id`,
    [ADMIN_EMAIL.toLowerCase(), await hashPassword(ADMIN_PASSWORD)],
  );
  console.log(rows.length ? "Admin created." : "That email already has an account. Nothing changed.");
  await db.close();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
