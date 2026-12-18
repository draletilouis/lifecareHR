import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { seedTenant } from "../src/db/seed.ts";
import { APP_ROLE, ensureTenant } from "../src/db/tenancy.ts";
import { assignNo, formatNo, getNextNo } from "../src/server/noSeries.ts";
import { sql } from "drizzle-orm";
import { fieldOf, isManualKey, tables } from "../src/shared/meta.ts";
import type { Db } from "../src/db/client.ts";

/** A new database whose one connection works as a single tenant, under row-level security like the app. */
async function freshDb() {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: path.join(import.meta.dirname, "..", "drizzle") });
  const tenant = await ensureTenant(db, { slug: "test", name: "Test" });
  await db.execute(sql`select set_config('app.tenant_id', ${tenant.id}, false)`);
  await db.execute(sql.raw(`set role ${APP_ROLE}`));
  await seedTenant(db, {});
  return db;
}

test("formats plain and yearly numbers", () => {
  assert.equal(formatNo({ prefix: "EMP-", digits: 4, yearly: false }, 2026, 7), "EMP-0007");
  assert.equal(formatNo({ prefix: "LV-", digits: 4, yearly: true }, 2026, 12), "LV-2026-0012");
});

test("hands out consecutive numbers", async () => {
  const db = await freshDb();
  assert.equal(await getNextNo(db, "EMP"), "EMP-0001");
  assert.equal(await getNextNo(db, "EMP"), "EMP-0002");
});

test("never hands out the same number twice under load", async () => {
  const db = await freshDb();
  const nos = await Promise.all(Array.from({ length: 25 }, () => getNextNo(db, "EMP")));
  assert.equal(new Set(nos).size, 25);
});

test("yearly series restart in a new Kampala year", async () => {
  const db = await freshDb();
  // 31 Dec 2026 22:00 UTC is already 1 Jan 2027 in Kampala (UTC+3).
  assert.equal(await getNextNo(db, "LEAVE", new Date("2026-12-31T20:00:00Z")), "LV-2026-0001");
  assert.equal(await getNextNo(db, "LEAVE", new Date("2026-12-31T20:30:00Z")), "LV-2026-0002");
  assert.equal(await getNextNo(db, "LEAVE", new Date("2026-12-31T22:00:00Z")), "LV-2027-0001");
});

test("unknown series is a clear error", async () => {
  const db = await freshDb();
  await assert.rejects(getNextNo(db, "NOPE"), /No. Series NOPE does not exist/);
});

test("an automatic series assigns the next free number, skipping numbers already in use", async () => {
  const db = await freshDb();
  const used = new Set(["EMP-0002"]);
  const taken = async (no: string) => used.has(no);
  assert.equal(await assignNo(db, "EMP", "", taken), "EMP-0001");
  assert.equal(await assignNo(db, "EMP", "", taken), "EMP-0003");
});

test("an automatic series refuses a typed number", async () => {
  const db = await freshDb();
  await assert.rejects(assignNo(db, "EMP", "LCH-117", async () => false), /numbered automatically/);
});

test("a manual series keeps the typed number and never assigns one", async () => {
  const db = await freshDb();
  await db.execute(sql`update no_series set numbering = 'manual' where code = 'EMP'`);
  assert.equal(await assignNo(db, "EMP", "LCH-117", async () => false), "LCH-117");
  await assert.rejects(assignNo(db, "EMP", "", async () => false), /No. must have a value. No. Series EMP is numbered manually/);
  // A manual series does not use up numbers.
  const res = await db.execute<{ last_no_used: number }>(sql`select last_no_used from no_series where code = 'EMP'`);
  assert.equal((res as unknown as { rows: Array<{ last_no_used: number }> }).rows[0].last_no_used, 0);
});

test("every series starts out automatic", async () => {
  const db = await freshDb();
  const res = await db.execute<{ numbering: string }>(sql`select numbering from no_series`);
  const rows = (res as unknown as { rows: Array<{ numbering: string }> }).rows;
  assert.ok(rows.length > 0 && rows.every((r) => r.numbering === "automatic"));
});

test("only the No. of numbered tables can be typed on a new record", () => {
  assert.equal(isManualKey(tables.employees, fieldOf(tables.employees, "no")), true);
  assert.equal(isManualKey(tables.contractors, fieldOf(tables.contractors, "no")), true);
  assert.equal(isManualKey(tables.contracts, fieldOf(tables.contracts, "no")), true);
  assert.equal(isManualKey(tables.employees, fieldOf(tables.employees, "firstName")), false);
  assert.equal(isManualKey(tables.departments, fieldOf(tables.departments, "code")), false);
});