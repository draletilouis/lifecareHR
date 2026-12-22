import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { seedTenant } from "../src/db/seed.ts";
import { changeModule, settings } from "../src/server/modules.ts";
import { hashPassword } from "../src/server/password.ts";
import { readSales, updateSales } from "../src/server/sales.ts";
import { readDeals, updateDeals } from "../src/server/deals.ts";
import { readRestaurant, updateRestaurant } from "../src/server/restaurant.ts";
import { readSignatures, updateSignatures } from "../src/server/signatures.ts";
import { deliver, mailer, openLink, readCommunications, updateCommunications } from "../src/server/communications.ts";
import { buildReport, readReports, runDue, updateReports } from "../src/server/reports.ts";
import { readFinance } from "../src/server/finance.ts";
import { toCsv, toPdf, toXlsx } from "../src/server/exports.ts";
import { balances } from "../src/shared/finance.ts";
import { dealForecast } from "../src/shared/deals.ts";
import { canonical } from "../src/shared/documents.ts";
import { mayRead, nextRun, reportPeriod, type ReportTable } from "../src/shared/reports.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import type { SessionUser } from "../src/shared/meta.ts";

const ugx = (n: number) => n * 1000, today = kampalaToday();
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const PASSWORD = "sign-here-please";

async function world() {
  const pg = new PGlite(), database = drizzle(pg, { schema });
  await migrate(database, { migrationsFolder: "drizzle" });
  const db = database as unknown as Db, hash = await hashPassword(PASSWORD);
  async function tenant(slug: string) {
    const t = await ensureTenant(db, { slug, name: slug.toUpperCase() });
    return inTenant(db, t.id, async tx => {
      await seedTenant(tx, {});
      await tx.update(schema.moduleSettings).set({ enabled: (await settings(tx)).enabled.filter(m => m !== "tax") });
      return { id: t.id, slug, name: t.name };
    });
  }
  const a = await tenant("alpha"), b = await tenant("beta");
  async function person(t: typeof a, fullName: string, extra: Partial<SessionUser> = {}) {
    const values = { fullName, email: fullName.toLowerCase().replace(/ /g, ".") + "@example.test", role: extra.role ?? "staff", inventoryRole: extra.inventoryRole ?? "", financeRole: extra.financeRole ?? "", passwordHash: hash };
    const [row] = await inTenant(db, t.id, tx => tx.insert(schema.users).values(values).returning());
    return { id: row.id, tenant: t };
  }
  // The user as the session would load them now, with the modules as they stand.
  const as = (p: Awaited<ReturnType<typeof person>>) => inTenant(db, p.tenant.id, async (tx): Promise<SessionUser> => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, p.id)), config = await settings(tx);
    return { id: u.id, fullName: u.fullName, email: u.email, role: u.role as SessionUser["role"], inventoryRole: u.inventoryRole, financeRole: u.financeRole, tenantId: p.tenant.id, tenantName: p.tenant.name,
      modules: config.enabled, moduleRevision: config.revision, employeeNo: null, departmentCode: null };
  });
  type P = Awaited<ReturnType<typeof person>>;
  const run = async <T>(p: P, fn: (tx: Db, u: SessionUser) => Promise<T>) => { const u = await as(p); return inTenant(db, p.tenant.id, tx => fn(tx, u)); };
  const module = (p: P, id: string, enabled: boolean) => run(p, async (tx, u) => changeModule(tx, u, { id, enabled, revision: u.moduleRevision }));
  return { pg, db, a, b, person, as, run, module };
}

test("convert a deal and verify a signed version", async () => {
  const { pg, a, b, person, run } = await world();
  try {
    const admin = await person(a, "Admin", { role: "admin" }), manager = await person(a, "Manager", { inventoryRole: "manager" });
    const rep = await person(a, "Rep", { inventoryRole: "operator" }), other = await person(a, "Other rep", { inventoryRole: "operator" }), viewer = await person(a, "Viewer", { inventoryRole: "view" });
    const nurse = await person(a, "Nurse"), stranger = await person(b, "Stranger", { role: "admin" });
    const deal = (p: typeof admin, action: string, data: object = {}) => run(p, (tx, u) => updateDeals(tx, u, { action, ...data }));
    const deals = async (p = manager) => (await run(p, readDeals)).deals;
    const { id: customerId } = await run(manager, (tx, u) => updateSales(tx, u, { action: "Customer", name: "Clinic", terms: 30, creditLimit: 5_000_000 }));
    const { id: serviceId } = await run(manager, (tx, u) => updateSales(tx, u, { action: "Service", name: "Installation", price: 200_000 }));

    const draft = { title: "New theatre", customerId, kind: "Deal", stage: "Lead", value: "500000", closeOn: plus(20) };
    await assert.rejects(deal(nurse, "Save", draft), /Sales access/);
    await assert.rejects(deal(viewer, "Save", draft), /cannot|not change/);
    await assert.rejects(deal(rep, "Save", { ...draft, owner: manager.id }), /Only a manager can assign/);
    await assert.rejects(deal(rep, "Save", { ...draft, kind: "Tender" }), /required fields/);
    const { id } = await deal(rep, "Save", draft);
    const { id: tender } = await deal(manager, "Save", { ...draft, title: "Ministry tender", kind: "Tender", reference: "MOH/1", deadline: plus(5), bidFee: "50000", owner: other.id });
    assert.equal((await deals()).length, 2);
    assert.deepEqual((await deals(rep)).map(d => d.title), ["New theatre"], "a rep sees their own deals only");
    assert.equal((await deals(stranger)).length, 0, "deals stay in their tenant");
    await assert.rejects(deal(rep, "Activity", { id: tender, revision: 0, kind: "Call", note: "x" }), /not found/);
    await assert.rejects(run(stranger, (tx, u) => updateDeals(tx, u, { action: "Stage", id, revision: 0, stage: "Qualified" })), /not found/);

    await deal(rep, "Activity", { id, revision: 0, kind: "Call", note: "Wants a quote", nextOn: plus(2) });
    await assert.rejects(deal(rep, "Activity", { id, revision: 0, kind: "Call", note: "Again" }), /changed/);
    await deal(rep, "Cost", { id, revision: 1, day: today, description: "Site visit", amount: "30000" });
    const quote = (revision: number, quantity: number) => deal(rep, "Quote", { id, revision, location: "MAIN", lines: [{ itemId: serviceId, service: true, quantity, price: 200_000, discount: 0 }] });
    await quote(2, 2);
    let [d] = await deals(rep);
    assert.equal(d.sale!.status, "Quote"); assert.equal(d.stage, "Proposal"); assert.equal(d.value, ugx(400_000)); assert.equal(d.costs[0].amount, ugx(30_000));

    // Two people sign the quotation, then it changes.
    const sign = (p: typeof admin, action: string, data: object = {}) => run(p, (tx, u) => updateSignatures(tx, u, { action, ...data }));
    const paper = async (p = manager) => (await run(p, readSignatures)).documents.find(x => x.id === d.sale!.id)!;
    await assert.rejects(sign(manager, "Signer", { userId: manager.id, title: "Director" }), /Only an administrator/);
    await sign(admin, "Signer", { userId: manager.id, title: "Director", stamp: "ALPHA LTD" });
    const first = await paper(), request = { source: "sale", recordId: first.id, hash: first.hash, password: PASSWORD };
    await assert.rejects(sign(rep, "Sign", request), /authorise you/);
    await assert.rejects(sign(manager, "Sign", { ...request, password: "wrong" }), /password is not correct/);
    await sign(manager, "Sign", request);
    await assert.rejects(sign(manager, "Sign", request), /already signed/);
    assert.equal((await paper()).state, "Signed");
    await quote(3, 3);
    const changed = await paper();
    assert.equal(changed.state, "Changed since signing");
    assert.equal(changed.signatures[0].intact, true); assert.equal(changed.signatures[0].snapshot.gross, ugx(400_000), "the signed version stays readable");
    await assert.rejects(sign(manager, "Sign", request), /changed while you were reading/);
    const second = await sign(manager, "Sign", { ...request, hash: changed.hash }) as { version: number };
    assert.equal(second.version, 2);
    assert.equal((await paper()).state, "Signed");
    // Tampering with the stored copy shows.
    const original = (await paper()).signatures.find(s => s.version === 1)!;
    const store = (snapshot: typeof original.snapshot) => run(admin, tx => tx.update(schema.documentSignatures).set({ snapshot }).where(eq(schema.documentSignatures.id, original.id)));
    await store({ ...original.snapshot, gross: 1 });
    assert.equal((await paper()).signatures.find(s => s.version === 1)!.intact, false);
    await store(original.snapshot);
    await sign(manager, "Revoke", { id: (await paper()).signatures.find(s => s.version === 2)!.id, reason: "Wrong price" });
    assert.notEqual((await paper()).state, "Signed");
    assert.equal((await run(stranger, readSignatures)).documents.length, 0);

    // Winning makes the quote a sales order. Only someone who manages Sales can do that.
    [d] = await deals(rep);
    await assert.rejects(deal(rep, "Win", { id, revision: d.revision }), /management permission/);
    await deal(manager, "Win", { id, revision: d.revision, reason: "Best price" });
    d = (await deals()).find(x => x.id === id)!;
    assert.equal(d.status, "Won"); assert.equal(d.sale!.status, "Draft"); assert.equal(d.value, ugx(600_000)); assert.equal(d.closedOn, today);
    const [order] = (await run(manager, readSales)).documents;
    await run(manager, (tx, u) => updateSales(tx, u, { action: "Post", id: order.id, revision: order.revision, mode: "Credit", taxRevision: null }));
    await assert.rejects(deal(manager, "Reopen", { id, revision: d.revision, reason: "Mistake" }), /posted/);
    await assert.rejects(deal(manager, "Lose", { id: tender, revision: 0 }), /required fields/);
    await deal(manager, "Lose", { id: tender, revision: 0, reason: "Too expensive" });
    await deal(manager, "Reopen", { id: tender, revision: 1, reason: "Tender extended" });
    await assert.rejects(deal(rep, "Target", { owner: rep.id, month: today.slice(0, 7), amount: "1000000" }), /Only a manager/);
    await deal(manager, "Target", { owner: rep.id, month: today.slice(0, 7), amount: "1000000" });
    await deal(manager, "Target", { owner: rep.id, month: today.slice(0, 7), amount: "1200000" });
    const { deals: all, targets } = await run(manager, readDeals), months = dealForecast(all, targets, today);
    assert.equal(months[0].won, ugx(600_000)); assert.equal(months[0].target, ugx(1_200_000), "a target is replaced, not added");
    assert.equal(months.reduce((n, m) => n + m.expected, 0), ugx(50_000), "10% of the open tender");
  } finally { await pg.close(); }
});

test("settle a check through the kitchen, and take a bulk order from proforma to invoice", async () => {
  const { pg, a, b, person, run, module } = await world();
  try {
    const admin = await person(a, "Admin", { role: "admin" }), manager = await person(a, "Manager", { inventoryRole: "manager" }), waiter = await person(a, "Waiter", { inventoryRole: "operator" });
    const stranger = await person(b, "Stranger", { role: "admin" });
    const act = (p: typeof admin, action: string, data: object = {}) => run(p, (tx, u) => updateRestaurant(tx, u, { action, ...data }));
    const read = (p = manager) => run(p, readRestaurant), check = async (id: string) => (await read()).checks.find(c => c.id === id)!;
    const { id: customerId } = await run(manager, (tx, u) => updateSales(tx, u, { action: "Customer", name: "Wedding", terms: 0, creditLimit: 0 }));
    await assert.rejects(act(waiter, "Menu", { kind: "Dish", name: "Pilau", category: "Mains", station: "Kitchen", price: 15000 }), /Only a Sales manager/);
    await act(manager, "Menu", { kind: "Dish", name: "Pilau", category: "Mains", station: "Kitchen", price: 15000 });
    await act(manager, "Menu", { kind: "Dish", name: "Cake", category: "Sweets", station: "Counter", price: 5000 });
    const menu = (await read()).menu, pilau = menu.find(m => m.name === "Pilau")!, cake = menu.find(m => m.name === "Cake")!;
    assert.equal((await read(stranger)).menu.length, 0);

    const { id } = await act(waiter, "Open", { kind: "Table", label: "Table 4", location: "MAIN" });
    const step = async (p: typeof admin, action: string, data: object = {}) => act(p, action, { id, revision: (await check(id)).revision, ...data });
    const line = async (name: string, n = 0) => (await check(id)).lines.filter(l => l.name === name)[n];
    await assert.rejects(step(waiter, "Settle", { mode: "Paid", method: "Cash" }), /Only a Sales manager/);
    await assert.rejects(step(manager, "Settle", { mode: "Paid", method: "Cash" }), /nothing to charge/);
    await step(waiter, "Add", { lines: [{ menuId: pilau.id, quantity: 2, note: "No onions" }, { menuId: cake.id, quantity: 1 }] });
    await step(waiter, "Send");
    assert.equal((await line("Pilau")).status, "Sent"); assert.equal((await line("Cake")).status, "Served", "counter items skip the kitchen");
    // The menu price changes while the guest is seated. This check keeps the price they ordered at.
    await act(manager, "Menu", { id: pilau.id, revision: 0, name: "Pilau", category: "Mains", station: "Kitchen", price: 18000 });
    await step(waiter, "Add", { lines: [{ menuId: pilau.id, quantity: 1 }] });
    await step(waiter, "Send");
    await assert.rejects(step(manager, "Settle", { mode: "Paid", method: "Cash" }), /not ready/);
    await step(waiter, "Ready", { key: (await line("Pilau")).key });
    await step(waiter, "Serve", { key: (await line("Pilau")).key });
    await assert.rejects(step(waiter, "Refire", { key: (await line("Pilau")).key }), /required fields/);
    await step(waiter, "Refire", { key: (await line("Pilau")).key, reason: "Cold" });
    assert.equal((await line("Pilau")).refires, 1);
    await step(waiter, "Ready", { key: (await line("Pilau")).key });
    await assert.rejects(step(waiter, "Void", { key: (await line("Pilau", 1)).key, reason: "Mistake" }), /Only a Sales manager voids/);
    await step(manager, "Void", { key: (await line("Pilau", 1)).key, reason: "Ordered twice" });
    await assert.rejects(step(waiter, "Cancel", { reason: "Left" }), /Void what was already sent/);
    await assert.rejects(module(admin, "restaurant", false), /open checks/);
    // Taking a dish off the menu does not stop a seated guest from paying for it.
    await act(manager, "Menu", { id: cake.id, revision: 0, name: "Cake", category: "Sweets", station: "Counter", price: 5000, blocked: true });
    await step(manager, "Settle", { mode: "Paid", method: "Cash" });
    const settled = await check(id), books = await run(admin, readFinance), net = balances(books.entries);
    assert.equal(settled.status, "Settled"); assert.equal(settled.sale!.status, "Posted");
    assert.equal(net("1000"), ugx(35_000)); assert.equal(net("4000"), -ugx(35_000));
    assert.equal((await run(manager, readSales)).services.find(s => s.name === "Cake")!.blocked, true, "still off the menu");
    await assert.rejects(step(waiter, "Add", { lines: [{ menuId: pilau.id, quantity: 1 }] }), /settled/);

    await assert.rejects(act(waiter, "Open", { kind: "Bulk", label: "Wedding", location: "MAIN", dueOn: plus(9) }), /needs a customer/);
    const bulk = await act(waiter, "Open", { kind: "Bulk", label: "Wedding", location: "MAIN", dueOn: plus(9), customerId });
    const go = async (p: typeof admin, action: string, data: object = {}) => act(p, action, { id: bulk.id, revision: (await check(bulk.id)).revision, ...data });
    await go(waiter, "Add", { lines: [{ menuId: pilau.id, quantity: 100 }] });
    await go(waiter, "Proforma");
    const proforma = (await check(bulk.id)).sale!;
    assert.equal(proforma.status, "Quote");
    await go(waiter, "Add", { lines: [{ menuId: pilau.id, quantity: 20 }] });
    await go(waiter, "Proforma");
    assert.equal((await check(bulk.id)).sale!.id, proforma.id, "the proforma is updated, not repeated");
    await go(waiter, "Send");
    for (const l of (await check(bulk.id)).lines) await go(waiter, "Ready", { key: l.key });
    await go(manager, "Settle", { mode: "Paid", method: "Bank", paymentRef: "TT-1" });
    const done = await check(bulk.id);
    assert.equal(done.sale!.id, proforma.id); assert.ok(done.sale!.invoice);
    assert.equal(balances((await run(admin, readFinance)).entries)("1010"), ugx(120 * 18_000));
    await module(admin, "restaurant", false);
  } finally { await pg.close(); }
});

test("a scheduled report runs, and disabling its source cancels it", async () => {
  const { pg, a, b, person, as, run, module, db } = await world();
  try {
    const admin = await person(a, "Admin", { role: "admin" }), manager = await person(a, "Manager", { inventoryRole: "manager" }), hr = await person(a, "Hr", { role: "hr" });
    const stranger = await person(b, "Stranger", { role: "admin" });
    const { id: serviceId } = await run(manager, (tx, u) => updateSales(tx, u, { action: "Service", name: "Scan", price: 80_000 }));
    const sale = await run(manager, (tx, u) => updateSales(tx, u, { action: "Save", location: "MAIN", taxRevision: null, lines: [{ itemId: serviceId, service: true, quantity: 1, price: 80_000, discount: 0 }] }));
    await run(manager, (tx, u) => updateSales(tx, u, { action: "Post", ...sale, revision: 0, taxRevision: null, mode: "Paid", method: "Cash" }));
    const report = (p: typeof admin, id: string, from = today, to = today) => run(p, (tx, u) => buildReport(tx, u, id, from, to));
    const items = await report(manager, "profit-item");
    assert.deepEqual(items.rows, [[items.rows[0][0], "Scan", 1, 80_000, 0, 80_000, 100]]);
    assert.equal((await report(manager, "profit-item", plus(-9), plus(-1))).rows.length, 0);
    await assert.rejects(report(hr, "profit-item"), /not available/); await assert.rejects(report(manager, "headcount"), /not available/);
    for (const id of ["profit-customer", "profit-loss", "ageing", "stock", "pipeline", "contracts", "headcount"]) assert.ok((await report(admin, id)).head.length, id);
    const pl = await report(admin, "profit-loss");
    assert.equal(pl.total!.at(-1), 80_000, "profit agrees with the item report");

    const change = (p: typeof admin, action: string, data: object = {}) => run(p, (tx, u) => updateReports(tx, u, { action, ...data }));
    const read = async (p = manager) => await run(p, (tx, u) => readReports(tx, u, new URLSearchParams())) as Extract<Awaited<ReturnType<typeof readReports>>, { reports: unknown }>;
    const plan = { name: "Daily profit", report: "profit-item", frequency: "Daily", startOn: today, recipients: [manager.id, admin.id] };
    await assert.rejects(change(manager, "Save", { ...plan, recipients: [hr.id] }), /Hr cannot open/);
    await assert.rejects(change(hr, "Save", plan), /can open/);
    await assert.rejects(change(manager, "Save", { ...plan, recipients: [stranger.id] }), /cannot open/);
    const { id } = await change(manager, "Save", plan);
    const due = (now = new Date()) => inTenant(db, a.id, tx => runDue(tx, a, now));
    assert.equal(await due(), 1); assert.equal(await due(), 0, "once a day");
    let mine = await read();
    assert.equal(mine.runs.length, 1); assert.equal(mine.runs[0].unread, true); assert.equal((await read(hr)).runs.length, 0); assert.equal((await read(stranger)).runs.length, 0);
    await change(manager, "Seen", { id: mine.runs[0].id });
    assert.equal((await read()).runs[0].unread, false); assert.equal((await read(admin)).runs[0].unread, true);
    const tomorrow = new Date(Date.now() + 86_400_000);
    assert.equal(await due(tomorrow), 1);
    mine = await read();
    assert.equal(mine.runs[0].content.rows[0][3], 80_000, "tomorrow's run covers today's sale");

    // The exit demonstration. Deals and Restaurant depend on Sales, so they go first.
    const { id: people } = await change(hr, "Save", { ...plan, name: "Staff", report: "headcount", recipients: [hr.id] });
    for (const m of ["deals", "restaurant", "services", "sales"]) await module(admin, m, false);
    const [stopped] = (await read(admin)).schedules.filter(s => s.id === id);
    assert.equal(stopped.status, "Stopped"); assert.match(stopped.reason, /Sales was removed/);
    assert.equal((await read(admin)).schedules.find(s => s.id === people)!.status, "Active", "unrelated schedules keep running");
    assert.equal(await due(new Date(Date.now() + 2 * 86_400_000)), 1, "only the headcount report runs");
    assert.equal((await read()).runs.length, 0, "old runs close with their source");
    await assert.rejects(change(admin, "Restart", { id, revision: stopped.revision }), /no longer open/);
    await module(admin, "sales", true);
    assert.equal((await read(admin)).schedules.find(s => s.id === id)!.status, "Stopped", "it does not come back by itself");
    await change(manager, "Restart", { id, revision: stopped.revision });
    assert.equal((await read()).schedules[0].status, "Active");
    // Someone who loses access stops receiving, and the schedule stops with them.
    await inTenant(db, a.id, tx => tx.update(schema.users).set({ inventoryRole: "" }).where(eq(schema.users.id, manager.id)));
    assert.equal(await due(new Date(Date.now() + 9 * 86_400_000)), 1);
    assert.match((await read(admin)).schedules.find(s => s.id === id)!.reason, /can no longer open/);
    assert.equal(mayRead(await as(manager), "profit-item"), false);
  } finally { await pg.close(); }
});

test("documents are shared by link only while every condition holds, and email retries", async () => {
  const { pg, a, b, db, person, run, module } = await world();
  try {
    const admin = await person(a, "Admin", { role: "admin" }), manager = await person(a, "Manager", { inventoryRole: "manager" }), rep = await person(a, "Rep", { inventoryRole: "operator" });
    const stranger = await person(b, "Stranger", { role: "admin" });
    const { id: serviceId } = await run(manager, (tx, u) => updateSales(tx, u, { action: "Service", name: "Scan", price: 80_000 }));
    const save = (quantity: number, sale: object = {}) => run(manager, (tx, u) => updateSales(tx, u, { action: "Save", ...sale, quote: true, location: "MAIN", taxRevision: null, lines: [{ itemId: serviceId, service: true, quantity, price: 80_000, discount: 0 }] }));
    const { id: recordId } = await save(1);
    const act = (p: typeof admin, action: string, data: object = {}) => run(p, (tx, u) => updateCommunications(tx, u, { action, ...data }, p.tenant.slug, "https://app.example.test")) as Promise<{ id: string; url?: string }>;
    const share = { source: "sale", recordId, days: 7 };
    await assert.rejects(act(manager, "Share", share), /links are off/);
    await assert.rejects(act(manager, "Setup", { publicLinks: true }), /Only an administrator/);
    await act(admin, "Setup", { publicLinks: true, email: true });
    await assert.rejects(act(rep, "Share", share), /administrators and managers/);
    await act(stranger, "Setup", { publicLinks: true });
    await assert.rejects(act(stranger, "Share", share), /cannot be shared/);
    const { url, id } = await act(manager, "Share", share), token = url!.split("/share/")[1];
    const [stored] = await inTenant(db, a.id, tx => tx.select().from(schema.publicLinks));
    assert.ok(!JSON.stringify(stored).includes(token.split(".")[1]), "the secret itself is not stored");
    assert.equal((await openLink(db, token))!.snapshot.gross, ugx(80_000));
    assert.equal(await openLink(db, token.replace("alpha", "beta")), null); assert.equal(await openLink(db, token.slice(0, -1)), null); assert.equal(await openLink(db, "nonsense"), null);
    const [quote] = (await run(manager, readSales)).documents;
    await save(2, { id: recordId, revision: quote.revision });
    const later = (await openLink(db, token))!;
    assert.equal(later.snapshot.gross, ugx(80_000), "the link keeps its version"); assert.equal(later.changed, true);
    const listed = await run(manager, readCommunications);
    assert.equal(listed.links[0].views, 2); assert.ok(!("tokenHash" in listed.links[0]));
    await act(manager, "Revoke", { id }); assert.equal(await openLink(db, token), null);
    const again = (await act(manager, "Share", share)).url!.split("/share/")[1];
    await inTenant(db, a.id, tx => tx.update(schema.publicLinks).set({ expiresOn: plus(-1) }).where(eq(schema.publicLinks.revoked, "")));
    assert.equal(await openLink(db, again), null, "expired");
    const third = (await act(manager, "Share", share)).url!.split("/share/")[1];
    await module(admin, "communications", false); assert.equal(await openLink(db, third), null);
    await module(admin, "communications", true); assert.equal(await openLink(db, third), null, "removing the module ended its links for good");

    // Email needs a configured service. Without one nothing is queued.
    assert.equal(mailer({} as NodeJS.ProcessEnv), null);
    await assert.rejects(act(manager, "Share", { ...share, to: "client@example.test" }), /Email is not available/);
    process.env.MAIL_API_KEY = "test"; process.env.MAIL_FROM = "app@example.test";
    try {
      await assert.rejects(act(manager, "Share", { ...share, to: "a@example.test, b@example.test" }), /one valid email/);
      await act(manager, "Share", { ...share, to: "client@example.test" });
      const sent: string[] = [], tenantRun = <T>(fn: (tx: Db) => Promise<T>) => inTenant(db, a.id, fn);
      let now = Date.now();
      const ids = new Set<string>(), down = async (m: { id: string }) => { ids.add(m.id); throw new Error("down"); };
      assert.equal(await deliver(tenantRun, down, new Date(now += 1000)), 0);
      assert.equal(await deliver(tenantRun, async m => { sent.push(m.to); }, new Date(now += 1000)), 0, "waits before trying again");
      assert.equal(await deliver(tenantRun, async m => { ids.add(m.id); sent.push(m.to); assert.match(m.body, /https:\/\/app\.example\.test\/share\/alpha\./); }, new Date(now += 600_000)), 1);
      assert.deepEqual(sent, ["client@example.test"]); assert.equal(ids.size, 1);
      const [m] = await tenantRun(tx => tx.select().from(schema.messages));
      assert.equal(m.status, "Sent"); assert.ok(!m.body.includes("/share/"), "a sent message no longer holds the link");
      const { id: last } = await act(manager, "Share", { ...share, to: "client@example.test" });
      await act(manager, "Revoke", { id: last });
      assert.equal(await deliver(tenantRun, async () => assert.fail("a revoked link is not sent"), new Date(now += 600_000)), 0);
      await act(manager, "Share", { ...share, to: "client@example.test" });
      for (let i = 0; i < 4; i++) await deliver(tenantRun, down, new Date(now += 3_600_000));
      assert.deepEqual((await tenantRun(tx => tx.select().from(schema.messages))).map(x => x.status).sort(), ["Cancelled", "Failed", "Sent"]);
    } finally { delete process.env.MAIL_API_KEY; delete process.env.MAIL_FROM; }
  } finally { await pg.close(); }
});

test("report periods, dates and files", async () => {
  assert.deepEqual(reportPeriod("Daily", "2026-03-01"), { from: "2026-02-28", to: "2026-02-28" });
  assert.deepEqual(reportPeriod("Weekly", "2026-03-09"), { from: "2026-03-02", to: "2026-03-08" });
  assert.deepEqual(reportPeriod("Monthly", "2026-03-15"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(nextRun("Monthly", "2026-01-31", "2026-01-31"), "2026-02-28"); assert.equal(nextRun("Monthly", "2026-01-31", "2026-02-28"), "2026-03-31");
  assert.equal(nextRun("Monthly", "2026-01-31", "2026-12-31"), "2027-01-31"); assert.equal(nextRun("Weekly", "2026-03-02", "2026-03-20"), "2026-03-23"); assert.equal(nextRun("Daily", "2026-03-02", "2026-03-05"), "2026-03-06");
  assert.equal(canonical({ b: 1, a: [{ d: undefined, c: 2 }] }), canonical({ a: [{ c: 2 }], b: 1 }));
  const r: ReportTable = { title: "Sales & \u0141\u00f3d\u017a", period: "2026", head: ["Name", "Amount"], rows: [["=HYPERLINK(\"x\")", 1.5], ["A, B", -2], ...Array.from({ length: 80 }, (_, i): [string, number] => ["Row " + i, i])], total: ["Total", 1] };
  const csv = toCsv(r);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")",1.5`)); assert.ok(csv.includes('"A, B",-2'));
  const book = toXlsx(r);
  assert.equal(book.readUInt32LE(0), 0x04034b50); assert.equal(book.readUInt16LE(book.length - 12), 6); assert.ok(book.includes("Sales &amp; "));
  const pdf = await toPdf(r, "Alpha");
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});
