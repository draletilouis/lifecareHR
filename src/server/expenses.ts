import { and, count, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { attachments, changeLogEntries, expenseClaims, financeAccounts, financeEntries, financePeriods } from "../db/schema.ts";
import { chart, controlled, funds } from "../shared/finance.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { guard, settings } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";

type Input = Record<string, unknown>;
type Claim = typeof expenseClaims.$inferSelect;
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
// Administrators and Finance posters approve claims and pay them. Nobody decides their own.
export const reviewsClaims = (user: SessionUser) => user.role === "admin" || user.financeRole === "post";

function text(v: unknown, max: number, required = true) {
  const s = typeof v === "string" ? v.trim() : "";
  if ((required && !s) || s.length > max) throw new UserError("Check required fields and text lengths.");
  return s;
}
function money(v: unknown) {
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(String(v ?? "")) || !Number(v)) throw new UserError("Enter a positive UGX amount with up to three decimal places.");
  return Math.round(Number(v) * 1000);
}
function day(v: unknown) {
  const d = text(v, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(d) || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d || d > kampalaToday() || d < "2000-01-01")
    throw new UserError("Choose the date the money was spent, up to today.");
  return d;
}
async function expenseAccounts(db: Db) {
  return [...chart, ...await db.select().from(financeAccounts)].filter(a => a.kind === "Expense" && !controlled.includes(a.code) && a.code !== "5300")
    .sort((a, b) => a.code.localeCompare(b.code));
}

export async function readExpenses(db: Db, user: SessionUser) {
  await guard(db, user, "expenses");
  const scope = reviewsClaims(user) ? undefined : eq(expenseClaims.claimant, user.id);
  const claims = await db.select().from(expenseClaims).where(scope).orderBy(desc(expenseClaims.updatedAt));
  const evidence = await db.select({ id: attachments.recordId, files: count() }).from(attachments)
    .where(eq(attachments.tableId, "expenses")).groupBy(attachments.recordId);
  return {
    reviewer: reviewsClaims(user), accounts: await expenseAccounts(db), funds: chart.filter(a => funds.includes(a.code)),
    claims: claims.map(c => ({ ...c, files: evidence.find(e => e.id === c.id)?.files ?? 0 })),
  };
}

export async function claimAttachment(db: Db, user: SessionUser, id: string, write: boolean) {
  await guard(db, user, "expenses");
  if (!validId(id)) throw new UserError("Invalid claim.");
  const [claim] = await db.select().from(expenseClaims).where(and(eq(expenseClaims.id, id),
    reviewsClaims(user) ? undefined : eq(expenseClaims.claimant, user.id)));
  if (!claim) throw new UserError("Claim unavailable.", 404);
  // Evidence is fixed once a claim is submitted, so the approver decides on what they saw.
  if (write && (claim.claimant !== user.id || claim.status !== "Draft")) throw new UserError("Evidence can only change on your own draft claim.", 403);
  return { key: claim.no };
}

export async function updateExpenses(db: Db, user: SessionUser, input: Input) {
  await guard(db, user, "expenses");
  const action = text(input.action, 20);
  let claim: Claim | undefined;
  if (input.id !== undefined) {
    if (!validId(input.id)) throw new UserError("Invalid claim.");
    [claim] = await db.select().from(expenseClaims).where(and(eq(expenseClaims.id, input.id),
      reviewsClaims(user) ? undefined : eq(expenseClaims.claimant, user.id))).for("update");
    if (!claim) throw new UserError("Claim not found.", 404);
    if (claim.revision !== input.revision) throw new UserError("This claim changed. Refresh and try again.", 409);
  }
  const log = (c: Claim, from: string, to: string) => db.insert(changeLogEntries).values({
    tableId: "expenses", recordId: c.id, recordKey: c.no, field: action, oldValue: from, newValue: to, type: "Action", userName: user.fullName,
  });
  const save = async (values: Partial<Claim>, note = "") => {
    const [next] = await db.update(expenseClaims).set({ ...values, revision: claim!.revision + 1, updatedAt: new Date() })
      .where(eq(expenseClaims.id, claim!.id)).returning();
    await log(next, claim!.status, next.status + (note ? " · " + note : ""));
    return { id: next.id };
  };

  if (action === "Save") {
    if (claim && (claim.claimant !== user.id || claim.status !== "Draft")) throw new UserError("Only your own draft claim can be edited.", 409);
    const account = text(input.account, 8);
    if (!(await expenseAccounts(db)).some(a => a.code === account)) throw new UserError("Choose an expense category.");
    const values = { day: day(input.day), account, amount: money(input.amount), description: text(input.description, 250) };
    if (claim) return save(values);
    const [created] = await db.insert(expenseClaims).values({ ...values, no: await getNextNo(db, "EXPENSE"), claimant: user.id, claimantName: user.fullName }).returning();
    await log(created, "", "Draft · " + values.amount / 1000);
    return { id: created.id };
  }
  if (!claim) throw new UserError("Claim not found.", 404);
  const note = text(input.note, 250, ["Reject"].includes(action));
  if (action === "Submit" || action === "Cancel") {
    if (claim.claimant !== user.id) throw new UserError("Only the claimant can do this.", 403);
    if (action === "Submit") {
      if (claim.status !== "Draft") throw new UserError("Only a draft can be submitted.", 409);
      const [files] = await db.select({ n: count() }).from(attachments).where(and(eq(attachments.tableId, "expenses"), eq(attachments.recordId, claim.id)));
      if (!files.n) throw new UserError("Attach a receipt or other evidence before submitting.");
      return save({ status: "Submitted" }, note);
    }
    if (!["Draft", "Submitted"].includes(claim.status)) throw new UserError("An approved claim can no longer be cancelled.", 409);
    return save({ status: "Cancelled" }, note);
  }
  if (!reviewsClaims(user)) throw new UserError("Only an administrator or Finance poster can decide or pay claims.", 403);
  if (claim.claimant === user.id) throw new UserError("Someone else must decide and pay your own claim.", 403);
  if (action === "Approve" || action === "Reject") {
    if (claim.status !== "Submitted") throw new UserError("Only a submitted claim can be decided.", 409);
    return save({ status: action === "Approve" ? "Approved" : "Rejected", approver: user.id, approvedBy: user.fullName, decisionNote: note }, note);
  }
  if (action === "Pay") {
    if (claim.status !== "Approved") throw new UserError("Only an approved claim can be paid.", 409);
    const fund = text(input.fund, 8);
    if (!funds.includes(fund)) throw new UserError("Choose the cash or bank account it is paid from.");
    // Same lock as manual postings and period closes in Finance.
    await settings(db, true);
    const today = kampalaToday();
    const [closed] = await db.select().from(financePeriods).orderBy(desc(financePeriods.through)).limit(1);
    if (closed && today <= closed.through) throw new UserError("Books are closed through " + closed.through + ".", 409);
    // Reimbursed on the day it is paid, against the category the claimant chose.
    const no = await getNextNo(db, "GL");
    await db.insert(financeEntries).values({ no, day: today, source: "Expense claim", description: claim.claimantName + " · " + claim.description,
      reference: claim.no, actor: user.fullName, lines: [{ code: claim.account, amount: claim.amount }, { code: fund, amount: -claim.amount }] });
    return save({ status: "Paid", paidFrom: fund, paidBy: user.fullName, entryNo: no }, no);
  }
  throw new UserError("Action unavailable for this claim.", 409);
}

