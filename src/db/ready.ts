import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import journal from "../../drizzle/meta/_journal.json" with { type: "json" };

/** True when the database answers and holds every migration this version was built with. A newer database is fine. */
export async function databaseReady(db: Pick<Db, "execute">, needed = Math.max(...journal.entries.map(e => e.when))) {
  const { rows } = await db.execute(sql`select max(created_at)::text as at from drizzle.__drizzle_migrations`) as unknown as { rows: { at: string | null }[] };
  return Number(rows[0]?.at ?? 0) >= needed;
}
