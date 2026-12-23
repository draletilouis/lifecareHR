import "server-only";
import { clock } from "../server/jobClock.ts";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";
import { seed } from "./seed.ts";
import { inTenant } from "./tenancy.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

const migrationsFolder = path.join(process.cwd(), "drizzle");

/**
 * The embedded database with fictional sample data and published test passwords. Used in development, or in
 * production only when LIFECARE_DEMO=1 is set on purpose, so a missing DATABASE_URL can never quietly
 * serve sample accounts on a real installation.
 */
export function usesSampleDatabase() {
  return !process.env.DATABASE_URL && (process.env.NODE_ENV !== "production" || process.env.LIFECARE_DEMO === "1");
}

async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    db = drizzle(new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX) || 10 }), { schema }) as unknown as Db;
    // Production databases are migrated by `npm run db:migrate` at release time, not here.
    await seed(db, { sampleData: false });
  } else {
    if (!usesSampleDatabase()) {
      throw new Error("DATABASE_URL is not set. A production installation needs PostgreSQL (or LIFECARE_DEMO=1 for a sample-data demo).");
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const dir = process.env.LIFECARE_SAMPLE_DIR || path.join(process.cwd(), ".data", "lifecare");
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
  clock.wake();
  return getBackgroundDb();
}

export function getBackgroundDb(): Promise<Db> {
  g.__lifecareDb ??= open().catch((e) => {
    g.__lifecareDb = undefined;
    throw e;
  });
  return g.__lifecareDb;
}

/** Runs fn in a transaction limited to one tenant's rows. All tenant data access goes through here. */
export async function withTenant<T>(tenantId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  try { return await inTenant(await getDb(), tenantId, fn); }
  finally { clock.wake(); }
}
