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

test("a blank No. takes the next number, skipping numbers already typed by hand", async () => {
  const db = await freshDb();
  const used = new Set(["EMP-0002"]);
  const taken = async (no: string) => used.has(no);
  assert.equal(await assignNo(db, "EMP", "", taken), "EMP-0001");
  assert.equal(await assignNo(db, "EMP", "", taken), "EMP-0003");
});

test("a typed No. is kept when the series allows manual numbers", async () => {
  const db = await freshDb();
  assert.equal(await assignNo(db, "EMP", "LCH-117", async () => false), "LCH-117");
  // Typing a number does not use up one from the series.
  assert.equal(await getNextNo(db, "EMP"), "EMP-0001");
});

test("a typed No. is refused when the series does not allow manual numbers", async () => {
  const db = await freshDb();
  await db.execute(sql`update no_series set manual_nos = false where code = 'EMP'`);
  await assert.rejects(assignNo(db, "EMP", "LCH-117", async () => false), /does not allow manual numbers/);
  assert.equal(await assignNo(db, "EMP", "", async () => false), "EMP-0001");
});

test("every series allows manual numbers until an administrator turns it off", async () => {
  const db = await freshDb();
  const res = await db.execute<{ code: string; manual_nos: boolean }>(sql`select code, manual_nos from no_series`);
  const rows = (res as unknown as { rows: Array<{ code: string; manual_nos: boolean }> }).rows;
  assert.ok(rows.length > 0 && rows.every((r) => r.manual_nos));
});

test("only the No. of numbered tables can be typed on a new record", () => {
  assert.equal(isManualKey(tables.employees, fieldOf(tables.employees, "no")), true);
  assert.equal(isManualKey(tables.contractors, fieldOf(tables.contractors, "no")), true);
  assert.equal(isManualKey(tables.contracts, fieldOf(tables.contracts, "no")), true);
  assert.equal(isManualKey(tables.employees, fieldOf(tables.employees, "firstName")), false);
  assert.equal(isManualKey(tables.departments, fieldOf(tables.departments, "code")), false);
});