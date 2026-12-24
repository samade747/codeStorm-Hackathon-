import { runDaily } from "@/lib/daily";
import { getDb, isDemo } from "@/lib/db";
import { deliverAlerts } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** Called by a timer. It needs no password, because it works once a day at most and reveals nothing. */
export async function GET() {
  if (!isDemo()) {
    const db = await getDb();
    await runDaily(db);
    await deliverAlerts(db);
  }
  return new Response("ok");
}
