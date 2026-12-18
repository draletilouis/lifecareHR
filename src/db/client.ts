import "server-only";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";
import { seed } from "./seed.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    db = drizzle(new Pool({ connectionString: url }), { schema }) as unknown as Db;
    // Production databases are migrated by `npm run db:migrate` at release time, not here.
    await seed(db, { sampleData: false });
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const dir = path.join(process.cwd(), ".data", "lifecare");
    mkdirSync(dir, { recursive: true });
    const pg = drizzle(new PGlite(dir), { schema });
    await migrate(pg, { migrationsFolder });
    db = pg as unknown as Db;
    await seed(db, { sampleData: true });
  }
  return db;
}

const g = globalThis as unknown as { __lifecareDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__lifecareDb ??= open().catch((e) => {
    g.__lifecareDb = undefined;
    throw e;
  });
  return g.__lifecareDb;
}
