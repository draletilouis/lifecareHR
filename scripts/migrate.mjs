// Applies database migrations to the PostgreSQL in DATABASE_URL. Run at release time, before the new version starts.
import path from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) {
  console.log("No DATABASE_URL set: the embedded local database migrates itself on start.");
  process.exit(0);
}
const pool = new pg.Pool({ connectionString: url });
try {
  await migrate(drizzle(pool), { migrationsFolder: path.join(import.meta.dirname, "..", "drizzle") });
  console.log("Database is up to date.");
} finally {
  await pool.end();
}
