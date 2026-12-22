import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import journal from "../../drizzle/meta/_journal.json" with { type: "json" };

/** True when the database holds the newest migration of this version. They run in order. Older gaps are not compared: a database from before the vendor merge lacks 0006, and 0019 repairs it. */
export async function databaseReady(db: Pick<Db, "execute">, needed = Math.max(...journal.entries.map(e => e.when))) {
  const { rows } = await db.execute(sql`select max(created_at)::text as at from drizzle.__drizzle_migrations`) as unknown as { rows: { at: string | null }[] };
  return Number(rows[0]?.at ?? 0) >= needed;
}
