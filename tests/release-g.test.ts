import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq, sql } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { asTenant, ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { seedTenant } from "../src/db/seed.ts";
import { changeModule, settings } from "../src/server/modules.ts";
import { hashPassword } from "../src/server/password.ts";
import { loginPlatform, manageOrganisation } from "../src/server/platform.ts";
import { billingCallback, decideImport, readImports, readOperations, recordFault, register, updateOperations } from "../src/server/platformOps.ts";
import { readEnterprise, updateEnterprise } from "../src/server/enterprise.ts";
import { consignmentAlerts, readConsignments, updateConsignments } from "../src/server/consignments.ts";
import { readInventory, updateInventory } from "../src/server/inventory.ts";
import { readFinance } from "../src/server/finance.ts";
import { updateExpenses } from "../src/server/expenses.ts";
import { updateSales } from "../src/server/sales.ts";
import { across, consolidated, lineOpen, openValue, sharedStock, type OrgColumn } from "../src/shared/enterprise.ts";
import { balances } from "../src/shared/finance.ts";
import { addMonths, subscriptionState } from "../src/shared/platform.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import type { SessionUser } from "../src/shared/meta.ts";

const today = kampalaToday(), ugx = (n: number) => n * 1000;
const plus = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const PASSWORD = "platform-passphrase";

async function world() {
  const pg = new PGlite(), database = drizzle(pg, { schema });
  await migrate(database, { migrationsFolder: "drizzle" });
  const db = database as unknown as Db;
  async function tenant(slug: string) {
    const t = await ensureTenant(db, { slug, name: slug.toUpperCase() });
    return inTenant(db, t.id, async tx => {
      await seedTenant(tx, {});
      await tx.update(schema.moduleSettings).set({ enabled: (await settings(tx)).enabled.filter(m => m !== "tax") });
      return { id: t.id, slug, name: t.name };
    });
  }
  const group = await tenant("group"), shop = await tenant("shop"), other = await tenant("other");
  type T = typeof group;
  async function person(t: T, fullName: string, extra: Partial<SessionUser> = {}) {
    const [row] = await inTenant(db, t.id, tx => tx.insert(schema.users).values({ fullName, email: extra.email ?? fullName.toLowerCase().replace(/ /g, ".") + "@example.test", role: extra.role ?? "staff", inventoryRole: extra.inventoryRole ?? "", financeRole: extra.financeRole ?? "" }).returning());
    return { id: row.id, tenant: t };
  }
  type P = Awaited<ReturnType<typeof person>>;
  const as = (p: P) => inTenant(db, p.tenant.id, async (tx): Promise<SessionUser> => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, p.id)), config = await settings(tx);
    const linked = await tx.select().from(schema.enterpriseAccess).where(eq(schema.enterpriseAccess.userId, p.id));
    return { id: u.id, fullName: u.fullName, email: u.email, role: u.role as SessionUser["role"], inventoryRole: u.inventoryRole, financeRole: u.financeRole, tenantId: p.tenant.id, tenantName: p.tenant.name,
      modules: config.enabled, moduleRevision: config.revision, employeeNo: null, departmentCode: null, enterprise: linked.length > 0 };
  });
  const run = async <R>(p: P, fn: (tx: Db, u: SessionUser) => Promise<R>) => { const u = await as(p); return inTenant(db, p.tenant.id, tx => fn(tx, u)); };
  const ent = async (p: P, action: string, data: object = {}) => updateEnterprise(db, await as(p), { action, ...data }) as Promise<{ id: string; code?: string; invoice?: string; gross?: number }>;
  const links = async (p: P) => (await readEnterprise(db, await as(p), new URLSearchParams()) as Awaited<ReturnType<typeof import("../src/server/links.ts")["readLinks"]>>).links;
  const figures = async (p: P) => (await readEnterprise(db, await as(p), new URLSearchParams({ view: "figures", from: today.slice(0, 7) + "-01", to: today })) as { orgs: OrgColumn[] }).orgs;
  const store = async (p: P, action: string, data: object = {}) => run(p, (tx, u) => updateInventory(tx, u, { action, ...data }));
  async function stock(p: P, name: string, quantity: number, cost: number, lot = "", unit = "EA") {
    const item = await store(p, "Item", { name, unit: (await run(p, readInventory)).setup.find(s => s.kind === "Unit")!.code, category: (await run(p, readInventory)).setup.find(s => s.kind === "Category")!.code, cost, price: cost * 2, reorder: 0, target: 0, tracked: !!lot });
    void unit;
    if (quantity) {
      const j = await store(p, "Draft", { kind: "Opening", location: "MAIN", reason: "Start", lines: [{ itemId: item.id, quantity, unit: (await run(p, readInventory)).setup.find(s => s.kind === "Unit")!.code, cost, lot, expiry: lot ? plus(200) : "" }] });
      await store(p, "Post", { id: j.id, revision: 0 });
    }
    return item.id;
  }
  const held = async (p: P, itemId: string) => (await run(p, readInventory)).entries.filter(e => e.itemId === itemId).reduce((n, e) => n + e.quantity, 0) / 1000;
  const account = async (p: P, code: string) => balances((await run(p, readFinance)).entries)(code);
  return { pg, db, group, shop, other, person, as, run, ent, links, figures, stock, held, account };
}

test("revoke a linked organisation: its records, totals and shop actions disappear at once", async () => {
  const w = await world(), { pg, db, group, shop, other, person, as, run, ent, links, figures } = w;
  try {
    const boss = await person(group, "Boss", { role: "admin", inventoryRole: "manager", financeRole: "post" }), clerk = await person(group, "Clerk"), nobody = await person(group, "Nobody");
    const owner = await person(shop, "Owner", { role: "admin" }), seller = await person(shop, "Seller", { inventoryRole: "manager" }), nurse = await person(shop, "Nurse"), outsider = await person(other, "Outsider", { role: "admin" });
    const soap = await w.stock(owner, "Soap", 100, 500);

    // Nothing is shared by itself, and only administrators agree links.
    assert.equal((await figures(boss)).length, 1);
    await assert.rejects(ent(seller, "Offer", { grants: ["stock"] }), /not available/);
    await assert.rejects(ent(owner, "Offer", { grants: ["payroll"] }), /Choose what to share/);
    await assert.rejects(ent(owner, "Offer", { grants: [] }), /at least one/);
    const offer = await ent(owner, "Offer", { grants: ["stock", "finance", "approvals", "activity", "shop"] });
    await assert.rejects(ent(owner, "Join", { code: offer.code }), /your own code/);
    await assert.rejects(ent(boss, "Join", { code: "0000-1111" }), /not valid/);
    assert.equal((await figures(boss)).length, 1, "an offer shares nothing until it is accepted");
    await ent(boss, "Join", { code: offer.code!.toUpperCase() });
    await assert.rejects(ent(outsider, "Join", { code: offer.code }), /not valid/, "a code works once");
    const [link] = await links(boss);
    assert.equal(link.state, "Active"); assert.equal(link.name, "SHOP");
    assert.equal((await links(outsider)).length, 0);

    // The holder's administrator looks, and gives others access. Acting always needs an explicit grant.
    await assert.rejects(figures(clerk), /not available/);
    const sale = { id: link.id, location: "MAIN", method: "Cash", lines: [{ itemId: soap, quantity: 4 }] }, key = crypto.randomUUID();
    await assert.rejects(ent(boss, "Sell", { ...sale, key }), /must allow you/);
    await ent(boss, "Access", { id: link.id, userId: clerk.id, level: "view" });
    await assert.rejects(ent(clerk, "Sell", { ...sale, key }), /must allow you/);
    await ent(boss, "Access", { id: link.id, userId: clerk.id, level: "operate" });
    await assert.rejects(ent(clerk, "Access", { id: link.id, userId: nobody.id, level: "operate" }), /Only an administrator/);
    const [sold, repeated] = [await ent(clerk, "Sell", { ...sale, key }), await ent(clerk, "Sell", { ...sale, key })];
    assert.equal(sold.invoice, repeated.invoice, "a repeated request does not sell twice");
    assert.equal(sold.gross, ugx(4000), "the shop's own price");
    assert.equal(await w.held(owner, soap), 96);
    await assert.rejects(ent(clerk, "Sell", { ...sale, key: crypto.randomUUID(), lines: [{ itemId: soap, quantity: 999 }] }), /insufficient/);

    // An expense claim is decided centrally, but never one's own.
    const claim = async (p: typeof nurse) => {
      const { id } = await run(p, (tx, u) => updateExpenses(tx, u, { action: "Save", day: today, account: "5100", amount: "2500", description: "Fuel" }));
      await run(p, tx => tx.insert(schema.attachments).values({ tableId: "expenses", recordId: id, fileName: "r.pdf", contentType: "application/pdf", size: 1, sha256: "x", storageKey: id, uploadedBy: "x" }));
      await run(p, (tx, u) => updateExpenses(tx, u, { action: "Submit", id, revision: 0 }));
      return id;
    };
    const first = await claim(nurse), second = await claim(nurse);
    let orgs = await figures(clerk), column = orgs.find(o => o.name === "SHOP")!;
    assert.equal(column.figures!.approvals!.length, 2);
    assert.equal(column.figures!.stock!.value, ugx(48_000));
    assert.equal(column.figures!.finance!.sales, ugx(4000)); assert.equal(column.figures!.finance!.profit, ugx(2000));
    assert.equal(orgs[0].figures!.stock, null, "the clerk sees no more of their own organisation than before");
    assert.equal(across(await figures(boss), f => f.finance?.sales), ugx(4000));
    assert.ok(column.figures!.activity!.length && column.figures!.activity!.every(a => !/Owner@|users/.test(a.what)));
    await ent(clerk, "Decide", { id: link.id, claimId: first, revision: 1, decision: "Approve" });
    await run(owner, tx => tx.update(schema.users).set({ email: "clerk@example.test" }).where(eq(schema.users.id, nurse.id)));
    await assert.rejects(ent(clerk, "Decide", { id: link.id, claimId: second, revision: 1, decision: "Approve" }), /your own claim/);

    // The member narrows what it shares, and it applies to the next request.
    let given = (await links(owner))[0];
    assert.deepEqual(given.people.map(p => [p.name, p.level]).sort(), [["Boss", "view"], ["Clerk", "operate"]]);
    await assert.rejects(ent(boss, "Grants", { id: link.id, revision: given.revision, grants: ["finance"] }), /Only the organisation that shares/);
    await ent(owner, "Grants", { id: link.id, revision: given.revision, grants: ["stock", "shop"] });
    column = (await figures(clerk)).find(o => o.name === "SHOP")!;
    assert.equal(column.figures!.finance, null); assert.equal(column.figures!.approvals, null); assert.ok(column.figures!.stock);
    await assert.rejects(ent(clerk, "Decide", { id: link.id, claimId: second, revision: 1, decision: "Reject", note: "x" }), /not shared/);
    // A module switched off in the shop is off for its visitors too.
    await run(owner, async (tx, u) => changeModule(tx, u, { id: "deals", enabled: false, revision: u.moduleRevision }));
    assert.ok((await figures(clerk))[1].figures!.stock);

    // Exit demonstration: end the link.
    given = (await links(owner))[0];
    await assert.rejects(ent(outsider, "End", { id: link.id, revision: given.revision, reason: "x" }), /not found/);
    await ent(owner, "End", { id: link.id, revision: given.revision, reason: "Contract ended" });
    orgs = await figures(boss);
    assert.deepEqual(orgs.map(o => o.name), ["GROUP"], "records and totals are gone");
    assert.equal(across(orgs, f => f.stock?.value), 0);
    await assert.rejects(ent(clerk, "Sell", { ...sale, key: crypto.randomUUID() }), /has ended/);
    await assert.rejects(ent(clerk, "Sell", { ...sale, key }), /has ended/, "not even a repeat of an earlier sale");
    await assert.rejects(readEnterprise(db, await as(clerk), new URLSearchParams({ view: "shop", link: link.id })), /has ended/);
    assert.equal(await w.held(owner, soap), 96, "the shop keeps its own books");
    const trail = await run(owner, tx => tx.select().from(schema.changeLogEntries).where(eq(schema.changeLogEntries.tableId, "enterprise")));
    assert.deepEqual(trail.map(t => t.field).sort(), ["Accepted", "Ended", "Offer", "Shared areas"]);

    // Removing the module ends links for good, and suspending an organisation pauses them.
    const again = await ent(owner, "Offer", { grants: ["stock"] });
    await ent(boss, "Join", { code: again.code });
    assert.equal((await figures(boss)).length, 2);
    await db.update(schema.tenants).set({ status: "suspended" }).where(eq(schema.tenants.id, shop.id));
    assert.equal((await figures(boss)).length, 1);
    await db.update(schema.tenants).set({ status: "active" }).where(eq(schema.tenants.id, shop.id));
    assert.equal((await figures(boss)).length, 2);
    for (const enabled of [false, true]) {
      await run(owner, async (tx, u) => changeModule(tx, u, { id: "enterprise", enabled, revision: u.moduleRevision }));
      assert.equal((await figures(boss)).length, 1, "adding the module again does not bring the link back");
    }
  } finally { await pg.close(); }
});

test("links and platform records are out of reach of tenant work", async () => {
  const { pg, db, group, shop } = await world();
  try {
    for (const table of ["org_links", "consignments", "registrations", "payments", "admins", "errors", "state", "commissions"])
      await assert.rejects(inTenant(db, group.id, tx => tx.execute(sql.raw(`select * from platform.${table}`))), (e: Error) => /permission denied/.test(String((e as { cause?: Error }).cause?.message ?? e.message)));
    // A spanning transaction reaches one organisation per step, and none between steps.
    await db.transaction(async raw => {
      const tx = raw as unknown as Db, seen: string[] = [];
      for (const t of [group, shop]) seen.push(...(await asTenant(tx, t.id, s => s.select({ id: schema.noSeries.tenantId }).from(schema.noSeries))).map(r => r.id));
      assert.deepEqual([...new Set(seen)], [group.id, shop.id]);
      const left = await tx.execute(sql`select current_setting('app.tenant_id', true) as t, current_user = session_user as owner`) as unknown as { rows: { t: string; owner: boolean }[] };
      assert.deepEqual(left.rows[0], { t: "", owner: true });
      await assert.rejects(asTenant(tx, group.id, s => s.insert(schema.departments).values({ code: "X", name: "X", tenantId: shop.id })));
      assert.equal(((await tx.execute(sql`select current_user = session_user as owner`)) as unknown as { rows: { owner: boolean }[] }).rows[0].owner, true, "a failed step also hands back the role");
    });
  } finally { await pg.close(); }
});

test("stock moves between linked organisations and both sets of books agree", async () => {
  const w = await world(), { pg, db, group, shop, other, person, as, run, ent, links, account, held } = w;
  try {
    const boss = await person(group, "Boss", { role: "admin", financeRole: "post" }), picker = await person(group, "Picker", { inventoryRole: "operator" });
    const owner = await person(shop, "Owner", { role: "admin" }), store = await person(shop, "Store", { inventoryRole: "operator" }), outsider = await person(other, "Outsider", { role: "admin" });
    const act = async (p: typeof boss, action: string, data: object = {}) => updateConsignments(db, await as(p), { action, ...data });
    const list = async (p: typeof boss) => readConsignments(db, await as(p));
    const vaccine = await w.stock(boss, "Vaccine", 30, 1000, "LOT-A"), theirs = await w.stock(owner, "Vaccine dose", 0, 1000, "LOT-Z"), loose = await w.stock(owner, "Loose vaccine", 0, 1000);
    const { code } = await ent(owner, "Offer", { grants: ["transfers", "finance"] });
    await ent(boss, "Join", { code });
    const [link] = await links(boss), send = { linkId: link.id, location: "MAIN", reason: "Outreach", lines: [{ itemId: vaccine, quantity: "20" }] };
    await assert.rejects(act(picker, "Send", send), /management permission/);
    const { id } = await act(boss, "Send", send), find = async (p = boss) => (await list(p)).consignments.find(c => c.id === id)!;
    assert.equal(await held(boss, vaccine), 10); assert.equal(await account(boss, "1480"), ugx(20_000));
    assert.equal((await list(outsider)).consignments.length, 0);
    assert.deepEqual(await consignmentAlerts(db, await as(store)), { unread: 1 });
    const incoming = await find(store);
    assert.equal(incoming.lines[0].value, 0, "what it cost stays with the sender until it is received"); assert.equal(incoming.location, "");
    await assert.rejects(act(boss, "Receive", { id, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: vaccine, quantity: 1 }] }), /belongs to the other/);
    await assert.rejects(act(outsider, "Receive", { id, revision: 0, location: "MAIN", lines: [] }), /not found/);
    await assert.rejects(act(store, "Receive", { id, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: theirs, quantity: 21 }] }), /still on the way/);
    await assert.rejects(act(store, "Receive", { id, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: vaccine, quantity: 1 }] }), /which of your items/);
    await act(store, "Receive", { id, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: theirs, quantity: 12 }] });
    assert.equal(await held(owner, theirs), 12); assert.equal(await account(owner, "1480"), ugx(-12_000));
    await assert.rejects(act(store, "Receive", { id, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: theirs, quantity: 1 }] }), /changed/);
    await act(store, "Receive", { id, revision: 1, location: "MAIN", lines: [{ index: 0, itemId: loose, quantity: 3 }] });
    await assert.rejects(run(boss, async (tx, u) => changeModule(tx, u, { id: "supplies", enabled: false, revision: u.moduleRevision }).then(async c => changeModule(tx, u, { id: "transfers", enabled: false, revision: c.revision }))), /Settle linked transfer/);
    await act(store, "Reject", { id, revision: 2, note: "Broken seal" });
    assert.equal((await consignmentAlerts(db, await as(boss))).unread, 1);
    await act(picker, "Take back", { id, revision: 3, note: "Back on the shelf" });
    assert.equal(await held(boss, vaccine), 15); assert.equal((await find()).status, "Completed");
    assert.equal(await account(boss, "1480") + await account(owner, "1480"), 0, "nothing is left between the two once everything arrived");
    assert.equal(await account(boss, "1480"), ugx(15_000));
    const journal = (await run(owner, readInventory)).journals.find(j => j.kind === "Linked receipt")!;
    await assert.rejects(run(owner, (tx, u) => updateInventory(tx, u, { action: "Reverse", id: journal.id, revision: journal.revision, comment: "x" })), /Linked transfers/);

    // The link ends with goods on the road: the receiver loses sight of them and the sender can still bring them home or write them off.
    const lost = (await act(boss, "Send", { ...send, lines: [{ itemId: vaccine, quantity: 5 }] })).id;
    await ent(owner, "End", { id: link.id, revision: 1, reason: "Done" });
    await assert.rejects(act(store, "Receive", { id: lost, revision: 0, location: "MAIN", lines: [{ index: 0, itemId: theirs, quantity: 1 }] }), /has ended/);
    const left = (await list(store)).consignments;
    assert.deepEqual(left.map(c => [c.id, c.status, c.lines[0].quantity]), [[id, "Received", 15_000]]);
    assert.ok(left[0].history.every(h => h.organisation === "SHOP"));
    await assert.rejects(act(boss, "Send", send), /has ended/);
    await act(boss, "Write off", { id: lost, revision: 0, note: "Never arrived" });
    assert.equal(await held(boss, vaccine), 10); assert.equal(await account(boss, "5300"), ugx(5000)); assert.equal(await account(boss, "1480"), ugx(15_000));
    await run(boss, async (tx, u) => changeModule(tx, u, { id: "transfers", enabled: false, revision: u.moduleRevision }));
  } finally { await pg.close(); }
});

test("registration, billing, referrals and support work in the platform console", async () => {
  const w = await world(), { pg, db, shop, person, run } = w;
  try {
    await db.insert(schema.platformAdmins).values({ email: "ops@example.test", passwordHash: await hashPassword(PASSWORD) });
    const token = await loginPlatform(db, "ops@example.test", PASSWORD), ops = (action: string, data: object = {}, t = token) => updateOperations(db, t, { action, ...data }), read = (t = token) => readOperations(db, t);
    const request = { name: "West Clinic", slug: "west", contact: "Wendy", email: "wendy@example.test", phone: "0700", referral: "arua-1" };
    await assert.rejects(readOperations(db, "nope"), /Sign in/);
    await assert.rejects(register(db, request), /closed/);
    await ops("Registrations", { open: true });
    await ops("Agent", { name: "Ann", contact: "0711", code: "arua-1", rate: 10, reward: "5000" });
    await register(db, request); await register(db, request); await register(db, { ...request, email: "bot@example.test", website: "http://spam" });
    let state = await read();
    assert.equal(state.registrations.length, 1); assert.equal(state.organisations.length, 3, "a request creates no organisation");
    const reg = state.registrations[0];
    await assert.rejects(ops("Provision", { id: reg.id, revision: 0, password: PASSWORD }), /Verify/);
    await assert.rejects(ops("Verify", { id: reg.id, revision: 0 }), /required/);
    await ops("Verify", { id: reg.id, revision: 0, evidence: "Called the clinic" });
    const plan = await ops("Plan", { name: "Small", price: "100000", userLimit: 2 });
    await ops("Provision", { id: reg.id, revision: 1, password: PASSWORD, planId: plan.id });
    state = await read();
    const west = state.organisations.find(o => o.slug === "west")!;
    assert.equal(west.state, "Trial"); assert.equal(west.usage.limit, 2); assert.equal(west.usage.users, 1); assert.equal(west.usage.steps[0].done, false);

    // One payment moves the renewal on once and credits the agent once.
    const pay = { tenantId: west.id, amount: "300000", months: 3, method: "Bank", reference: "BANK-1", day: today };
    await ops("Payment", pay);
    await assert.rejects(ops("Payment", pay), /already recorded/);
    state = await read();
    assert.equal(state.organisations.find(o => o.slug === "west")!.subscription!.renewsOn, addMonths(addMonths(today, 1), 3));
    assert.deepEqual(state.commissions.map(c => [c.kind, c.amount]).sort(), [["Commission", ugx(30_000)], ["Reward", ugx(5000)]]);
    assert.deepEqual(state.funnel.map(f => [f.agent, f.registered, f.verified, f.provisioned, f.paying]), [["Everyone", 1, 1, 1, 1], ["Ann", 1, 1, 1, 1]]);
    const c = state.commissions[0];
    await assert.rejects(ops("Commission", { id: c.id, decision: "Pay", reference: "x" }), /already decided/);
    await ops("Commission", { id: c.id, decision: "Approve" }); await ops("Commission", { id: c.id, decision: "Pay", reference: "MM-9" });

    // Provider messages: signed, applied once, and kept for a person when they do not match.
    const secret = "s3cret-for-tests", hook = (body: object) => { const text = JSON.stringify(body); return billingCallback(db, text, createHmac("sha256", secret).update(text).digest("hex"), secret); };
    const event = { id: "evt-1", type: "payment", organisation: "west", amount: 100000, months: 1, reference: "PROV-1" };
    await assert.rejects(billingCallback(db, JSON.stringify(event), "00", secret), /Signature/);
    assert.equal((await hook(event)).status, "Applied"); assert.equal((await hook(event)).status, "Repeated");
    assert.equal((await hook({ ...event, id: "evt-2" })).status, "Held", "the same payment under a new id");
    assert.equal((await hook({ ...event, id: "evt-3", organisation: "nobody", reference: "PROV-3" })).status, "Held");
    await ops("Event", { id: "evt-3", decision: "Apply", tenantId: west.id }); await ops("Event", { id: "evt-2", decision: "Dismiss", reason: "Duplicate" });
    state = await read();
    assert.equal(state.payments.length, 3); assert.ok(state.events.every(e => e.status !== "Held"));
    assert.equal(state.commissions.filter(x => x.kind === "Reward").length, 1);

    // A monitor reads and cannot change anything.
    const { id: monitor } = await ops("Team", { email: "watch@example.test", password: PASSWORD, role: "monitor" });
    const watching = await loginPlatform(db, "watch@example.test", PASSWORD);
    assert.equal((await read(watching)).owner, false);
    await assert.rejects(ops("Plan", { name: "X", price: "1" }, watching), /only view/);
    await assert.rejects(manageOrganisation(db, watching, { action: "suspend", tenantId: west.id, previous: "active" }), /only view/);
    await ops("Team", { id: monitor, role: "monitor", disabled: true });
    await assert.rejects(read(watching), /Sign in/); await assert.rejects(loginPlatform(db, "watch@example.test", PASSWORD), /failed/);

    // Support prepares rows. Nothing exists until the organisation's administrator accepts.
    const owner = await person(shop, "Owner", { role: "admin" }), clerk = await person(shop, "Clerk", { inventoryRole: "manager" });
    await assert.rejects(ops("Import", { tenantId: shop.id, kind: "Items", note: "x", rows: [{ name: "Soap", salary: "9" }] }), /template/);
    const good = await ops("Import", { tenantId: shop.id, kind: "Items", note: "From their sheet", rows: [{ name: "Soap", unit: "", category: "", cost: "10", price: "20", reorder: "" }] });
    const bad = await ops("Import", { tenantId: shop.id, kind: "Items", note: "Bad", rows: [{ name: "Gauze", cost: "10" }, { name: "Tape", unit: "NOPE", cost: "10" }] });
    const names = async () => (await run(owner, readInventory)).items.map(i => i.name);
    assert.deepEqual(await names(), []);
    await assert.rejects(run(clerk, readImports), /Only an administrator/);
    await run(owner, (tx, u) => decideImport(tx, u, { id: good.id, decision: "Accept" }));
    await assert.rejects(run(owner, (tx, u) => decideImport(tx, u, { id: bad.id, decision: "Accept" })), /Unknown unit/);
    assert.deepEqual(await names(), ["Soap"], "one bad row undoes the whole import");
    await assert.rejects(run(owner, (tx, u) => decideImport(tx, u, { id: good.id, decision: "Accept" })), /already decided/);
    const people = await ops("Import", { tenantId: shop.id, kind: "Customers", note: "Clients", rows: [{ name: "Clinic", terms: "30" }] });
    await run(owner, (tx, u) => decideImport(tx, u, { id: people.id, decision: "Accept" }));

    // Faults are counted without their message.
    for (let i = 0; i < 2; i++) await recordFault(db, new Error("Failed for wendy@example.test"), "request");
    state = await read();
    assert.equal(state.health.errors.length, 1); assert.equal(state.health.errors[0].times, 2); assert.ok(!JSON.stringify(state.health.errors).includes("wendy"));
    assert.ok(state.health.migrations >= 26); assert.ok(state.audit.some(a => a.action === "Support import"));
    void updateSales;
  } finally { await pg.close(); }
});

test("sums across organisations leave out what is not shared", () => {
  const column = (id: string, value: number | null): OrgColumn => ({ id, name: id, own: false, level: "view", grants: [], note: "", figures: { stock: value === null ? null : { value, low: 0, expiring: 0, lots: [], items: [{ no: id, name: "Soap", unit: "EA", stock: value, available: value, value, low: false }] },
    finance: value === null ? null : { sales: value, profit: 0, funds: 0, receivable: 0, payable: 0, overdue: 0, bills: [], entries: [], accounts: [{ code: "1480", name: "Linked organisations", kind: "Asset", period: 0, balance: id === "a" ? value : -value }] }, approvals: null, activity: null } });
  const orgs = [column("a", 5), column("b", 5), column("c", null)];
  assert.equal(across(orgs, f => f.stock?.value), 10); assert.equal(across([column("c", null)], f => f.stock?.value), null);
  assert.equal(consolidated(orgs, "balance", ["Asset"]).rows[0].total, 0);
  const shared = sharedStock(orgs);
  assert.deepEqual(shared.rows[0].quantities, [5, 5]);
  const line = { itemId: "", no: "", name: "", unit: "", lot: "", expiry: "", quantity: 3000, value: 1000, received: 0, receivedValue: 0, returned: 0, lost: 0 };
  let out = 0; for (let i = 0; i < 3; i++) { const v = openValue(line, line.receivedValue, 1000); line.received += 1000; line.receivedValue += v; out += v; }
  assert.equal(out, 1000); assert.equal(lineOpen(line), 0);
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(subscriptionState({ status: "Active", renewsOn: "2026-01-01" }, "2026-01-02"), "Past due");
});
