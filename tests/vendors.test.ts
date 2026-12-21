import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import { contracts, noSeries, vendors } from "../src/db/schema.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { getNextNo } from "../src/server/noSeries.ts";
import { newRecordHref, pages } from "../src/shared/meta.ts";
import type { Db } from "../src/db/client.ts";

const migrationsFolder = path.join(import.meta.dirname, "..", "drizzle");

function rowsOf<T>(res: unknown): T[] {
  return (res as { rows: T[] }).rows;
}

/** A database migrated only up to (not including) the migration whose tag starts with `before`. */
async function migratedBefore(before: string) {
  const old = mkdtempSync(path.join(tmpdir(), "lefori-migrations-"));
  cpSync(migrationsFolder, old, { recursive: true });
  const journalPath = path.join(old, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.filter((e: { tag: string }) => e.tag < before);
  writeFileSync(journalPath, JSON.stringify(journal));
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: old });
  return db;
}

test("contractors, their contracts, files, history and number series become vendors", async () => {
  const db = await migratedBefore("0006");
  const t = await ensureTenant(db, { slug: "lifecare", name: "Life Care Hospital" });
  await inTenant(db, t.id, async (tx) => {
    await tx.execute(sql`insert into no_series (code, description, prefix, last_no_used) values ('CON', 'Contractors', 'CON-', 1)`);
    await tx.execute(sql`insert into contractors (no, name) values ('CON-0001', 'Arua Clean Services Ltd')`);
    await tx.execute(sql`insert into contracts (no, party_type, party_no, party_name) values ('CTR-2026-0001', 'contractor', 'CON-0001', 'Arua Clean Services Ltd'), ('CTR-2026-0002', 'employee', 'EMP-0001', 'Someone')`);
    const [c] = rowsOf<{ id: string }>(await tx.execute(sql`select id from contractors`));
    await tx.execute(sql`insert into attachments (table_id, record_id, file_name, content_type, size, sha256, storage_key) values ('contractors', ${c.id}, 'licence.pdf', 'application/pdf', 1, 'x', 'k1')`);
    await tx.execute(sql`insert into change_log_entries (table_id, record_id, type) values ('contractors', ${c.id}, 'Insert')`);
  });

  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  const seen = await inTenant(db, t.id, async (tx) => ({
    vendors: (await tx.select({ no: vendors.no }).from(vendors)).map((v) => v.no),
    parties: (await tx.select({ type: contracts.partyType }).from(contracts).orderBy(contracts.no)).map((c) => c.type),
    tables: rowsOf(await tx.execute(sql`select table_id from attachments union all select table_id from change_log_entries`)),
    series: (await tx.select().from(noSeries)).map((s) => [s.code, s.description, s.prefix]),
    // A series that has numbered records keeps its prefix, so numbers stay in one sequence.
    next: await getNextNo(tx, "VEN"),
  }));
  assert.deepEqual(seen, {
    vendors: ["CON-0001"],
    parties: ["vendor", "employee"],
    tables: [{ table_id: "vendors" }, { table_id: "vendors" }],
    series: [["VEN", "Vendors", "CON-"]],
    next: "CON-0002",
  });
});

test("an unused contractor series takes the vendor prefix", async () => {
  const db = await migratedBefore("0006");
  const t = await ensureTenant(db, { slug: "nile", name: "Nile Clinic" });
  await inTenant(db, t.id, (tx) => tx.execute(sql`insert into no_series (code, description, prefix) values ('CON', 'Contractors', 'CON-')`));
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  assert.equal(await inTenant(db, t.id, (tx) => getNextNo(tx, "VEN")), "VEN-0001");
});

test("New on the employee and vendor contract lists starts that kind of contract", () => {
  const list = (id: string) => pages[id] as Extract<(typeof pages)[string], { kind: "list" }>;
  assert.equal(newRecordHref(list("employee-contracts")), "/p/contract/new?v.partyType=employee");
  assert.equal(newRecordHref(list("vendor-contracts")), "/p/contract/new?v.partyType=vendor");
  assert.equal(newRecordHref(list("vendors")), "/p/vendor/new");
});
