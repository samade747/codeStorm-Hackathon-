import { openPostgres } from "../lib/db";
import { DEMO_PASSWORD, seedIfEmpty } from "../lib/seed";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL. The local database fills itself with demo data.");
  const db = await openPostgres(url);
  console.log((await seedIfEmpty(db)) ? `Demo data added. Password: ${DEMO_PASSWORD}` : "Database already has users. Nothing changed.");
  await db.close();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
