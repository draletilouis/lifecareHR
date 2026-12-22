import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, expenseClaims, moduleSettings, orgLinks, sales, tenants, users } from "../db/schema.ts";
import { areas, type Area, type OrgColumn, type OrgFigures } from "../shared/enterprise.ts";
import { aged, balances, funds, total } from "../shared/finance.ts";
import { balances as stockBalances, expired, nearExpiry, summarise } from "../shared/inventory.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canEnterprise, canFinance, canSeeStock, ownership } from "../shared/modules.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { reviewsClaims, updateExpenses } from "./expenses.ts";
import { readFinance } from "./finance.ts";
import { calendarDay, oneOf, text, validId, type Input } from "./input.ts";
import { readInventory } from "./inventory.ts";
import { levelOf, logIn, readLinks, spanning, updateLinks, useLink, type Link, type Step } from "./links.ts";
import { guard, settings } from "./modules.ts";
import { readSales, updateSales } from "./sales.ts";

/**
 * The visitor as the other organisation sees them: their name and organisation, only the modules the link shares
 * and that are on there, and no role of their own. The ordinary services then apply their ordinary checks.
 */
export function visitor(user: SessionUser, link: Pick<Link, "grants" | "member">, config: typeof moduleSettings.$inferSelect, area: Area | null, act = false): SessionUser {
  const shared = areas.filter(a => area ? a.id === area : link.grants.includes(a.id)).flatMap(a => [...a.modules]) as string[];
  const modules = config.enabled.filter(m => shared.includes(m) || m === "tax" || (m === "services" && shared.includes("sales")));
  return { id: user.id, fullName: user.fullName + " (" + user.tenantName + ")", email: "", tenantId: link.member, tenantName: "", role: "staff", employeeNo: null, departmentCode: null,
    modules, moduleRevision: config.revision, inventoryRole: shared.includes("inventory") ? act ? "manager" : "view" : "", financeRole: shared.includes("expenses") ? "post" : shared.includes("finance") ? "view" : "" };
}

async function figures(t: Db, user: SessionUser, shared: (area: Area) => boolean, from: string, to: string): Promise<OrgFigures> {
  const today = kampalaToday(), result: OrgFigures = { stock: null, finance: null, approvals: null, activity: null };
  if (shared("stock") && canSeeStock(user)) {
    const { items, entries } = await readInventory(t, user), lots = stockBalances(entries as Parameters<typeof stockBalances>[0]);
    const rows = summarise(items, lots, today).filter(i => i.stock || i.low);
    const dated = lots.filter(l => l.balance > 0 && (expired(l.expiry, today) || nearExpiry(l.expiry, today)));
    result.stock = { value: lots.reduce((n, l) => n + l.valueAfter, 0), low: rows.filter(i => i.low).length, expiring: dated.length,
      items: rows.map(i => ({ no: i.no, name: i.name, unit: i.unit, stock: i.stock, available: i.available, value: Math.round(i.value * 1000), low: i.low })),
      lots: dated.map(l => ({ item: items.find(i => i.id === l.itemId)?.name ?? "", lot: l.lot, expiry: l.expiry, quantity: l.balance / 1000 })) };
  }
  if (shared("finance") && canFinance(user)) {
    const { accounts, entries, bills } = await readFinance(t, user), period = balances(entries, from, to), balance = balances(entries, "", to), open = aged(bills, to);
    const side = (s: string) => open.filter(b => b.side === s);
    const sum = (list: typeof open) => list.reduce((n, b) => n + b.open, 0);
    result.finance = { sales: -period("4000"), profit: -accounts.filter(a => ["Income", "Expense"].includes(a.kind)).reduce((n, a) => n + period(a.code), 0), funds: funds.reduce((n, c) => n + balance(c), 0),
      receivable: sum(side("Receivables")), payable: sum(side("Payables")), overdue: sum(side("Receivables").filter(b => b.bucket !== "Current")),
      accounts: accounts.map(a => ({ code: a.code, name: a.name, kind: a.kind, period: period(a.code), balance: balance(a.code) })).filter(a => a.period || a.balance),
      bills: open.map(b => ({ side: b.side, party: b.party, no: b.no, due: b.due, bucket: b.bucket, open: b.open })),
      entries: entries.filter(e => e.day >= from && e.day <= to).slice(0, 200).map(e => ({ day: e.day, no: e.no, source: e.source, description: e.description, amount: total(e.lines.filter(l => l.amount > 0)) })) };
  }
  if (shared("approvals") && user.modules.includes("expenses") && reviewsClaims(user))
    result.approvals = (await t.select().from(expenseClaims).where(eq(expenseClaims.status, "Submitted")).orderBy(expenseClaims.day))
      .map(c => ({ id: c.id, revision: c.revision, no: c.no, claimant: c.claimantName, day: c.day, account: c.account, amount: c.amount, description: c.description }));
  if (shared("activity")) {
    // Only tables that belong to an area shared on this link.
    const tables = Object.entries(ownership).filter(([, m]) => user.modules.includes(m) && ["inventory", "transfers", "sales", "finance", "expenses"].includes(m)).map(([table]) => table);
    result.activity = tables.length ? (await t.select().from(changeLogEntries).where(inArray(changeLogEntries.tableId, tables)).orderBy(desc(changeLogEntries.createdAt)).limit(60))
      .map(c => ({ at: c.createdAt.toISOString(), who: c.userName, what: c.recordKey, field: c.field, to: c.newValue })) : [];
  }
  return result;
}

/** Side-by-side figures. Each organisation is read in a transaction of its own that checks the link again, then the results are added up. */
async function compare(db: Db, user: SessionUser, query: URLSearchParams): Promise<{ from: string; to: string; orgs: OrgColumn[] }> {
  const from = calendarDay(query.get("from")), to = calendarDay(query.get("to"));
  if (from > to) throw new UserError("The first date must be before the last.");
  const orgs: OrgColumn[] = [await spanning(db, (_, step) => step(user.tenantId, async t => {
    await guard(t, user, "enterprise");
    return { id: "own", name: user.tenantName, own: true, level: "", grants: [], note: "", figures: await figures(t, user, a => a !== "activity" || user.role === "admin", from, to) };
  }))];
  const held = await db.select({ id: orgLinks.id, name: tenants.name }).from(orgLinks).innerJoin(tenants, eq(tenants.id, orgLinks.member)).where(and(eq(orgLinks.holder, user.tenantId), eq(orgLinks.status, "Active"))).orderBy(tenants.name);
  for (const { id, name } of held) {
    try {
      const column = await spanning(db, async (tx, step) => {
        const { link } = await useLink(tx, step, id, user.tenantId), level = await step(user.tenantId, t => levelOf(t, user, id));
        if (!level) return null;
        return { id, name, own: false, level, grants: link.grants, note: "", figures: await step(link.member, async t =>
          figures(t, visitor(user, link, await settings(t), null), a => link.grants.includes(a), from, to)) };
      });
      if (column) orgs.push(column);
    } catch (e) {
      // An ended link drops out of the page. Anything else is a fault and must be seen as one.
      if (!(e instanceof UserError)) throw e;
    }
  }
  return { from, to, orgs };
}

/** What can be sold in a shop that allowed central sales: its own items, prices and stock. */
async function shop(db: Db, user: SessionUser, linkId: unknown) {
  return spanning(db, async (tx, step) => {
    const { link } = await operate(tx, step, user, linkId, "shop");
    return step(link.member, async t => {
      const { items, entries, setup, services: extra } = await readSales(t, visitor(user, link, await settings(t), "shop", true)), today = kampalaToday();
      const lots = stockBalances(entries as Parameters<typeof stockBalances>[0]);
      const locations = setup.filter(s => s.kind === "Location").map(l => ({ code: l.code, name: l.name }));
      return { locations, items: [...items.filter(i => !i.blocked && i.price).map(i => ({ id: i.id, no: i.no, name: i.name, unit: i.unit, price: i.price, service: false,
          available: Object.fromEntries(locations.map(l => [l.code, lots.filter(b => b.itemId === i.id && b.location === l.code && !expired(b.expiry, today)).reduce((n, b) => n + b.balance, 0) / 1000])) as Record<string, number> })),
        ...extra.filter(s => !s.blocked).map(s => ({ id: s.id, no: s.no, name: s.name, unit: "Service", price: s.price, service: true, available: {} as Record<string, number> }))],
        recent: (await t.select({ invoice: sales.invoice, posted: sales.posted, gross: sales.gross, postedBy: sales.postedBy, notes: sales.notes }).from(sales).orderBy(desc(sales.updatedAt)).limit(200))
          .filter(s => s.notes.startsWith("Central sale ")).slice(0, 10).map(({ notes: _, ...s }) => s) };
    });
  });
}

/** Acting in another organisation needs the area on the link and "operate" for this person, administrators included. */
async function operate(tx: Db, step: Step, user: SessionUser, linkId: unknown, area: Area) {
  await step(user.tenantId, t => guard(t, user, "enterprise"));
  const { link } = await useLink(tx, step, linkId, user.tenantId, area);
  if (link.holder !== user.tenantId) throw new UserError("This link lets the other organisation act here, not the other way round.", 403);
  if (await step(user.tenantId, t => levelOf(t, user, link.id)) !== "operate") throw new UserError("An administrator must allow you to act in this organisation first.", 403);
  return { link };
}

export async function readEnterprise(db: Db, user: SessionUser, query: URLSearchParams) {
  if (!canEnterprise(user)) throw new UserError("Linked organisations are not available to you.", 403);
  const view = query.get("view");
  if (view === "figures") return compare(db, user, query);
  if (view === "shop") return shop(db, user, query.get("link"));
  return readLinks(db, user);
}

export async function updateEnterprise(db: Db, user: SessionUser, input: Input) {
  if (!canEnterprise(user)) throw new UserError("Linked organisations are not available to you.", 403);
  if (input.action === "Sell") {
    const key = input.key;
    if (!validId(key)) throw new UserError("Refresh the page and try again.");
    return spanning(db, async (tx, step) => {
      const { link } = await operate(tx, step, user, input.id, "shop");
      const sold = await step(link.member, async t => {
        const actor = visitor(user, link, await settings(t), "shop", true), notes = "Central sale " + key;
        const { items, tax, services: extra } = await readSales(t, actor);
        // A repeated request returns the sale it already made.
        const [again] = await t.select().from(sales).where(eq(sales.notes, notes));
        if (again) return { id: again.id, invoice: again.invoice!, gross: again.gross };
        if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 200) throw new UserError("Add at least one item.");
        const lines = (input.lines as Input[]).map(l => {
          // The shop's own price. A central sale cannot change or discount it.
          const item = l.service === true ? extra.find(s => s.id === l.itemId) : items.find(i => i.id === l.itemId);
          if (!item) throw new UserError("Choose items from this shop.");
          return { itemId: item.id, service: l.service === true, quantity: l.quantity, unit: "unit" in item ? item.unit : "Service", price: item.price, discount: 0 };
        });
        const taxRevision = tax?.revision ?? null, saved = await updateSales(t, actor, { action: "Save", location: input.location, lines, notes, reference: text(input.reference, 100, false), taxRevision });
        await updateSales(t, actor, { action: "Post", id: saved.id, revision: 0, mode: "Paid", method: input.method, paymentRef: input.paymentRef, taxRevision });
        const [done] = await t.select().from(sales).where(eq(sales.id, saved.id));
        return { id: done.id, invoice: done.invoice!, gross: done.gross };
      });
      const [member] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, link.member));
      await logIn(step, user.tenantId, user.fullName, link, member.name, "Central sale", "", sold.invoice + " · " + sold.gross / 1000);
      return sold;
    });
  }
  if (input.action === "Decide") {
    const decision = oneOf(input.decision, ["Approve", "Reject"], "Approve or reject the claim.");
    return spanning(db, async (tx, step) => {
      const { link } = await operate(tx, step, user, input.id, "approvals");
      const claim = await step(link.member, async t => {
        const [row] = validId(input.claimId) ? await t.select({ no: expenseClaims.no, email: users.email }).from(expenseClaims).leftJoin(users, eq(users.id, expenseClaims.claimant)).where(eq(expenseClaims.id, input.claimId)) : [];
        if (!row) throw new UserError("Claim not found.", 404);
        // The same person may have an account in both organisations.
        if (row.email?.toLowerCase() === user.email.toLowerCase()) throw new UserError("Someone else must decide your own claim.", 403);
        await updateExpenses(t, visitor(user, link, await settings(t), "approvals"), { action: decision, id: input.claimId, revision: input.revision, note: input.note });
        return row;
      });
      const [member] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, link.member));
      await logIn(step, user.tenantId, user.fullName, link, member.name, "Expense claim", claim.no, decision === "Approve" ? "Approved" : "Rejected");
      return { id: String(input.claimId) };
    });
  }
  return updateLinks(db, user, input);
}
