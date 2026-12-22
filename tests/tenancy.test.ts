import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import { employees, noSeries, tenants, users } from "../src/db/schema.ts";
import { seed } from "../src/db/seed.ts";
import { APP_ROLE, ensureTenant, inTenant, tenantForHost } from "../src/db/tenancy.ts";
import { getNextNo } from "../src/server/noSeries.ts";
import type { Db } from "../src/db/client.ts";

const migrationsFolder = path.join(import.meta.dirname, "..", "drizzle");

/** Postgres errors arrive wrapped by drizzle; the database message is in cause. */
async function refused(p: Promise<unknown>, why: RegExp) {
  await assert.rejects(p, (e: Error & { cause?: Error }) => why.test(`${e.message} ${e.cause?.message ?? ""}`));
}

function rowsOf<T>(res: unknown): T[] {
  return (res as { rows: T[] }).rows;
}

/** One database with the two fictional sample tenants, Life Care Hospital and Nile Clinic. */
const ready = (async () => {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  await seed(db, { sampleData: true });
  const all = await db.select().from(tenants);
  const id = (slug: string) => all.find((t) => t.slug === slug)!.id;
  return { db, lifecare: id("lifecare"), nile: id("nile") };
})();

test("each tenant sees only its own rows", async () => {
  const { db, lifecare, nile } = await ready;
  const names = (t: string) => inTenant(db, t, (tx) => tx.select({ name: employees.fullName }).from(employees));
  const a = await names(lifecare);
  const b = await names(nile);
  assert.equal(a.length, 12);
  assert.deepEqual(b.map((r) => r.name).sort(), ["Alice Ojok", "Ben Draga"]);
  assert.ok(!a.some((r) => b.some((x) => x.name === r.name)));
});

test("keys are unique per tenant, so both tenants have their own EMP-0001 and the same email", async () => {
  const { db, lifecare, nile } = await ready;
  for (const t of [lifecare, nile]) {
    const [e] = await inTenant(db, t, (tx) => tx.select().from(employees).where(eq(employees.no, "EMP-0001")));
    assert.ok(e, "EMP-0001 exists");
    await inTenant(db, t, (tx) => tx.insert(users).values({ email: "same@example.test", fullName: "Same" }));
  }
  // ...but still unique inside one tenant.
  await refused(inTenant(db, nile, (tx) => tx.insert(users).values({ email: "same@example.test" })), /unique|duplicate/i);
});

test("a tenant can neither read, change nor delete another tenant's record, even by id", async () => {
  const { db, lifecare, nile } = await ready;
  const [target] = await inTenant(db, lifecare, (tx) => tx.select().from(employees).where(eq(employees.no, "EMP-0002")));
  const seen = await inTenant(db, nile, (tx) => tx.select().from(employees).where(eq(employees.id, target.id)));
  assert.equal(seen.length, 0);
  const changed = await inTenant(db, nile, (tx) => tx.update(employees).set({ jobTitle: "Hacked" }).where(eq(employees.id, target.id)).returning());
  assert.equal(changed.length, 0);
  const removed = await inTenant(db, nile, (tx) => tx.delete(employees).where(eq(employees.id, target.id)).returning());
  assert.equal(removed.length, 0);
  const [after] = await inTenant(db, lifecare, (tx) => tx.select().from(employees).where(eq(employees.id, target.id)));
  assert.equal(after.jobTitle, target.jobTitle);
});

test("a tenant cannot write a row into another tenant, nor move one there", async () => {
  const { db, lifecare, nile } = await ready;
  await refused(inTenant(db, nile, (tx) => tx.insert(employees).values({ tenantId: lifecare, no: "EMP-9999" })), /row-level security/);
  await refused(
    inTenant(db, nile, (tx) => tx.update(employees).set({ tenantId: lifecare }).where(eq(employees.no, "EMP-0001"))),
    /row-level security/,
  );
});

test("new rows belong to the tenant of the transaction", async () => {
  const { db, nile } = await ready;
  const [row] = await inTenant(db, nile, (tx) => tx.insert(employees).values({ no: "EMP-0500", fullName: "New Hire" }).returning());
  assert.equal(row.tenantId, nile);
});

test("without a tenant the application role sees nothing and can write nothing", async () => {
  const { db } = await ready;
  const result = await db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    await tx.execute(sql.raw(`set local role ${APP_ROLE}`));
    return tx.select().from(employees);
  });
  assert.equal(result.length, 0);
  await assert.rejects(
    db.transaction(async (raw) => {
      const tx = raw as unknown as Db;
      await tx.execute(sql.raw(`set local role ${APP_ROLE}`));
      await tx.insert(employees).values({ no: "EMP-0600" });
    }),
  );
  await assert.rejects(inTenant(db, "not-a-tenant", async () => 1), /tenant is required/);
});

test("the application role cannot change the tenants table", async () => {
  const { db, nile } = await ready;
  await refused(inTenant(db, nile, (tx) => tx.update(tenants).set({ status: "active" })), /permission denied/);
  await refused(inTenant(db, nile, (tx) => tx.insert(tenants).values({ slug: "evil" })), /permission denied/);
});

test("number series count separately per tenant", async () => {
  const { db, lifecare, nile } = await ready;
  const next = (t: string) => inTenant(db, t, (tx) => getNextNo(tx, "VEN"));
  const a1 = await next(lifecare);
  const b1 = await next(nile);
  assert.equal(a1, "VEN-0005"); // four sample vendors already took 1-4
  assert.equal(b1, "VEN-0001");
  const series = await inTenant(db, nile, (tx) => tx.select().from(noSeries));
  assert.ok(series.every((s) => s.tenantId === nile));
});

test("every table but tenants carries tenant_id and is protected by row-level security", async () => {
  const { db } = await ready;
  const res = await db.execute(sql`
    select c.relname as name, c.relrowsecurity as rls,
           exists (select 1 from information_schema.columns k where k.table_schema = 'public' and k.table_name = c.relname and k.column_name = 'tenant_id') as has_tenant,
           exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as has_policy
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'`);
  const tables = rowsOf<{ name: string; rls: boolean; has_tenant: boolean; has_policy: boolean }>(res);
  assert.ok(tables.length >= 10);
  for (const t of tables) {
    if (t.name === "tenants") continue;
    assert.ok(t.has_tenant && t.rls && t.has_policy, `${t.name} must have tenant_id, row-level security and a policy`);
  }
});

test("a web address finds its tenant", async () => {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  const one = await ensureTenant(db, { slug: "acme", name: "Acme", domain: "hr.acme.example" });
  // While there is one tenant, every address leads to it.
  assert.equal((await tenantForHost(db, "anything.example"))?.id, one.id);
  const two = await ensureTenant(db, { slug: "beta", name: "Beta" });
  const find = async (host: string, opts = {}) => (await tenantForHost(db, host, opts))?.slug ?? null;
  assert.equal(await find("hr.acme.example"), "acme");
  assert.equal(await find("HR.Acme.Example:443"), "acme");
  assert.equal(await find("beta.hr.lefori.example", { platformDomain: "hr.lefori.example" }), "beta");
  assert.equal(await find("beta.localhost:3100"), "beta");
  assert.equal(await find("x.beta.hr.lefori.example", { platformDomain: "hr.lefori.example" }), null);
  assert.equal(await find("unknown.example"), null);
  assert.equal(await find("unknown.example", { defaultSlug: "beta" }), "beta");
  assert.equal(two.slug, "beta");
});

test("an installation from before tenants becomes the Life Care Hospital tenant, keeping all its data", async () => {
  // Migrate a copy of the migrations that stops before tenants, add data, then apply the rest.
  const old = mkdtempSync(path.join(tmpdir(), "lefori-migrations-"));
  cpSync(migrationsFolder, old, { recursive: true });
  const journalPath = path.join(old, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8"));
  journal.entries = journal.entries.filter((e: { tag: string }) => e.tag < "0004");
  writeFileSync(journalPath, JSON.stringify(journal));
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: old });
  await db.execute(sql`insert into no_series (code, prefix, last_no_used) values ('EMP', 'EMP-', 2)`);
  await db.execute(sql`insert into departments (code, name) values ('NURSING', 'Nursing')`);
  await db.execute(sql`insert into employees (no, full_name, department_code) values ('EMP-0001', 'Old One', 'NURSING'), ('EMP-0002', 'Old Two', '')`);
  await db.execute(sql`insert into users (email, role, employee_no) values ('admin@example.test', 'admin', 'EMP-0001')`);

  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  const all = await db.select().from(tenants);
  assert.deepEqual(all.map((t) => [t.slug, t.name]), [["lifecare", "Life Care Hospital"]]);
  const lifecare = all[0].id;
  const seen = await inTenant(db, lifecare, async (tx) => ({
    employees: (await tx.select().from(employees)).length,
    users: (await tx.select().from(users)).length,
    next: await getNextNo(tx, "EMP"),
  }));
  assert.deepEqual(seen, { employees: 2, users: 1, next: "EMP-0003" });
  // The setting used to fill in the tenant is not left behind on the connection.
  const leftover = rowsOf<{ v: string | null }>(await db.execute(sql`select current_setting('app.tenant_id', true) as v`));
  assert.ok(!leftover[0].v);
});

test("a new, empty installation gets no tenant until one is set up", async () => {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder });
  assert.equal((await db.select().from(tenants)).length, 0);
});

test("upgrading the previous module defaults preserves removals and restrictions", async () => {
  const old = mkdtempSync(path.join(tmpdir(), "lefori-defaults-"));
  cpSync(migrationsFolder, old, {recursive:true});
  const journalPath = path.join(old,"meta","_journal.json");
  const journal = JSON.parse(readFileSync(journalPath,"utf8"));
  journal.entries = journal.entries.filter((e: {tag:string}) => e.tag < "0009");
  writeFileSync(journalPath,JSON.stringify(journal));
  const pg = new PGlite();
  try {
    const db = drizzle(pg,{schema});
    await migrate(db,{migrationsFolder:old});
    const ids = await db.insert(tenants).values([{slug:"old"},{slug:"removed"},{slug:"restricted"}]).returning();
    for (const org of ids) {
      await db.execute(sql`insert into module_settings (tenant_id,restricted) values (${org.id},${org.slug==="restricted"?"{tasks}":"{}"}::text[])`);
    }
    await db.insert(schema.changeLogEntries).values({tenantId:ids[1].id,recordId:ids[1].id,tableId:"modules",field:"tasks",type:"Modify",newValue:"Disabled"});
    await migrate(db,{migrationsFolder});
    const rows = await db.select().from(schema.moduleSettings);
    for (const org of ids) {
      const row = rows.find(r=>r.tenantId===org.id)!;
      assert.equal(row.enabled.includes("tasks"),org.slug==="old");
      assert.ok(row.enabled.includes("inventory"));
      assert.ok(row.enabled.includes("purchases"));
      assert.ok(row.enabled.includes("sales"));
      assert.ok(row.enabled.includes("finance"));
      assert.equal(row.enabled.includes("payroll"),row.enabled.includes("people"));
      for(const key of ["attendance","leave","roster"])assert.equal(row.enabled.includes(key),row.enabled.includes("people"));
      assert.ok(row.enabled.includes("transfers"));
      assert.equal(row.enabled.includes("supplies"),row.enabled.includes("people"));
      for(const key of ["services","expenses","cashbook","deposits","cashflow","deals","restaurant","signatures","reports","communications","enterprise","performance","recruitment","lifecycle"])assert.ok(row.enabled.includes(key));
      assert.equal(row.revision,org.slug==="old"?24:23);
    }
  } finally { await pg.close(); }
});
