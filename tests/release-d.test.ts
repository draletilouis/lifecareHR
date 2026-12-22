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
import { readSales, updateSales } from "../src/server/sales.ts";
import { readFinance, updateFinance } from "../src/server/finance.ts";
import { claimAttachment, readExpenses, updateExpenses } from "../src/server/expenses.ts";

import { balances as stockBalances } from "../src/shared/inventory.ts";
import { balances, total } from "../src/shared/finance.ts";
import { balance } from "../src/shared/sales.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import { buildReport } from "../src/server/reports.ts";
import type { SessionUser } from "../src/shared/meta.ts";

async function setup() {
  const pg = new PGlite();
  const database = drizzle(pg, { schema });
  await migrate(database, { migrationsFolder: "drizzle" });
  const db = database as unknown as Db;
  async function tenant(slug: string) {
    const t = await ensureTenant(db, { slug, name: slug });
    return inTenant(db, t.id, async tx => {
      await seedTenant(tx, {});
      // Tax is covered by its own tests. Without it, amounts here are plain UGX.
      await tx.update(schema.moduleSettings).set({ enabled: (await settings(tx)).enabled.filter(m => m !== "tax") });
      return { id: t.id, config: await settings(tx) };
    });
  }
  const a = await tenant("a"), b = await tenant("b");
  const person = (t: typeof a, fullName: string, role: SessionUser["role"], extra: Partial<SessionUser> = {}): SessionUser => ({
    id: crypto.randomUUID(), fullName, role, tenantId: t.id, tenantName: "t", email: fullName + "@example.test",
    modules: [...t.config.enabled], moduleRevision: t.config.revision, employeeNo: null, departmentCode: null, ...extra });
  return { pg, db, a, b, person };
}

test("stock and service sales, discount limits, and a partial return refunded once with correct restocking", async () => {
  const { pg, db, a, b, person } = await setup();
  try {
    const admin = person(a, "Admin", "admin");
    const manager = person(a, "Sales manager", "staff", { inventoryRole: "manager" });
    const cashier = person(a, "Cashier", "staff", { inventoryRole: "operator" });
    for (const m of ["sales", "services", "finance", "cashbook", "expenses"]) assert.ok(admin.modules.includes(m), m + " is on by default");
    const sell = (u: SessionUser, action: string, data: object = {}) => inTenant(db, u.tenantId, tx => updateSales(tx, u, { action, ...data }));
    const read = (u = admin) => inTenant(db, u.tenantId, tx => readSales(tx, u));
    const stock = (action: string, data: object) => inTenant(db, a.id, tx => updateInventory(tx, admin, { action, ...data }));

    const { id: itemId } = await stock("Item", { name: "Gloves", unit: "PCS", category: "GENERAL", cost: 60, tracked: true, price: 100 });
    const opening = await stock("Draft", { kind: "Opening", location: "MAIN", reason: "Count", lines: [
      { itemId, unit: "PCS", lot: "LA", expiry: "2099-01-01", quantity: 5, cost: 60 },
      { itemId, unit: "PCS", lot: "LB", expiry: "2099-06-01", quantity: 5, cost: 60 }] });
    await stock("Post", { ...opening, revision: 0 });
    const { id: customerId } = await sell(manager, "Customer", { name: "Clinic", terms: 30, creditLimit: 500000 });
    await assert.rejects(sell(cashier, "Service", { name: "Consultation", price: 50000 }), /permission/);
    const { id: serviceId } = await sell(manager, "Service", { name: "Consultation", category: "Clinical", price: 50000 });
    assert.equal((await read(person(b, "Other", "admin"))).services.length, 0, "services stay in their tenant");

    // 1. A mixed sale: stock moves for gloves only.
    const gloves = { itemId, unit: "PCS", quantity: 8, price: 100, discount: 5 };
    const consult = { itemId: serviceId, service: true, quantity: 1, price: 50000, discount: 0 };
    const mixed = await sell(cashier, "Save", { location: "MAIN", taxRevision: null, lines: [gloves, consult] });
    await sell(manager, "Post", { ...mixed, revision: 0, mode: "Paid", method: "Cash" });
    let data = await read();
    const sale = data.documents.find(d => d.id === mixed.id)!;
    assert.equal(sale.gross, 50760000);
    assert.equal(sale.cost, 480000);
    assert.equal(balance(sale), 0);
    assert.deepEqual(data.entries.filter(e => e.journalId === sale.journalId).map(e => [e.lot, e.quantity]).sort(), [["LA", -5000], ["LB", -3000]]);

    // 2. Services alone post an invoice without any stock journal.
    const visit = await sell(cashier, "Save", { customerId, location: "MAIN", taxRevision: null, lines: [{ ...consult, quantity: 2 }] });
    await sell(manager, "Post", { ...visit, revision: 0, mode: "Credit" });
    const onAccount = (await read()).documents.find(d => d.id === visit.id)!;
    assert.equal(onAccount.journalId, null);
    assert.equal(balance(onAccount), 100000000);

    // 3. Discounts: above the ceiling nobody may save; above the cap a manager must give a reason.
    const heavy = (discount: number) => ({ location: "MAIN", taxRevision: null, lines: [{ ...gloves, quantity: 1, discount }] });
    await assert.rejects(sell(manager, "Save", { ...heavy(40), overrideReason: "Friend" }), /40% exceeds the maximum of 30%/);
    await assert.rejects(sell(cashier, "Save", heavy(20)), /need a manager/);
    await assert.rejects(sell(manager, "Save", heavy(20)), /reason/);
    const approved = await sell(manager, "Save", { ...heavy(20), overrideReason: "Damaged packaging" });
    assert.equal((await read()).documents.find(d => d.id === approved.id)!.overrideBy, "Sales manager");
    await sell(admin, "SalesSetup", { discountCap: 5, overrideCap: 15 });
    await assert.rejects(sell(manager, "Post", { ...approved, revision: 0, mode: "Paid", method: "Cash" }), /exceeds the maximum of 15%/);
    await assert.rejects(sell(manager, "SalesSetup", { discountCap: 10, overrideCap: 30 }), /administrator/);
    await sell(admin, "SalesSetup", { discountCap: 10, overrideCap: 30 });

    // 4. Partial return of 6 gloves, back to stock. Someone else approves it; the customer is refunded once.
    await assert.rejects(sell(cashier, "Return", { id: sale.id, reason: "Unused", lines: [{ index: 0, quantity: 9, restock: true }] }), /no more of Gloves/);
    const { id: returnId } = await sell(cashier, "Return", { id: sale.id, reason: "Unused", lines: [{ index: 0, quantity: 6, restock: true }] });
    await assert.rejects(sell(cashier, "Return", { id: sale.id, reason: "Again", lines: [{ index: 0, quantity: 1 }] }), /awaiting approval/);
    await assert.rejects(sell(cashier, "ApproveReturn", { returnId, revision: 0 }), /permission/);
    await assert.rejects(sell(manager, "ApproveReturn", { returnId, revision: 0 }), /Choose how it is refunded/);
    await sell(manager, "ApproveReturn", { returnId, revision: 0, refundMethod: "Cash" });
    await assert.rejects(sell(admin, "ApproveReturn", { returnId, revision: 1, refundMethod: "Cash" }), /already decided/);
    data = await read();
    const first = data.returns.find(r => r.id === returnId)!;
    assert.equal(first.credit, 570000);
    assert.equal(first.refund, 570000);
    assert.equal(first.cost, 360000);
    // Restocked into the lots the sale took them from, at the cost they left with.
    const lots = stockBalances(data.entries).filter(l => l.itemId === itemId).map(l => [l.lot, l.balance, l.valueAfter]).sort();
    assert.deepEqual(lots, [["LA", 5000, 300000], ["LB", 3000, 180000]]);
    await assert.rejects(stock("Reverse", { id: first.journalId, revision: 0, comment: "x" }), /sales return/);

    // A manager's own request needs another approver. Damaged goods are credited without restocking.
    const { id: second } = await sell(manager, "Return", { id: sale.id, reason: "Torn", lines: [{ index: 0, quantity: 2, restock: false }] });
    await assert.rejects(sell(manager, "ApproveReturn", { returnId: second, revision: 0, refundMethod: "Cash" }), /different manager/);
    await sell(admin, "ApproveReturn", { returnId: second, revision: 0, refundMethod: "Mobile money", refundReference: "MM1" });
    data = await read();
    const done = data.returns.find(r => r.id === second)!;
    assert.deepEqual([done.status, done.credit, done.refund, done.cost], ["Posted", 190000, 190000, 0]);
    // Everything sold is now returned or still kept: nothing more can come back.
    await assert.rejects(sell(cashier, "Return", { id: sale.id, reason: "More", lines: [{ index: 0, quantity: 0.001 }] }), /no more of Gloves/);
    const { id: rejected } = await sell(cashier, "Return", { id: sale.id, reason: "Changed mind", lines: [{ index: 1, quantity: 1 }] });
    await assert.rejects(sell(manager, "RejectReturn", { returnId: rejected, revision: 0 }), /required fields/);
    await sell(manager, "RejectReturn", { returnId: rejected, revision: 0, note: "Consultation was given" });
    data = await read();
    const after = data.documents.find(d => d.id === sale.id)!;
    assert.equal(balance(after), 0, "refunds exactly match credits on a paid invoice");
    await assert.rejects(sell(manager, "Credit", { id: sale.id, revision: after.revision, reason: "All", restock: true, refunded: true }), /partial returns/);

    // 5. The books: stock at cost, revenue less returns, cash net of the refund, receivable from the service sale.
    const books = await inTenant(db, a.id, tx => readFinance(tx, admin));
    const net = balances(books.entries);
    const returned = data.returns.filter(r => r.status === "Posted");
    const credit = returned.reduce((n, r) => n + r.credit, 0), restocked = returned.reduce((n, r) => n + r.cost, 0);
    assert.equal(net("1200"), 600000 - 480000 + restocked);
    assert.equal(net("5000"), 480000 - restocked);
    // The profit reports count the same sales, returns and cost as the ledger.
    for (const id of ["profit-item", "profit-customer"]) {
      const { total: sum, head } = await inTenant(db, a.id, tx => buildReport(tx, admin, id, "2020-01-01", kampalaToday()));
      assert.equal(sum![head.indexOf("Net sales")], -net("4000") / 1000, id);
      assert.equal(sum![head.indexOf("Cost")], net("5000") / 1000, id);
    }
    assert.equal(net("4000"), -(50760000 + 100000000) + credit);
    assert.equal(net("1000") + net("1020"), 50760000 - credit);
    assert.equal(net("1100"), 100000000);
    assert.ok(books.entries.every(e => total(e.lines) === 0));
    assert.ok(books.entries.some(e => e.source === "Sales return") && books.entries.some(e => e.source === "Refund"));

    // 6. Services cannot be removed while an open sale still sells one.
    await sell(cashier, "Save", { location: "MAIN", taxRevision: null, lines: [consult] });
    await assert.rejects(inTenant(db, a.id, tx => changeModule(tx, admin, { id: "services", enabled: false, revision: a.config.revision })), /service lines/);
    assert.equal((await inTenant(db, a.id, tx => readInventory(tx, admin))).items.length, 1);
  } finally { await pg.close(); }
});

test("expense claims with evidence, independent approval and reimbursement; cashbook receipts and transfers", async () => {
  const { pg, db, a, b, person } = await setup();
  try {
    const admin = person(a, "Admin", "admin");
    const accountant = person(a, "Accountant", "staff", { financeRole: "post" });
    const nurse = person(a, "Nurse", "staff");
    const claim = (u: SessionUser, action: string, data: object = {}) => inTenant(db, u.tenantId, tx => updateExpenses(tx, u, { action, ...data }));
    const read = (u: SessionUser) => inTenant(db, u.tenantId, tx => readExpenses(tx, u));
    const today = kampalaToday();

    await assert.rejects(claim(nurse, "Save", { day: today, account: "1000", amount: 5, description: "Taxi" }), /category/);
    await assert.rejects(claim(nurse, "Save", { day: "2999-01-01", account: "5100", amount: 5, description: "Taxi" }), /up to today/);
    const { id } = await claim(nurse, "Save", { day: today, account: "5100", amount: "12500", description: "Taxi to the regional store" });
    assert.equal((await read(person(a, "Other nurse", "staff"))).claims.length, 0, "staff see only their own claims");
    assert.equal((await read(person(b, "Other", "admin"))).claims.length, 0, "claims stay in their tenant");
    await assert.rejects(claim(nurse, "Submit", { id, revision: 0 }), /Attach a receipt/);
    // Evidence is the claimant's to add while the claim is a draft.
    await assert.rejects(inTenant(db, a.id, tx => claimAttachment(tx, accountant, id, true)), /own draft/);
    await inTenant(db, a.id, async tx => {
      await claimAttachment(tx, nurse, id, true);
      await tx.insert(schema.attachments).values({ tableId: "expenses", recordId: id, fileName: "receipt.pdf", contentType: "application/pdf",
        size: 10, sha256: "0".repeat(64), storageKey: crypto.randomUUID() });
    });
    await claim(nurse, "Submit", { id, revision: 0 });
    await assert.rejects(inTenant(db, a.id, tx => claimAttachment(tx, nurse, id, true)), /own draft/);
    await assert.rejects(claim(nurse, "Approve", { id, revision: 1 }), /administrator or Finance poster/);
    await assert.rejects(claim(accountant, "Pay", { id, revision: 1, fund: "1000" }), /approved claim/);
    await assert.rejects(claim(accountant, "Reject", { id, revision: 1 }), /required fields/);
    await claim(accountant, "Approve", { id, revision: 1, note: "OK" });
    await assert.rejects(claim(nurse, "Cancel", { id, revision: 2 }), /no longer be cancelled/);
    await claim(admin, "Pay", { id, revision: 2, fund: "1000" });
    await assert.rejects(claim(admin, "Pay", { id, revision: 3, fund: "1000" }), /approved claim/);
    const paid = (await read(admin)).claims[0];
    assert.equal(paid.status, "Paid");
    assert.equal(paid.files, 1);

    // The accountant's own claim needs someone else.
    const own = await claim(accountant, "Save", { day: today, account: "5100", amount: 1, description: "Stamps" });
    await inTenant(db, a.id, tx => tx.insert(schema.attachments).values({ tableId: "expenses", recordId: own.id, fileName: "r.png", contentType: "image/png",
      size: 1, sha256: "1".repeat(64), storageKey: crypto.randomUUID() }));
    await claim(accountant, "Submit", { id: own.id, revision: 0 });
    await assert.rejects(claim(accountant, "Approve", { id: own.id, revision: 1 }), /Someone else/);
    await assert.rejects(inTenant(db, a.id, tx => changeModule(tx, admin, { id: "expenses", enabled: false, revision: a.config.revision })), /open expense claims/);

    // Cashbook: receive into the bank, move some to petty cash, reverse a mistake.
    const post = (action: string, data: object) => inTenant(db, a.id, tx => updateFinance(tx, accountant, { id: crypto.randomUUID(), action, day: today, ...data }));
    await assert.rejects(post("Receipt", { bank: "1010", code: "1100", amount: 100, description: "x" }), /income, liability or equity/);
    await post("Receipt", { bank: "1010", code: "4100", amount: 200000, description: "Donation", reference: "BANK-1" });
    await assert.rejects(post("Transfer", { bank: "1010", code: "1010", amount: 5, description: "x" }), /two different/);
    await post("Transfer", { bank: "1000", code: "1010", amount: 50000, description: "Float for petty cash" });
    const { no } = await post("Receipt", { bank: "1000", code: "3000", amount: 7, description: "Mistake" });
    await post("Reverse", { no, description: "Entered in error" });
    const books = await inTenant(db, a.id, tx => readFinance(tx, admin));
    const net = balances(books.entries);
    assert.equal(net("1010"), 150000000);
    assert.equal(net("1000"), 50000000 - 12500000);
    assert.equal(net("5100"), 12500000);
    assert.equal(net("4100"), -200000000);
    assert.equal(net("3000"), 0);
    assert.ok(books.entries.some(e => e.source === "Expense claim" && e.reference === paid.no));
    const viewer = { ...accountant, financeRole: "view" as const };
    await assert.rejects(inTenant(db, a.id, tx => updateFinance(tx, viewer, { id: crypto.randomUUID(), action: "Receipt", day: today, bank: "1000", code: "4100", amount: 1, description: "x" })), /permission/);
  } finally { await pg.close(); }
});
