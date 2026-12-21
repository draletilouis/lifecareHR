import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { seedTenant } from "../src/db/seed.ts";
import { changeModule, settings } from "../src/server/modules.ts";
import { readInventory, updateInventory } from "../src/server/inventory.ts";
import { readPurchases, updatePurchases } from "../src/server/purchases.ts";
import { readSupplies, readTransfers, updateSupplies, updateTransfers } from "../src/server/supplies.ts";
import { balances, summarise } from "../src/shared/inventory.ts";
import { transitOf } from "../src/shared/supplies.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import type { SessionUser } from "../src/shared/meta.ts";

test("receive a partial order into two lots, transfer, issue to a ward and reconcile with movement history", async () => {
  const pg = new PGlite();
  try {
    const database = drizzle(pg, { schema });
    await migrate(database, { migrationsFolder: "drizzle" });
    const db = database as unknown as Db;
    async function tenant(slug: string) {
      const t = await ensureTenant(db, { slug, name: slug });
      return inTenant(db, t.id, async tx => {
        await seedTenant(tx, {});
        await tx.insert(schema.departments).values([
          { code: "NURSING", name: "Nursing", costCenter: "CC200" }, { code: "OPD", name: "Outpatient", costCenter: "CC400" }]);
        // Tax is covered by its own tests. Without it, amounts here are plain UGX.
        await tx.update(schema.moduleSettings).set({ enabled: (await settings(tx)).enabled.filter(m => m !== "tax") });
        return { id: t.id, config: await settings(tx) };
      });
    }
    const a = await tenant("a"), b = await tenant("b");
    const person = (t: typeof a, fullName: string, role: SessionUser["role"], extra: Partial<SessionUser> = {}): SessionUser => ({
      id: crypto.randomUUID(), fullName, role, tenantId: t.id, tenantName: "t", email: fullName + "@example.test",
      modules: [...t.config.enabled], moduleRevision: t.config.revision, employeeNo: null, departmentCode: null, ...extra });
    const admin = person(a, "Admin", "admin");
    const manager = person(a, "Store manager", "staff", { inventoryRole: "manager" });
    const keeper = person(a, "Theatre storekeeper", "staff", { inventoryRole: "operator" });
    const head = person(a, "Head nurse", "head", { departmentCode: "NURSING" });
    const nurse = person(a, "Ward nurse", "staff", { departmentCode: "NURSING" });
    const clerk = person(a, "OPD clerk", "staff", { departmentCode: "OPD" });
    const outsider = person(b, "Other manager", "staff", { inventoryRole: "manager" });

    const run = <T>(u: SessionUser, fn: (tx: Db) => Promise<T>) => inTenant(db, u.tenantId, fn);
    const stock = (u: SessionUser, action: string, data: object) => run(u, tx => updateInventory(tx, u, { action, ...data }));
    const buy = (action: string, data: object) => run(manager, tx => updatePurchases(tx, manager, { action, ...data }));
    const move = (u: SessionUser, action: string, data: object) => run(u, tx => updateTransfers(tx, u, { action, ...data }));
    const supply = (u: SessionUser, action: string, data: object) => run(u, tx => updateSupplies(tx, u, { action, ...data }));
    const transfers = (u = manager) => run(u, tx => readTransfers(tx, u));
    const supplies = (u: SessionUser) => run(u, tx => readSupplies(tx, u));
    const ledger = async () => (await run(manager, tx => readInventory(tx, manager))).entries;

    // Purchase ten pairs of gloves and receive six of them in two deliveries, each its own lot.
    await stock(manager, "Setup", { kind: "Location", code: "THEATRE", name: "Theatre store" });
    const { id: itemId } = await stock(manager, "Item", { name: "Sterile gloves", unit: "PAIR", category: "GENERAL", cost: 100, tracked: true });
    const { id: vendorId } = await buy("Vendor", { name: "MedSupply", terms: 30, tin: "T1" });
    const order = await buy("Save", { vendorId, location: "MAIN", inclusive: true, taxRevision: null, lines: [{ itemId, unit: "PAIR", quantity: 10, cost: 100 }] });
    await buy("Release", { ...order, revision: 0, taxRevision: null });
    await buy("Receive", { ...order, revision: 1, taxRevision: null, reference: "DN-1", lines: [{ itemId, lot: "A", expiry: "2099-01-01", quantity: 4, cost: 100 }] });
    await buy("Receive", { ...order, revision: 2, taxRevision: null, reference: "DN-2", lines: [{ itemId, lot: "B", expiry: "2098-06-01", quantity: 2, cost: 100 }] });
    assert.equal((await run(manager, tx => readPurchases(tx, manager))).orders[0].status, "Partial");

    // Transfer five to the theatre. Tracked stock leaves earliest-expiry first and keeps its lots on the road.
    await assert.rejects(move(manager, "Save", { from: "MAIN", to: "MAIN", reason: "x", lines: [{ itemId, quantity: 5 }] }), /different locations/);
    await assert.rejects(move(manager, "Save", { from: "MAIN", to: transitOf("TO-1"), reason: "x", lines: [{ itemId, quantity: 5 }] }), /Inventory setup/);
    const { id: transferId } = await move(keeper, "Save", { from: "MAIN", to: "THEATRE", reason: "Weekly top-up", lines: [{ itemId, quantity: 5 }] });
    await assert.rejects(move(keeper, "Dispatch", { id: transferId, revision: 0 }), /permission/);
    await assert.rejects(move(outsider, "Dispatch", { id: transferId, revision: 0 }), /not found/);
    await move(manager, "Dispatch", { id: transferId, revision: 0 });
    let t = (await transfers()).orders[0];
    assert.equal(t.status, "In transit");
    assert.deepEqual(t.position.map(p => [p.lot, p.inTransit]).sort(), [["A", 3000], ["B", 2000]]);
    const items = (await run(manager, tx => readInventory(tx, manager))).items;
    const summary = summarise(items, balances(await ledger()), kampalaToday())[0];
    assert.equal(summary.stock, 6, "stock in transit still belongs to the organisation");
    assert.equal(summary.available, 1, "but cannot be used until it is received");

    // The dispatcher cannot confirm their own delivery. The theatre receives part of it.
    await assert.rejects(move(manager, "Receive", { id: transferId, revision: 1 }), /different person/);
    await assert.rejects(move(keeper, "Receive", { id: transferId, revision: 1, lines: [{ itemId, lot: "A", quantity: 4 }] }), /exceeds/);
    await move(keeper, "Receive", { id: transferId, revision: 1, lines: [{ itemId, lot: "B", quantity: 2 }, { itemId, lot: "A", quantity: 2 }] });
    t = (await transfers()).orders[0];
    assert.equal(t.status, "In transit");
    const dispatch = t.legs[0].journalId;
    await assert.rejects(stock(manager, "Reverse", { id: dispatch, revision: 0, comment: "undo" }), /belongs to TO-/);
    await assert.rejects(move(keeper, "Write off", { id: transferId, revision: 2, note: "Damaged" }), /permission/);
    await assert.rejects(move(manager, "Write off", { id: transferId, revision: 2 }), /reason/);
    await move(manager, "Write off", { id: transferId, revision: 2, note: "One pair torn in transit" });
    t = (await transfers()).orders[0];
    assert.equal(t.status, "Completed");
    assert.deepEqual(t.position.map(p => [p.lot, p.dispatched, p.received, p.writtenOff, p.inTransit]).sort(),
      [["A", 3000, 2000, 1000, 0], ["B", 2000, 2000, 0, 0]]);
    await assert.rejects(move(manager, "Write off", { id: transferId, revision: 3, note: "again" }), /Nothing is in transit/);

    // The ward asks for three pairs from the theatre store. Its head approves two and the store issues them.
    await assert.rejects(supply(clerk, "Save", { department: "NURSING", location: "THEATRE", reason: "x", lines: [{ itemId, quantity: 3 }] }), /own department/);
    const { id: reqId } = await supply(nurse, "Save", { department: "NURSING", location: "THEATRE", reason: "Ward 3 dressings", lines: [{ itemId, quantity: 3 }] });
    await supply(nurse, "Submit", { id: reqId, revision: 0 });
    await assert.rejects(run(admin, tx => changeModule(tx, admin, { id: "supplies", enabled: false, revision: admin.moduleRevision })), /open requisitions/);
    await assert.rejects(supply(nurse, "Approve", { id: reqId, revision: 1 }), /department head/);
    await assert.rejects(supply(keeper, "Issue", { id: reqId, revision: 1 }), /approved/);
    await assert.rejects(supply(head, "Approve", { id: reqId, revision: 1, lines: [{ itemId, approved: 4 }] }), /no more than/);
    await supply(head, "Approve", { id: reqId, revision: 1, lines: [{ itemId, approved: 2 }], note: "Two for now" });
    await assert.rejects(supply(nurse, "Issue", { id: reqId, revision: 2 }), /permission/);
    await supply(keeper, "Issue", { id: reqId, revision: 2, lines: [{ itemId, quantity: 1 }] });
    await assert.rejects(supply(keeper, "Issue", { id: reqId, revision: 3, lines: [{ itemId, quantity: 2 }] }), /outstanding/);
    await supply(keeper, "Issue", { id: reqId, revision: 3 });
    let r = (await supplies(nurse)).requisitions[0];
    assert.equal(r.status, "Issued");
    assert.deepEqual(r.position.map(p => [p.lot, p.issued]), [["B", 2000]], "issues take the earliest-expiring lot");
    await assert.rejects(supply(keeper, "Return", { id: reqId, revision: 4, lines: [{ itemId, lot: "B", quantity: 3 }] }), /exceeds/);
    await supply(keeper, "Return", { id: reqId, revision: 4, lines: [{ itemId, lot: "B", quantity: 1 }], note: "Unused" });
    r = (await supplies(nurse)).requisitions[0];
    assert.deepEqual(r.position.map(p => [p.lot, p.issued, p.returned, p.value]), [["B", 2000, 1000, 100000]]);
    assert.equal((await supplies(clerk)).requisitions.length, 0, "another department sees none of it");
    const usage = (await supplies(manager)).consumption;
    assert.deepEqual(usage.map(c => [c.code, c.costCenter, c.value, c.quantity]), [["NURSING", "CC200", 100, [{ itemId, issued: 2, returned: 1 }]]]);

    // Reconcile: six received = one in the main store + three in the theatre + one written off + one consumed by the ward.
    const entries = await ledger();
    const sum = (where: (e: typeof entries[number]) => boolean) => entries.filter(where).reduce((n, e) => n + e.quantity, 0);
    const lots = balances(entries).filter(l => l.itemId === itemId);
    const at = (place: string) => lots.filter(l => l.location === place).reduce((n, l) => n + l.balance, 0);
    assert.equal(at("MAIN"), 1000);
    assert.equal(at("THEATRE"), 3000);
    assert.equal(at(transitOf(t.no)), 0);
    assert.equal(sum(e => e.kind === "Receipt"), 6000);
    assert.equal(sum(e => e.kind === "Negative adjustment"), -1000);
    assert.equal(sum(e => e.kind === "Issue") + sum(e => e.kind === "Return"), -1000);
    assert.equal(sum(() => true), at("MAIN") + at("THEATRE"), "every movement is accounted for in the closing balances");
    assert.equal(entries.reduce((n, e) => n + e.value, 0), lots.reduce((n, l) => n + l.valueAfter, 0), "and so is every shilling");
    assert.equal((await transfers(outsider)).orders.length, 0);
  } finally { await pg.close(); }
});
