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
import { readSales, updateSales } from "../src/server/sales.ts";
import { readFinance, updateFinance } from "../src/server/finance.ts";
import { readBudgets, readDeposits, saveBudget, updateDeposits } from "../src/server/deposits.ts";
import { aged, balances, funds, total } from "../src/shared/finance.ts";
import { budgetReport, forecast, monthOf } from "../src/shared/cashflow.ts";
import { balance } from "../src/shared/sales.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import type { SessionUser } from "../src/shared/meta.ts";

const ugx = (n: number) => n * 1000;

test("reconcile a credit invoice, partial settlement and deposit, reverse a posting and test a locked period", async () => {
  const pg = new PGlite();
  try {
    const database = drizzle(pg, { schema });
    await migrate(database, { migrationsFolder: "drizzle" });
    const db = database as unknown as Db;
    async function tenant(slug: string) {
      const t = await ensureTenant(db, { slug, name: slug });
      return inTenant(db, t.id, async tx => {
        await seedTenant(tx, {});
        await tx.update(schema.moduleSettings).set({ enabled: (await settings(tx)).enabled.filter(m => m !== "tax") });
        return { id: t.id, config: await settings(tx) };
      });
    }
    const a = await tenant("a"), b = await tenant("b");
    const person = (t: typeof a, fullName: string, role: SessionUser["role"], extra: Partial<SessionUser> = {}): SessionUser => ({
      id: crypto.randomUUID(), fullName, role, tenantId: t.id, tenantName: "t", email: fullName + "@example.test",
      modules: [...t.config.enabled], moduleRevision: t.config.revision, employeeNo: null, departmentCode: null, ...extra });
    const admin = person(a, "Admin", "admin");
    const accountant = person(a, "Accountant", "staff", { financeRole: "post" });
    const seller = person(a, "Sales manager", "staff", { inventoryRole: "manager" });
    const clerk = person(a, "Clerk", "staff", { inventoryRole: "view" });
    for (const m of ["deposits", "cashflow"]) assert.ok(admin.modules.includes(m), m + " is on by default");
    const sell = (u: SessionUser, action: string, data: object = {}) => inTenant(db, a.id, tx => updateSales(tx, u, { action, ...data }));
    const dep = (u: SessionUser, action: string, data: object = {}) => inTenant(db, a.id, tx => updateDeposits(tx, u, { action, ...data }));
    const deps = (u = accountant) => inTenant(db, u.tenantId, tx => readDeposits(tx, u));
    const books = () => inTenant(db, a.id, tx => readFinance(tx, admin));
    const fin = (u: SessionUser, action: string, data: object) => inTenant(db, a.id, tx => updateFinance(tx, u, { id: crypto.randomUUID(), action, ...data }));
    const today = kampalaToday();
    const yesterday = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
    const sale = async () => (await inTenant(db, a.id, tx => readSales(tx, admin))).documents.find(d => d.id === invoice.id)!;

    // A credit invoice for a service.
    const { id: customerId } = await sell(seller, "Customer", { name: "Clinic", terms: 30, creditLimit: 1000000 });
    const { id: serviceId } = await sell(seller, "Service", { name: "Theatre time", price: 100000 });
    const invoice = await sell(seller, "Save", { customerId, location: "MAIN", taxRevision: null, lines: [{ itemId: serviceId, service: true, quantity: 1, price: 100000, discount: 0 }] });
    await sell(seller, "Post", { ...invoice, revision: 0, mode: "Credit" });
    assert.equal(balance(await sale()), ugx(100000));

    // A deposit, then part of it and a bank payment settle the invoice partly.
    await assert.rejects(dep(clerk, "Receive", { side: "Customer", partyId: customerId, day: today, amount: 1, method: "Cash" }), /cannot record/);
    const { id: d1 } = await dep(seller, "Receive", { side: "Customer", partyId: customerId, day: today, amount: 30000, method: "Cash" });
    assert.equal((await inTenant(db, b.id, tx => readDeposits(tx, person(b, "Other", "admin")))).deposits.length, 0, "deposits stay in their tenant");
    await assert.rejects(dep(seller, "Apply", { id: d1, revision: 0, documentId: invoice.id, amount: 40000 }), /Only UGX 30000/);
    await dep(seller, "Apply", { id: d1, revision: 0, documentId: invoice.id, amount: 30000 });
    await assert.rejects(dep(seller, "Apply", { id: d1, revision: 1, documentId: invoice.id, amount: 1 }), /Only UGX 0/);
    await sell(seller, "Collect", { id: invoice.id, revision: (await sale()).revision, amount: 50000, method: "Bank", paymentRef: "BNK-7" });
    const { id: d2 } = await dep(seller, "Receive", { side: "Customer", partyId: customerId, day: today, amount: 15000, method: "Mobile money", reference: "MM-9" });
    await assert.rejects(dep(seller, "Apply", { id: d2, revision: 0, documentId: invoice.id, amount: 15000.5 }), /Only UGX 15000/);
    await dep(seller, "Apply", { id: d2, revision: 0, documentId: invoice.id, amount: 10000 });
    await assert.rejects(dep(seller, "Apply", { id: d1, revision: 1, documentId: invoice.id, amount: 1 }), /Only UGX 0/);
    assert.equal(balance(await sale()), ugx(10000));
    // The rest of the second deposit goes back, approved by someone else.
    await dep(seller, "Refund", { id: d2, revision: 1, amount: 5000, method: "Cash", note: "Overpaid" });
    await assert.rejects(dep(seller, "Refund", { id: d2, revision: 2, amount: 1, method: "Cash" }), /Only UGX 0|awaiting approval/);
    await assert.rejects(dep(seller, "ApproveRefund", { id: d2, revision: 2 }), /Only Finance posters/);
    await dep(accountant, "ApproveRefund", { id: d2, revision: 2 });
    await assert.rejects(dep(admin, "ApproveRefund", { id: d2, revision: 3 }), /No refund is awaiting/);

    // Reconcile: receivables, deposits held and funds agree with the documents.
    let net = balances((await books()).entries);
    assert.equal(net("1100"), ugx(10000));
    assert.equal(net("2300"), 0, "every deposit received is applied or refunded");
    assert.equal(net("1000"), ugx(30000 - 5000));
    assert.equal(net("1010"), ugx(50000));
    assert.equal(net("1020"), ugx(15000));
    assert.equal(net("4000"), -ugx(100000));
    const open = aged((await books()).bills, today);
    assert.deepEqual(open.map(o => [o.party, o.open]), [["Clinic", ugx(10000)]]);

    // An opening balance, entered by Finance only, and reversed: a posting undone in the books.
    await assert.rejects(dep(seller, "Opening", { side: "Customer", partyId: customerId, day: yesterday, amount: 8000 }), /opening balances/);
    const { id: d3 } = await dep(accountant, "Opening", { side: "Customer", partyId: customerId, day: yesterday, amount: 8000, note: "From the old books" });
    assert.equal(balances((await books()).entries)("3000"), ugx(8000));
    await assert.rejects(dep(seller, "Reverse", { id: d3, revision: 0, reason: "x" }), /Only Finance posters/);
    await assert.rejects(dep(accountant, "Reverse", { id: d1, revision: 1, reason: "x" }), /has been used/);
    await dep(accountant, "Reverse", { id: d3, revision: 0, day: today, reason: "Duplicated" });
    await assert.rejects(dep(accountant, "Reverse", { id: d3, revision: 1, reason: "Again" }), /Already reversed/);
    net = balances((await books()).entries);
    assert.equal(net("3000"), 0);
    assert.equal(net("2300"), 0);

    // A locked period refuses back-dated money everywhere it can be entered.
    const { no: journal } = await fin(accountant, "Journal", { day: yesterday, description: "Owner paid a bill", lines: [{ code: "5100", debit: 7 }, { code: "3000", credit: 7 }] });
    await assert.rejects(fin(admin, "Close", { day: today }), /completed days/);
    await fin(admin, "Close", { day: yesterday });
    await assert.rejects(dep(seller, "Receive", { side: "Customer", partyId: customerId, day: yesterday, amount: 1, method: "Cash" }), /closed through/);
    await assert.rejects(dep(accountant, "Opening", { side: "Customer", partyId: customerId, day: yesterday, amount: 1 }), /closed through/);
    await assert.rejects(fin(accountant, "Journal", { day: yesterday, description: "Late", lines: [{ code: "5100", debit: 1 }, { code: "3000", credit: 1 }] }), /closed/);
    await assert.rejects(fin(accountant, "Reverse", { day: yesterday, description: "Undo", no: journal }), /closed/);
    // Reversing the closed day's journal happens on an open day instead.
    await fin(accountant, "Reverse", { day: today, description: "Undo", no: journal });
    const { id: d4 } = await dep(seller, "Receive", { side: "Customer", partyId: customerId, day: today, amount: 5000, method: "Cash" });

    // A credit note sends deposit money applied to the invoice back to the deposits.
    await sell(seller, "Credit", { id: invoice.id, revision: (await sale()).revision, reason: "Cancelled", restock: true, refunded: true });
    const after = (await deps()).deposits;
    assert.equal(after.find(d => d.id === d1)!.available, ugx(30000));
    assert.equal(after.find(d => d.id === d2)!.available, ugx(10000));
    net = balances((await books()).entries);
    assert.equal(net("1100"), 0);
    assert.equal(net("2300"), -after.reduce((n, d) => n + d.available, 0), "deposits held equal what the deposits can still use");
    assert.equal(-net("2300"), ugx(30000 + 10000 + 5000));
    await assert.rejects(inTenant(db, a.id, tx => changeModule(tx, admin, { id: "deposits", enabled: false, revision: a.config.revision })), /open deposits/);

    // The supplier side: an advance paid, then recovered with a second person's approval.
    const [vendor] = await inTenant(db, a.id, tx => tx.insert(schema.purchaseVendors).values({ no: "V-1", name: "Medisupply", contact: "", phone: "", email: "", address: "", tin: "", terms: 30 }).returning());
    await assert.rejects(dep(clerk, "Receive", { side: "Supplier", partyId: vendor.id, day: today, amount: 1, method: "Bank", reference: "x" }), /cannot record/);
    const { id: s1 } = await dep(accountant, "Receive", { side: "Supplier", partyId: vendor.id, day: today, amount: 20000, method: "Bank", reference: "ADV-1" });
    assert.equal(balances((await books()).entries)("1400"), ugx(20000));
    await dep(accountant, "Refund", { id: s1, revision: 0, amount: 20000, method: "Bank", reference: "BACK-1" });
    await assert.rejects(dep(accountant, "ApproveRefund", { id: s1, revision: 1 }), /other than the requester/);
    await dep(admin, "ApproveRefund", { id: s1, revision: 1 });
    net = balances((await books()).entries);
    assert.equal(net("1400"), 0);
    assert.equal(net("1010"), ugx(50000 - 50000), "the bank payment was refunded by the credit note; the advance came back");
    assert.ok((await books()).entries.every(e => total(e.lines) === 0));

    // Cash flow: a budget for this month, compared with actuals and carried into the forecast.
    await assert.rejects(inTenant(db, a.id, tx => saveBudget(tx, seller, { month: monthOf(today), lines: [] })), /Finance posters/);
    await assert.rejects(inTenant(db, a.id, tx => saveBudget(tx, accountant, { month: monthOf(today), lines: [{ code: "1000", amount: "1" }] })), /income and expense/);
    await inTenant(db, a.id, tx => saveBudget(tx, accountant, { month: monthOf(today), lines: [{ code: "4000", amount: "200000" }, { code: "5100", amount: "60000" }] }));
    await inTenant(db, a.id, tx => saveBudget(tx, accountant, { month: monthOf(today), lines: [{ code: "5100", amount: "50000" }] }));
    const plan = await inTenant(db, a.id, tx => readBudgets(tx, admin));
    assert.deepEqual(plan.map(p => [p.code, p.amount]).sort(), [["4000", ugx(200000)], ["5100", ugx(50000)]]);
    const ledger = await books();
    const report = budgetReport(ledger.entries, ledger.accounts, plan, monthOf(today));
    assert.deepEqual(report.find(r => r.code === "4000")!.budget, ugx(200000));
    const rows = forecast(ledger.entries, ledger.accounts, ledger.bills, plan, today);
    const cash = funds.reduce((n, c) => n + balances(ledger.entries)(c), 0);
    assert.equal(rows.length, 6);
    assert.equal(rows[0].opening, cash);
    assert.equal(rows[0].income, ugx(200000) - report.find(r => r.code === "4000")!.actual);
    assert.equal(rows[0].closing, rows[1].opening);
    assert.ok(d4);
  } finally { await pg.close(); }
});
