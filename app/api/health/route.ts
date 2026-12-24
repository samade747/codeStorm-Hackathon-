import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** For an uptime monitor: fails when the site cannot reach its database. */
export async function GET() {
  try {
    await (await getDb()).query("select 1");
    return new Response("ok");
  } catch (e) {
    console.error("Health check failed:", (e as Error).message);
    return new Response("The database cannot be reached", { status: 503 });
  }
}
