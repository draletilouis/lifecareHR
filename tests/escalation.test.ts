import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { and, eq } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { settings } from "../src/server/modules.ts";
import { readWork, updateWork } from "../src/server/work.ts";
import { seedTenant } from "../src/db/seed.ts";
import { escalationDue, slaState, slaTarget } from "../src/shared/workflow.ts";
import type { SessionUser } from "../src/shared/meta.ts";

const HOUR = 3_600_000;

test("response targets come from priority or the due date, and restart after it", () => {
  const start = "2026-12-21T06:00:00Z";
  const clock = (priority: string, dueDate: string | null = null, status = "Open") => ({priority, status, dueDate, slaStartedAt: start});
  assert.equal(slaTarget(clock("Urgent")).toISOString(), "2026-12-21T10:00:00.000Z");
  assert.equal(slaTarget(clock("Normal")).toISOString(), "2026-12-24T06:00:00.000Z");
  // A due date ends at midnight in Kampala, 21:00 UTC.
  assert.equal(slaTarget(clock("Urgent", "2026-12-23")).toISOString(), "2026-12-23T21:00:00.000Z");
  // A due date already behind a restarted clock falls back to the priority target.
  assert.equal(slaTarget(clock("High", "2026-12-20")).toISOString(), "2026-12-22T06:00:00.000Z");
  const at = (h: number) => new Date(Date.parse(start) + h * HOUR);
  assert.equal(slaState(clock("Urgent"), at(1)), "On track");
  assert.equal(slaState(clock("Urgent"), at(3.5)), "At risk");
  assert.equal(slaState(clock("Urgent"), at(4)), "Overdue");
  assert.equal(slaState(clock("Urgent", null, "Awaiting approval"), at(50)), "With requester");
  assert.deepEqual([3.9, 4, 7.9, 8].map(h => escalationDue(clock("Urgent"), at(h))), [0, 1, 1, 2]);
  assert.equal(escalationDue(clock("Urgent", null, "Awaiting approval"), at(50)), 0);
  assert.equal(escalationDue(clock("Urgent", null, "Closed"), at(50)), 0);
});

test("assign, escalate, return, resubmit evidence, approve the right version, and escalation stops", async () => {
  const pg = new PGlite();
  const database = drizzle(pg, {schema});
  await migrate(database, {migrationsFolder: "drizzle"});
  const db = database as unknown as Db;
  async function account(slug: string, fullName: string, role: SessionUser["role"]): Promise<SessionUser> {
    const tenant = await ensureTenant(db, {slug, name: slug});
    return inTenant(db, tenant.id, async tx => {
      await seedTenant(tx, {});
      const [u] = await tx.insert(schema.users).values({fullName, role, email: fullName + "@example.test"}).returning();
      const config = await settings(tx);
      return {id: u.id, email: u.email, fullName, role, tenantId: tenant.id, tenantName: slug, employeeNo: null,
        departmentCode: null, modules: config.enabled, moduleRevision: config.revision};
    });
  }
  const admin = await account("first", "Admin", "admin");
  const deputy = await account("first", "Deputy", "admin");
  const requester = await account("first", "Requester", "staff");
  const responder = await account("first", "Responder", "staff");
  const colleague = await account("first", "Colleague", "hr");
  const other = await account("second", "Other admin", "admin");
  const otherStaff = await account("second", "Other staff", "staff");

  const read = (user: SessionUser, id: string | null, now?: Date) => inTenant(db, user.tenantId, tx => readWork(tx, user, id, now));
  const act = (user: SessionUser, action: string, fields: object) =>
    inTenant(db, user.tenantId, tx => updateWork(tx, user, {action, ...fields}));
  const unread = async (user: SessionUser) => ((await read(user, "alerts")) as {unread: number}).unread;
  const detail = async (user: SessionUser, id: string, now?: Date) => {
    const result = await read(user, id, now);
    assert.ok("item" in result && result.item);
    return result as {item: typeof schema.workItems.$inferSelect; history: {action: string; actorName: string}[]};
  };
  const escalations = (tenantId: string, id: string) => inTenant(db, tenantId, tx =>
    tx.select().from(schema.changeLogEntries).where(and(eq(schema.changeLogEntries.recordId, id), eq(schema.changeLogEntries.field, "Escalation"))));

  const {id} = await act(requester, "Create", {subject: "Oxygen cylinders short on ward 3", kind: "Inquiry", priority: "Urgent", assignee: responder.id});
  const {id: elsewhere} = await act(otherStaff, "Create", {subject: "Other tenant", kind: "Task", priority: "Urgent", assignee: other.id});
  const start = new Date((await detail(requester, id)).item.slaStartedAt).getTime();
  const at = (h: number) => new Date(start + h * HOUR);
  await act(responder, "Seen", {id});
  await act(requester, "Seen", {id});

  // Before the target nothing happens.
  assert.equal((await detail(responder, id, at(3.5))).item.escalationLevel, 0);
  assert.equal(await unread(requester), 0);

  // The target passes: requester and responder are told once, however often the queue is read.
  assert.equal((await detail(responder, id, at(5))).item.escalationLevel, 1);
  await read(requester, null, at(6));
  await read(colleague, "alerts", at(7));
  assert.equal(await unread(requester), 1);
  assert.equal(await unread(responder), 1);
  assert.equal(await unread(admin), 0);
  assert.equal((await escalations(admin.tenantId, id)).length, 1);

  // A full window later, administrators are told. Requester and responder are not told twice.
  await read(colleague, "alerts", at(9));
  assert.equal((await detail(admin, id)).item.escalationLevel, 2);
  assert.equal(await unread(admin), 1);
  assert.equal(await unread(deputy), 1);
  assert.equal(await unread(requester), 1);
  assert.equal(await unread(colleague), 0);
  assert.equal((await escalations(admin.tenantId, id)).length, 2);
  const history = (await detail(admin, id)).history;
  assert.equal(history.filter(e => e.actorName === "SLA monitor").length, 2, "each escalation appears once in the history");

  // Each organisation's sweep is separate: the other item escalates only when it is read there, and only it.
  const otherItems = () => inTenant(db, other.tenantId, tx => tx.select().from(schema.workItems));
  assert.deepEqual((await otherItems()).map(r => [r.id, r.escalationLevel]), [[elsewhere, 0]]);
  await read(other, "alerts", at(5));
  assert.deepEqual((await otherItems()).map(r => [r.id, r.escalationLevel]), [[elsewhere, 1]]);
  assert.equal(await unread(admin), 1);
  assert.equal((await escalations(admin.tenantId, id)).length, 2);

  // Submitting hands it to the requester: the clock stops and nothing escalates.
  await act(responder, "Submit", {id, revision: 0, note: "Two cylinders sent from stores"});
  await read(admin, null, at(100));
  assert.equal((await escalations(admin.tenantId, id)).length, 2);

  // Returning gives the responder a fresh window.
  await act(requester, "Return", {id, revision: 1, note: "Attach the issue note"});
  const returned = await detail(requester, id);
  assert.equal(returned.item.escalationLevel, 0);
  assert.equal(returned.item.escalatedAt, null);
  const restart = new Date(returned.item.slaStartedAt).getTime();
  assert.ok(restart >= start);
  assert.equal((await detail(responder, id, new Date(restart + 3 * HOUR))).item.escalationLevel, 0);

  // Evidence is resubmitted. Approval must name the version that was submitted.
  await act(responder, "Submit", {id, revision: 2, note: "Issue note SI-0042 attached"});
  await assert.rejects(act(requester, "Approve", {id, revision: 1}), /changed/);
  await act(requester, "Approve", {id, revision: 3});
  const closed = await detail(requester, id, new Date(restart + 1000 * HOUR));
  assert.equal(closed.item.status, "Closed");
  assert.equal((await escalations(admin.tenantId, id)).length, 2, "escalation stops once the item is closed");
  await pg.close();
});
