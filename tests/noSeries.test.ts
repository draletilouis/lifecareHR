import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import { seed } from "../src/db/seed.ts";
import { formatNo, getNextNo } from "../src/server/noSeries.ts";
import type { Db } from "../src/db/client.ts";

async function freshDb() {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: path.join(import.meta.dirname, "..", "drizzle") });
  await seed(db as unknown as Db, { sampleData: false });
  return db as unknown as Db;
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
