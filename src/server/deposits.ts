import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { budgets, changeLogEntries, customers, deposits, financeAccounts, financePeriods, purchaseInvoices, purchaseVendors, sales, stockJournals } from "../db/schema.ts";
import { available, sides, type Deposit } from "../shared/deposits.ts";
import { chart } from "../shared/finance.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canFinance, canPurchase, canSell, stockAccess } from "../shared/modules.ts";
import { methods, outstanding } from "../shared/purchases.ts";
import { balance } from "../shared/sales.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { guard, settings } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";

type Input = Record<string, unknown>;
type Side = typeof sides[number];
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
function text(v: unknown, max: number, required = true) {
  const s = typeof v === "string" ? v.trim() : "";
  if ((required && !s) || s.length > max) throw new UserError("Check required fields and text lengths.");
  return s;
}
function money(v: unknown) {
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(String(v ?? "")) || !Number(v)) throw new UserError("Enter a positive UGX amount with up to three decimal places.");
  return Math.round(Number(v) * 1000);
}
function dayOf(v: unknown) {
  const d = text(v, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(d) || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d || d > kampalaToday() || d < "2000-01-01")
    throw new UserError("Choose a date up to today.");
  return d;
}
// Back-dated money must not land in a closed period.
export async function assertOpen(db: Db, day: string) {
  const [closed] = await db.select().from(financePeriods).orderBy(desc(financePeriods.through)).limit(1);
  if (closed && day <= closed.through) throw new UserError("Books are closed through " + closed.through + ".", 409);
}
const poster = (u: SessionUser) => u.role === "admin" || (u.modules.includes("finance") && u.financeRole === "post");
// Which sides a user may work on: the module behind the party, and Finance or the side's own management.
export function depositSides(u: SessionUser): Side[] {
  if (!u.modules.includes("deposits")) return [];
  return sides.filter(s => s === "Customer" ? u.modules.includes("sales") && (canFinance(u) || canSell(u)) : u.modules.includes("purchases") && (canFinance(u) || canPurchase(u)));
}
const manages = (u: SessionUser, side: Side) => depositSides(u).includes(side) && (poster(u) || stockAccess(u) === "manager");

export async function voidedDocuments(db: Db) {
  const credited = new Set((await db.select({ id: sales.id }).from(sales).where(eq(sales.status, "Credited"))).map(s => s.id));
  const reversed = new Set((await db.select({ id: purchaseInvoices.id, status: stockJournals.status }).from(purchaseInvoices)
    .innerJoin(stockJournals, eq(stockJournals.id, purchaseInvoices.journalId))).filter(p => p.status !== "Posted").map(p => p.id));
  return (id: string) => credited.has(id) || reversed.has(id);
}

export async function readDeposits(db: Db, user: SessionUser) {
  await guard(db, user, "deposits");
  const allowed = depositSides(user);
  if (!allowed.length) throw new UserError("Deposits need Sales or Purchases access.", 403);
  const voided = await voidedDocuments(db);
  const list = (await db.select().from(deposits).orderBy(desc(deposits.createdAt))).filter(d => allowed.includes(d.side as Side));
  const parties = [
    ...allowed.includes("Customer") ? (await db.select().from(customers).orderBy(asc(customers.name))).map(c => ({ side: "Customer", id: c.id, name: c.name, blocked: c.blocked })) : [],
    ...allowed.includes("Supplier") ? (await db.select().from(purchaseVendors).orderBy(asc(purchaseVendors.name))).map(v => ({ side: "Supplier", id: v.id, name: v.name, blocked: v.blocked })) : [],
  ];
  // Open invoices a deposit can settle.
  const open = [
    ...allowed.includes("Customer") ? (await db.select().from(sales).where(eq(sales.status, "Posted"))).filter(s => s.customerId && balance(s) > 0)
      .map(s => ({ side: "Customer", id: s.id, no: s.invoice!, partyId: s.customerId!, due: s.due, open: balance(s) })) : [],
    ...allowed.includes("Supplier") ? (await db.select({ i: purchaseInvoices, status: stockJournals.status }).from(purchaseInvoices)
      .innerJoin(stockJournals, eq(stockJournals.id, purchaseInvoices.journalId))).filter(r => r.status === "Posted" && outstanding(r.i) > 0)
      .map(({ i }) => ({ side: "Supplier", id: i.id, no: i.reference, partyId: i.vendorId, due: i.due, open: outstanding(i) })) : [],
  ];
  return {
    sides: allowed, poster: poster(user), managed: allowed.filter(s => manages(user, s)), parties, open,
    deposits: list.map(d => ({ ...d, available: available(d, voided), voided: d.applications.filter(a => voided(a.documentId)).map(a => a.documentId) })),
  };
}

export async function updateDeposits(db: Db, user: SessionUser, input: Input) {
  await guard(db, user, "deposits");
  // Postings to Finance are serialised with period closes and manual journals.
  await settings(db, true);
  const action = text(input.action, 20), actor = user.fullName, today = kampalaToday();
  const log = async (d: Pick<Deposit, "id" | "no">, from: string, to: string) => {
    await db.insert(changeLogEntries).values({ tableId: "deposits", recordId: d.id, recordKey: d.no, field: action, oldValue: from, newValue: to, type: "Action", userName: actor });
    return { id: d.id };
  };
  if (action === "Receive" || action === "Opening") {
    const side = text(input.side, 10) as Side;
    if (!sides.includes(side) || !manages(user, side)) throw new UserError("You cannot record " + (side || "these").toLowerCase() + " deposits.", 403);
    if (action === "Opening" && !poster(user)) throw new UserError("Only Finance posters and administrators enter opening balances.", 403);
    if (!validId(input.partyId)) throw new UserError("Choose the " + side.toLowerCase() + ".");
    const [party] = side === "Customer" ? await db.select({ name: customers.name, blocked: customers.blocked }).from(customers).where(eq(customers.id, input.partyId))
      : await db.select({ name: purchaseVendors.name, blocked: purchaseVendors.blocked }).from(purchaseVendors).where(eq(purchaseVendors.id, input.partyId));
    if (!party || party.blocked) throw new UserError("Choose an active " + side.toLowerCase() + ".");
    const day = dayOf(input.day);
    await assertOpen(db, day);
    let method = "", reference = text(input.reference, 100, false);
    if (action === "Receive") {
      method = text(input.method, 20);
      if (!methods.includes(method)) throw new UserError("Choose how the money moved.");
      if (method !== "Cash" && !reference) throw new UserError("Enter the payment reference.");
    }
    const [d] = await db.insert(deposits).values({ no: await getNextNo(db, "DEPOSIT"), side, partyId: input.partyId, party: party.name, kind: action === "Opening" ? "Opening" : "Receipt",
      day, amount: money(input.amount), method, reference, note: text(input.note, 250, false), actor }).returning();
    return log(d, "", d.kind + " · " + d.party + " · " + d.amount / 1000);
  }
  if (!validId(input.id)) throw new UserError("Choose a deposit.");
  const [d] = await db.select().from(deposits).where(eq(deposits.id, input.id)).for("update");
  if (!d || !depositSides(user).includes(d.side as Side)) throw new UserError("Deposit not found.", 404);
  if (d.revision !== input.revision) throw new UserError("This deposit changed. Refresh and try again.", 409);
  const side = d.side as Side, left = available(d, await voidedDocuments(db));
  const save = (values: Partial<Deposit>) => db.update(deposits).set({ ...values, revision: d.revision + 1, updatedAt: new Date() }).where(eq(deposits.id, d.id));

  if (action === "Apply") {
    if (!manages(user, side)) throw new UserError("You cannot apply this deposit.", 403);
    if (!validId(input.documentId)) throw new UserError("Choose an open invoice.");
    const amount = money(input.amount);
    if (amount > left) throw new UserError("Only UGX " + left / 1000 + " of this deposit is left.", 409);
    let no: string;
    const payment = { amount, method: "Deposit", reference: d.no, date: today, by: actor };
    if (side === "Customer") {
      const [s] = await db.select().from(sales).where(eq(sales.id, input.documentId)).for("update");
      if (!s || s.status !== "Posted" || s.customerId !== d.partyId) throw new UserError("Choose an open invoice of " + d.party + ".");
      if (amount > balance(s)) throw new UserError("Apply no more than the invoice's outstanding UGX " + balance(s) / 1000 + ".", 409);
      await db.update(sales).set({ payments: [...s.payments, payment], revision: s.revision + 1, updatedAt: new Date() }).where(eq(sales.id, s.id));
      no = s.invoice!;
    } else {
      const [p] = await db.select().from(purchaseInvoices).where(eq(purchaseInvoices.id, input.documentId)).for("update");
      const [j] = p ? await db.select().from(stockJournals).where(eq(stockJournals.id, p.journalId)) : [];
      if (!p || j?.status !== "Posted" || p.vendorId !== d.partyId) throw new UserError("Choose an open invoice of " + d.party + ".");
      if (amount > outstanding(p)) throw new UserError("Apply no more than the invoice's outstanding UGX " + outstanding(p) / 1000 + ".", 409);
      await db.update(purchaseInvoices).set({ payments: [...p.payments, payment], revision: p.revision + 1, updatedAt: new Date() }).where(eq(purchaseInvoices.id, p.id));
      no = p.reference;
    }
    await save({ applications: [...d.applications, { documentId: input.documentId, no, amount, day: today, by: actor }] });
    return log(d, String(left / 1000), "Applied " + amount / 1000 + " to " + no);
  }
  if (action === "Refund") {
    if (!manages(user, side)) throw new UserError("You cannot request this refund.", 403);
    const amount = money(input.amount), method = text(input.method, 20);
    if (amount > left) throw new UserError("Only UGX " + left / 1000 + " of this deposit is left.", 409);
    if (!methods.includes(method)) throw new UserError("Choose how the money is returned.");
    if (d.refunds.some(r => r.status === "Requested")) throw new UserError("A refund of this deposit is already awaiting approval.", 409);
    await save({ refunds: [...d.refunds, { amount, method, reference: text(input.reference, 100, method !== "Cash"), requester: user.id, requestedBy: actor,
      status: "Requested", approvedBy: "", day: "", note: text(input.note, 250, false) }] });
    return log(d, String(left / 1000), "Refund requested · " + amount / 1000);
  }
  if (action === "ApproveRefund" || action === "RejectRefund") {
    if (!poster(user)) throw new UserError("Only Finance posters and administrators approve refunds.", 403);
    const i = d.refunds.findIndex(r => r.status === "Requested");
    if (i < 0) throw new UserError("No refund is awaiting approval.", 409);
    if (d.refunds[i].requester === user.id) throw new UserError("Someone other than the requester must approve this refund.", 403);
    const note = text(input.note, 250, action === "RejectRefund");
    if (action === "ApproveRefund") await assertOpen(db, today);
    const refunds = d.refunds.map((r, n) => n === i ? { ...r, status: action === "ApproveRefund" ? "Paid" as const : "Rejected" as const, approvedBy: actor, day: today, note: note || r.note } : r);
    await save({ refunds });
    return log(d, "Requested", refunds[i].status + " · " + refunds[i].amount / 1000);
  }
  if (action === "Reverse") {
    if (!poster(user)) throw new UserError("Only Finance posters and administrators reverse deposits.", 403);
    if (d.reversed) throw new UserError("Already reversed.", 409);
    if (left !== d.amount) throw new UserError("Unapply it and cancel its refunds first: this deposit has been used.", 409);
    const day = dayOf(input.day ?? today);
    if (day < d.day) throw new UserError("Reverse on or after the deposit date.");
    await assertOpen(db, day);
    await save({ reversed: day, reversedBy: actor });
    return log(d, d.kind, "Reversed · " + text(input.reason, 250));
  }
  throw new UserError("Unknown deposit action.");
}

// ---------- Cash flow: budgets ----------
export async function saveBudget(db: Db, user: SessionUser, input: Input) {
  await guard(db, user, "cashflow");
  if (!poster(user)) throw new UserError("Only Finance posters and administrators set budgets.", 403);
  const month = text(input.month, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new UserError("Choose a month.");
  if (!Array.isArray(input.lines) || input.lines.length > 200) throw new UserError("Enter up to 200 budget lines.");
  const accounts = [...chart, ...await db.select().from(financeAccounts)].filter(a => ["Income", "Expense"].includes(a.kind));
  const lines = input.lines.map((l: Input) => {
    const code = text(l?.code, 8), raw = String(l?.amount ?? "");
    if (!accounts.some(a => a.code === code)) throw new UserError("Budget income and expense accounts only.");
    if (raw !== "" && !/^\d{1,11}(\.\d{1,3})?$/.test(raw)) throw new UserError("Enter budgets as positive UGX amounts.");
    return { code, amount: Math.round(Number(raw || 0) * 1000) };
  });
  if (new Set(lines.map(l => l.code)).size !== lines.length) throw new UserError("Enter each account once.");
  // Replace the month's figures in one go; zero clears an account.
  const existing = await db.select().from(budgets).where(eq(budgets.month, month));
  for (const l of lines) {
    const row = existing.find(b => b.code === l.code);
    if (row && !l.amount) await db.delete(budgets).where(eq(budgets.id, row.id));
    else if (row) await db.update(budgets).set({ amount: l.amount, actor: user.fullName, updatedAt: new Date() }).where(eq(budgets.id, row.id));
    else if (l.amount) await db.insert(budgets).values({ code: l.code, month, amount: l.amount, actor: user.fullName });
  }
  await db.insert(changeLogEntries).values({ tableId: "cashflow", recordId: user.tenantId, recordKey: "Budget " + month, field: "Budget", oldValue: "",
    newValue: lines.filter(l => l.amount).map(l => l.code + " " + l.amount / 1000).join(", "), type: "Action", userName: user.fullName });
  return { month };
}
export async function readBudgets(db: Db, user: SessionUser) {
  await guard(db, user, "cashflow");
  return db.select({ code: budgets.code, month: budgets.month, amount: budgets.amount }).from(budgets).orderBy(asc(budgets.month));
}
