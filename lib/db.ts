import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { SCHEMA } from "./schema";

export type Q = {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
};
export type DB = Q & { tx<T>(fn: (q: Q) => Promise<T>): Promise<T>; close(): Promise<void> };

const DATE_OID = 1082; // keep dates as YYYY-MM-DD strings, never as JS Dates

/** Embedded Postgres, stored in a folder (or in memory when no folder is given). */
export async function openLocal(dir?: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) mkdirSync(dir, { recursive: true });
  const pg = await PGlite.create({ dataDir: dir, parsers: { [DATE_OID]: (v: string) => v } });
  await pg.exec(SCHEMA);
  return {
    query: async <T>(sql: string, params: unknown[] = []) =>
      (await pg.query<T>(sql, params)).rows,
    tx: async (fn) =>
      (await pg.transaction((t) =>
        fn({
          query: async <T>(sql: string, params: unknown[] = []) =>
            (await t.query<T>(sql, params)).rows,
        }),
      )) as Awaited<ReturnType<typeof fn>>,
    close: () => pg.close(),
  };
}

export async function openPostgres(url: string): Promise<DB> {
  const { Pool, types } = (await import("pg")).default;
  types.setTypeParser(DATE_OID, (v: string) => v);
  const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
  // Hosted databases close idle connections. The pool replaces them, but an unheard error would stop the server.
  pool.on("error", (e) => console.error("Idle database connection lost:", e.message));

  const db: DB = {
    query: async <T>(sql: string, params: unknown[] = []) =>
      (await pool.query(sql, params)).rows as T[],
    tx: async (fn) => {
      const client = await pool.connect();
      // A connection that dies between two statements makes the next one fail, which is handled below.
      let lost: Error | undefined;
      const onError = (e: Error) => { lost = e; };
      client.on("error", onError);
      try {
        await client.query("begin");
        const result = await fn({
          query: async <T>(sql: string, params: unknown[] = []) =>
            (await client.query(sql, params)).rows as T[],
        });
        await client.query("commit");
        return result;
      } catch (e) {
        await client.query("rollback").catch((failed: Error) => { lost ??= failed; });
        throw e;
      } finally {
        client.off("error", onError);
        client.release(lost);
      }
    },
    close: () => pool.end(),
  };

  // Set up the tables only when they changed, because that briefly locks them. The lock
  // serialises setup when several server instances start together.
  const version = createHash("sha256").update(SCHEMA).digest("hex");
  const client = await pool.connect();
  try {
    await client.query("begin; select pg_advisory_xact_lock(727001); create table if not exists schema_version (version text not null);");
    if ((await client.query("select version from schema_version")).rows[0]?.version !== version) {
      await client.query(SCHEMA);
      await client.query("delete from schema_version");
      await client.query("insert into schema_version values ($1)", [version]);
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return db;
}

/** Demo data and shared demo logins exist only when someone asks for them. */
export const isDemo = () => process.env.DEMO_MODE === "1";

async function open(): Promise<DB> {
  const db = await connect();
  if (isDemo()) {
    const { prepareDemo } = await import("./seed");
    await prepareDemo(db);
  }
  const { ensureAdmin } = await import("./account");
  await ensureAdmin(db);
  return db;
}

function connect(): Promise<DB> {
  if (process.env.DATABASE_URL) return openPostgres(process.env.DATABASE_URL);
  if (process.env.VERCEL)
    throw new Error("Set DATABASE_URL: the built-in database cannot run on Vercel.");
  return openLocal(isDemo() ? "./.data/demo" : "./.data/local");
}

// Kept on globalThis so that hot reloads in development share one connection.
const store = globalThis as unknown as { qatraDb?: Promise<DB> };

export function getDb(): Promise<DB> {
  store.qatraDb ??= open().catch((e) => {
    store.qatraDb = undefined;
    throw e;
  });
  return store.qatraDb;
}
