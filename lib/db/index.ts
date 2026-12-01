import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

/**
 * One database handle for the whole app.
 * - DATABASE_URL set (Supabase in production): Postgres through the `postgres` driver.
 * - No DATABASE_URL: PGlite, a Postgres that runs inside Node. Saved to .pglite/ locally,
 *   kept in memory for tests (DB_MEMORY=1) and on Vercel before Supabase is connected.
 */
export type DB = ReturnType<typeof drizzlePostgres<typeof schema>>;

type Holder = { db?: Promise<DB>; kind?: "postgres" | "pglite" };
const g = globalThis as unknown as { __bbDb?: Holder };
const holder: Holder = (g.__bbDb ??= {});

export function dbKind(): "postgres" | "pglite" {
  return process.env.DATABASE_URL ? "postgres" : "pglite";
}

async function open(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: postgres } = await import("postgres");
    // prepare:false is required by Supabase's transaction pooler (port 6543).
    const sql = postgres(url, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 15 });
    const db = drizzlePostgres(sql, { schema });
    await sql.unsafe(schema.BOOTSTRAP_SQL);
    holder.kind = "postgres";
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle: drizzlePglite } = await import("drizzle-orm/pglite");
  const inMemory = process.env.DB_MEMORY === "1" || process.env.NODE_ENV === "test" || !!process.env.VERCEL;
  const client = inMemory ? new PGlite() : new PGlite(process.env.PGLITE_DIR || "./.pglite");
  await client.exec(schema.BOOTSTRAP_SQL);
  holder.kind = "pglite";
  // Both drivers expose the same Drizzle query API.
  return drizzlePglite(client, { schema }) as unknown as DB;
}

export function getDb(): Promise<DB> {
  if (!holder.db) {
    holder.db = open().catch((err) => {
      holder.db = undefined; // let the next request retry
      throw err;
    });
  }
  return holder.db;
}

/** Tests only: start again with an empty in-memory database. */
export function resetDbForTests() {
  holder.db = undefined;
}

export { schema };
