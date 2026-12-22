import { and, arrayContains, asc, count, desc, eq, inArray, lte } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { activities, changeLogEntries, contracts, employees, reportRuns, reportSchedules, sales, salesReturns, stockEntries, users } from "../db/schema.ts";
import { stages, weighted } from "../shared/deals.ts";
import { aged, balances } from "../shared/finance.ts";
import { balances as stockBalances, summarise } from "../shared/inventory.ts";
import type { RoleId, SessionUser } from "../shared/meta.ts";
import { frequencies, mayRead, nextRun, reportCatalogue, reportOf, reportPeriod, type Cell, type ReportTable } from "../shared/reports.ts";
import { returnCredit, saleAmounts } from "../shared/sales.ts";
import { kampalaToday } from "../shared/validate.ts";
import { commConfig, mailer, queueEmail } from "./communications.ts";
import { readDeals } from "./deals.ts";
import { UserError } from "./errors.ts";
import { readFinance } from "./finance.ts";
import { calendarDay, futureDay, oneOf, sameRevision, text, validId, type Input } from "./input.ts";
import { readInventory } from "./inventory.ts";
import { leaveBalances, pendingApprovals } from "./hrReports.ts";
import { guard, settings } from "./modules.ts";
import { SYSTEM_ACTOR } from "./work.ts";

const ugx = (thousandths: number) => thousandths / 1000;
const percent = (part: number, whole: number) => whole ? Math.round(part * 1000 / whole) / 10 : 0;

interface Move { customer: string; no: string; name: string; quantity: number; net: number; cost: number }
/** Net sales and cost per line: invoices add, credit notes and returns take away on the day they were posted. Agrees with accounts 4000 and 5000. */
async function salesMoves(db: Db, from: string, to: string): Promise<Move[]> {
  const inside = (d: string) => !!d && d >= from && d <= to;
  const documents = await db.select().from(sales).where(inArray(sales.status, ["Posted", "Credited"]));
  const returns = await db.select().from(salesReturns).where(eq(salesReturns.status, "Posted")).orderBy(asc(salesReturns.updatedAt));
  const costs = new Map<string, number>();
  for (const e of await db.select().from(stockEntries)) if (e.kind !== "Reversal") {
    const key = e.journalId + e.itemId;
    costs.set(key, (costs.get(key) ?? 0) - e.value);
  }
  const moves: Move[] = [];
  for (const s of documents) {
    const amounts = (s.tax ?? saleAmounts(s.lines, null, true)).lines;
    const lines = s.lines.map((l, i) => ({ customer: s.customer, no: l.no, name: l.name, quantity: l.quantity * l.factor,
      net: amounts[i].gross - amounts[i].vat, cost: s.journalId && !l.service ? costs.get(s.journalId + l.itemId) ?? 0 : 0 }));
    if (inside(s.posted)) moves.push(...lines);
    if (s.status === "Credited" && inside(s.credited)) moves.push(...lines.map(l => ({ ...l, quantity: -l.quantity, net: -l.net, cost: -l.cost })));
    const mine = returns.filter(r => r.saleId === s.id);
    mine.forEach((r, n) => {
      if (!inside(r.posted)) return;
      for (const l of r.lines) {
        const line = s.lines[l.index], { credit, vat } = returnCredit(s, [l], mine.slice(0, n));
        // Stock that came back has a negative cost in its own journal.
        moves.push({ customer: s.customer, no: line.no, name: line.name, quantity: -l.quantity * line.factor, net: vat - credit,
          cost: l.restock && r.journalId ? costs.get(r.journalId + line.itemId) ?? 0 : 0 });
      }
    });
  }
  return moves;
}
function profit(moves: Move[], by: "item" | "customer"): Pick<ReportTable, "head" | "rows" | "total"> {
  const groups = new Map<string, Move>();
  for (const m of moves) {
    const key = by === "item" ? m.no : m.customer, g = groups.get(key) ?? { ...m, quantity: 0, net: 0, cost: 0 };
    groups.set(key, { ...g, quantity: g.quantity + m.quantity, net: g.net + m.net, cost: g.cost + m.cost });
  }
  const money = (g: Pick<Move, "net" | "cost">): Cell[] => [ugx(g.net), ugx(g.cost), ugx(g.net - g.cost), percent(g.net - g.cost, g.net)];
  const list = [...groups.values()].sort((a, b) => (b.net - b.cost) - (a.net - a.cost));
  const sum = { net: list.reduce((n, g) => n + g.net, 0), cost: list.reduce((n, g) => n + g.cost, 0) };
  return by === "item" ? { head: ["No.", "Item", "Quantity", "Net sales", "Cost", "Profit", "Margin %"], rows: list.map(g => [g.no, g.name, Math.round(g.quantity * 1000) / 1000, ...money(g)]), total: ["", "Total", "", ...money(sum)] }
    : { head: ["Customer", "Net sales", "Cost", "Profit", "Margin %"], rows: list.map(g => [g.customer, ...money(g)]), total: ["Total", ...money(sum)] };
}

export async function buildReport(db: Db, user: SessionUser, id: string, from: string, to: string): Promise<ReportTable> {
  await guard(db, user, "reports");
  const def = reportOf(id);
  if (!def || !mayRead(user, id)) throw new UserError("This report is not available to you.", 403);
  const today = kampalaToday(), title = def.name, period = def.dated ? from + " to " + to : "As at " + today;
  if (id === "profit-item" || id === "profit-customer") return { title, period, ...profit(await salesMoves(db, from, to), id === "profit-item" ? "item" : "customer") };
  if (id === "profit-loss") {
    const { entries, accounts } = await readFinance(db, user), net = balances(entries, from, to);
    const rows = ["Income", "Expense"].flatMap(kind => accounts.filter(a => a.kind === kind && net(a.code)).map((a): Cell[] => [a.code, a.name, kind, ugx(kind === "Income" ? -net(a.code) : net(a.code))]));
    const result = accounts.filter(a => ["Income", "Expense"].includes(a.kind)).reduce((n, a) => n - net(a.code), 0);
    return { title, period, head: ["Account", "Name", "Kind", "Amount"], rows, total: ["", "Net profit", "", ugx(result)] };
  }
  if (id === "ageing") {
    const open = aged((await readFinance(db, user)).bills, today);
    return { title, period, head: ["Side", "Party", "Document", "Due", "Age in days", "Open"], rows: open.map(b => [b.side, b.party, b.no, b.due, b.bucket, ugx(b.open)]) };
  }
  if (id === "stock") {
    const { items, entries } = await readInventory(db, user);
    const rows = summarise(items, stockBalances(entries as Parameters<typeof stockBalances>[0]), today).filter(i => i.stock || i.low);
    return { title, period, head: ["No.", "Item", "In stock", "Usable", "Unit", "Value", "Reorder"], rows: rows.map(i => [i.no, i.name, i.stock, i.available, i.unit, i.value, i.suggested]),
      total: ["", "Total", "", "", "", Math.round(rows.reduce((n, i) => n + i.value, 0) * 1000) / 1000, ""] };
  }
  if (id === "pipeline") {
    const open = (await readDeals(db, user)).deals.filter(d => d.status === "Open");
    const sum = (list: typeof open): Cell[] => [list.length, ugx(list.reduce((n, d) => n + d.value, 0)), ugx(list.reduce((n, d) => n + weighted(d), 0))];
    return { title, period, head: ["Stage", "Deals", "Value", "Expected"], rows: stages.map(s => [s, ...sum(open.filter(d => d.stage === s))]), total: ["Total", ...sum(open)] };
  }
  if (id === "contracts") {
    const until = new Date(Date.parse(today) + 90 * 86_400_000).toISOString().slice(0, 10);
    const list = await db.select().from(contracts).where(and(eq(contracts.status, "active"), lte(contracts.endDate, until))).orderBy(asc(contracts.endDate));
    return { title, period, head: ["Contract", "Party", "Title", "Ends", "State"], rows: list.map(c => [c.no, c.partyName, c.title, c.endDate ?? "", (c.endDate ?? "") < today ? "Expired" : "Ending"]) };
  }
  if (id === "leave-balances") return { title, period, ...await leaveBalances(db) };
  if (id === "pending-approvals") return { title, period, ...await pendingApprovals(db, user) };
  const people = await db.select({ department: employees.departmentCode, status: employees.status }).from(employees);
  const groups = [...new Set(people.map(p => p.department ?? ""))].sort(), statuses = [...new Set(people.map(p => p.status))].sort();
  const row = (list: typeof people): Cell[] => [...statuses.map(s => list.filter(p => p.status === s).length), list.length];
  return { title, period, head: ["Department", ...statuses.map(s => s[0].toUpperCase() + s.slice(1)), "All"], rows: groups.map(g => [g || "None", ...row(people.filter(p => (p.department ?? "") === g))]), total: ["Total", ...row(people)] };
}

/** A user as a scheduled run sees them: today's access, not the access they had when the schedule was made. */
async function actingUser(db: Db, id: string, base: { tenantId: string; tenantName: string }): Promise<SessionUser | null> {
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u || u.blocked) return null;
  const config = await settings(db);
  return { ...base, id: u.id, email: u.email, fullName: u.fullName, role: u.role as RoleId, payrollRole: u.payrollRole, financeRole: u.financeRole, inventoryRole: u.inventoryRole,
    employeeNo: u.employeeNo || null, departmentCode: null, modules: config.enabled, moduleRevision: config.revision };
}
const inbox = (user: SessionUser) => and(eq(activities.source, "reports"), eq(activities.recipient, user.id), eq(activities.seen, false));

export async function readReports(db: Db, user: SessionUser, query: URLSearchParams) {
  await guard(db, user, "reports");
  if (query.get("view") === "alerts") return (await db.select({ unread: count() }).from(activities).where(inbox(user)))[0];
  const report = query.get("report");
  if (report) {
    const from = calendarDay(query.get("from")), to = calendarDay(query.get("to"));
    if (from > to) throw new UserError("The first date must be before the last.");
    return buildReport(db, user, report, from, to);
  }
  const mine = reportCatalogue.filter(r => mayRead(user, r.id));
  const scheduled = await db.select().from(reportSchedules).where(user.role === "admin" ? undefined : eq(reportSchedules.owner, user.id)).orderBy(asc(reportSchedules.name));
  // A run opens only for its recipients, and only while they may still read the report itself.
  const runs = mine.length ? await db.select().from(reportRuns).where(and(arrayContains(reportRuns.recipients, [user.id]), inArray(reportRuns.report, mine.map(r => r.id))))
    .orderBy(desc(reportRuns.createdAt)).limit(60) : [];
  const unread = new Set((await db.select({ id: activities.recordId }).from(activities).where(inbox(user))).map(a => a.id));
  const people = [];
  for (const p of await db.select({ id: users.id }).from(users).where(eq(users.blocked, false)).orderBy(asc(users.fullName))) {
    const u = await actingUser(db, p.id, user);
    const reports = u ? mine.filter(r => mayRead(u, r.id)).map(r => r.id) : [];
    if (u && reports.length) people.push({ id: u.id, name: u.fullName, reports });
  }
  return { reports: mine.map(({ access: _, ...r }) => r), schedules: scheduled, runs: runs.map(r => ({ ...r, unread: unread.has(r.id) })), people,
    email: user.modules.includes("communications") && (await commConfig(db)).email && !!mailer() };
}

export async function updateReports(db: Db, user: SessionUser, input: Input) {
  await guard(db, user, "reports");
  const action = text(input.action, 20), today = kampalaToday();
  if (action === "Seen") {
    if (!validId(input.id)) throw new UserError("Choose a report.");
    await db.update(activities).set({ seen: true }).where(and(inbox(user), eq(activities.recordId, input.id)));
    return { id: input.id };
  }
  const log = (id: string, key: string, from: string, to: string) => db.insert(changeLogEntries).values({
    tableId: "reports", recordId: id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: user.fullName });
  let old: typeof reportSchedules.$inferSelect | undefined;
  if (input.id !== undefined) {
    if (!validId(input.id)) throw new UserError("Choose a schedule.");
    [old] = await db.select().from(reportSchedules).where(and(eq(reportSchedules.id, input.id), user.role === "admin" ? undefined : eq(reportSchedules.owner, user.id))).for("update");
    if (!old) throw new UserError("Schedule not found.", 404);
    sameRevision(old, input);
  }
  if (action === "Save") {
    const report = reportOf(input.report);
    if (!report || !mayRead(user, report.id)) throw new UserError("Choose a report you can open.", 403);
    if (!Array.isArray(input.recipients) || !input.recipients.length || input.recipients.length > 50) throw new UserError("Choose who receives it.");
    const recipients = [...new Set(input.recipients.map(String))];
    for (const id of recipients) {
      const person = validId(id) ? await actingUser(db, id, user) : null;
      if (!person || !mayRead(person, report.id)) throw new UserError((person?.fullName ?? "That person") + " cannot open this report.", 403);
    }
    const frequency = oneOf(input.frequency, frequencies, "Choose how often it runs."), startOn = futureDay(input.startOn, "Choose a first date from today.");
    // The person who saves it owns it: each run uses the owner's access.
    const values = { report: report.id, name: text(input.name, 100), frequency, startOn, nextOn: startOn, recipients, email: input.email === true, owner: user.id, ownerName: user.fullName, status: "Active", reason: "" };
    const [saved] = old ? await db.update(reportSchedules).set({ ...values, revision: old.revision + 1, updatedAt: new Date() }).where(eq(reportSchedules.id, old.id)).returning()
      : await db.insert(reportSchedules).values(values).returning();
    await log(saved.id, saved.name, old?.status ?? "", frequency + " from " + startOn);
    return { id: saved.id };
  }
  if (!old) throw new UserError("Schedule not found.", 404);
  if (action === "Stop") {
    if (old.status !== "Active") throw new UserError("This schedule is already stopped.", 409);
    await db.update(reportSchedules).set({ status: "Stopped", reason: "Stopped by " + user.fullName, revision: old.revision + 1, updatedAt: new Date() }).where(eq(reportSchedules.id, old.id));
  } else if (action === "Restart") {
    if (old.status === "Active") throw new UserError("This schedule is already running.", 409);
    const owner = await actingUser(db, old.owner, user);
    if (!owner || !mayRead(owner, old.report)) throw new UserError(old.ownerName + " can no longer open this report. Restore the module or save the schedule yourself.", 409);
    await db.update(reportSchedules).set({ status: "Active", reason: "", nextOn: nextRun(old.frequency, old.startOn, today), revision: old.revision + 1, updatedAt: new Date() }).where(eq(reportSchedules.id, old.id));
  } else throw new UserError("Unknown report action.");
  await log(old.id, old.name, old.status, action === "Stop" ? "Stopped" : "Active");
  return { id: old.id };
}

/** Runs what is due for one tenant, inside its transaction. The settings lock keeps a module from being removed halfway. */
export async function runDue(db: Db, tenant: { id: string; name: string }, now = new Date()) {
  const config = await settings(db), today = kampalaToday(now);
  if (!config.enabled.includes("reports")) return 0;
  const due = await db.select().from(reportSchedules).where(and(eq(reportSchedules.status, "Active"), lte(reportSchedules.nextOn, today))).for("update", { skipLocked: true });
  const base = { tenantId: tenant.id, tenantName: tenant.name };
  let done = 0;
  for (const s of due) {
    const stop = (reason: string) => db.update(reportSchedules).set({ status: "Stopped", reason, updatedAt: now }).where(eq(reportSchedules.id, s.id));
    const owner = await actingUser(db, s.owner, base);
    if (!owner || !mayRead(owner, s.report)) { await stop(s.ownerName + " can no longer open this report"); continue; }
    const recipients: SessionUser[] = [];
    for (const id of s.recipients) { const u = await actingUser(db, id, base); if (u && mayRead(u, s.report)) recipients.push(u); }
    if (!recipients.length) { await stop("Nobody on the list can open this report any more"); continue; }
    try {
      // A failure undoes only this report. The others still run.
      await db.transaction(async raw => {
        const tx = raw as unknown as Db, { from, to } = reportPeriod(s.frequency, s.nextOn);
        const content = await buildReport(tx, owner, s.report, from, to);
        const [run] = await tx.insert(reportRuns).values({ scheduleId: s.id, report: s.report, name: s.name, day: s.nextOn, recipients: recipients.map(r => r.id), content }).onConflictDoNothing().returning();
        await tx.update(reportSchedules).set({ nextOn: nextRun(s.frequency, s.startOn, today), updatedAt: now }).where(eq(reportSchedules.id, s.id));
        if (!run) return;
        await tx.insert(activities).values(recipients.map(r => ({ source: "reports", recordId: run.id, actor: SYSTEM_ACTOR, actorName: "Scheduled reports", action: "Report ready", note: s.name + " · " + content.period, recipient: r.id })));
        // The email says a report is ready. The figures stay behind the sign-in.
        if (s.email && config.enabled.includes("communications") && config.commConfig?.email) for (const r of recipients)
          await queueEmail(tx, { recipient: r.email, createdBy: "Scheduled reports", subject: "Report ready: " + s.name, body: s.name + " (" + content.period + ") is ready. Sign in to " + tenant.name + " and open Reports to read it." });
      });
      done++;
    } catch (e) {
      if (!(e instanceof UserError)) console.error("Scheduled report failed:", s.id, e);
      await stop(e instanceof UserError ? e.message : "The report could not be produced");
    }
  }
  return done;
}
