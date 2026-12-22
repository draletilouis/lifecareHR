import { and, asc, desc, eq, inArray, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, customers, deals, dealTargets, sales, users } from "../db/schema.ts";
import { activityKinds, dealKinds, stageChance, stages, type Deal } from "../shared/deals.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canDeals, stockAccess } from "../shared/modules.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { calendarDay, money, monthText, oneOf, sameRevision, text, validId, whole, type Input } from "./input.ts";
import { guard } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { readSales, updateSales } from "./sales.ts";

const leads = (u: SessionUser) => stockAccess(u) === "manager";
async function access(db: Db, user: SessionUser) {
  await guard(db, user, "deals");
  if (!canDeals(user)) throw new UserError("Deals need Sales access.", 403);
}
// Managers see the whole pipeline. Everyone else works their own deals.
const scope = (u: SessionUser) => leads(u) ? undefined : eq(deals.owner, u.id);

export async function readDeals(db: Db, user: SessionUser) {
  await access(db, user);
  const list = await db.select().from(deals).where(scope(user)).orderBy(asc(deals.closeOn), desc(deals.createdAt));
  const linked = list.flatMap(d => d.saleId ? [d.saleId] : []);
  const documents = linked.length ? await db.select({ id: sales.id, no: sales.no, invoice: sales.invoice, status: sales.status, gross: sales.gross, lines: sales.lines, location: sales.location })
    .from(sales).where(inArray(sales.id, linked)) : [];
  // The same catalogue and customers the user already sees in Sales.
  const stock = await readSales(db, user);
  const owners = leads(user) ? await db.select({ id: users.id, name: users.fullName }).from(users)
    .where(and(eq(users.blocked, false), or(eq(users.role, "admin"), inArray(users.inventoryRole, ["manager", "operator"])))).orderBy(asc(users.fullName)) : [{ id: user.id, name: user.fullName }];
  return {
    manager: leads(user), write: stockAccess(user) !== "view", deals: list.map(d => ({ ...d, sale: documents.find(s => s.id === d.saleId) ?? null })), owners,
    targets: await db.select().from(dealTargets).where(leads(user) ? undefined : eq(dealTargets.owner, user.id)).orderBy(asc(dealTargets.month)),
    customers: stock.clients.filter(c => !c.blocked).map(c => ({ id: c.id, name: c.name })),
    items: [
      ...stock.items.filter(i => !i.blocked).map(i => ({ id: i.id, no: i.no, name: i.name, unit: i.unit, price: i.price, service: false })),
      ...stock.services.filter(s => !s.blocked).map(s => ({ id: s.id, no: s.no, name: s.name, unit: "Service", price: s.price, service: true })),
    ],
    locations: stock.setup.filter(s => s.kind === "Location" && !s.code.startsWith("TRANSIT")).map(s => ({ code: s.code, name: s.name })),
  };
}

export async function updateDeals(db: Db, user: SessionUser, input: Input) {
  await access(db, user);
  const manager = leads(user), actor = user.fullName, today = kampalaToday();
  if (stockAccess(user) === "view") throw new UserError("You can view deals but not change them.", 403);
  const action = text(input.action, 20);
  const log = async (id: string, key: string, from: string, to: string) => {
    await db.insert(changeLogEntries).values({ tableId: "deals", recordId: id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: actor });
    return { id };
  };
  const ownerOf = async (id: unknown) => {
    const wanted = id === undefined || id === "" ? user.id : id;
    if (!validId(wanted)) throw new UserError("Choose an owner.");
    if (!manager && wanted !== user.id) throw new UserError("Only a manager can assign a deal to someone else.", 403);
    const [person] = await db.select().from(users).where(eq(users.id, wanted));
    if (wanted === user.id) return { owner: user.id, ownerName: actor };
    if (!person || person.blocked || !(person.role === "admin" || ["manager", "operator"].includes(person.inventoryRole))) throw new UserError("Choose an owner who works in Sales.");
    return { owner: person.id, ownerName: person.fullName };
  };
  if (action === "Target") {
    if (!manager) throw new UserError("Only a manager sets targets.", 403);
    const { owner, ownerName } = await ownerOf(input.owner), month = monthText(input.month), amount = money(input.amount, true);
    const [saved] = await db.insert(dealTargets).values({ owner, ownerName, month, amount, actor })
      .onConflictDoUpdate({ target: [dealTargets.tenantId, dealTargets.owner, dealTargets.month], set: { amount, ownerName, actor, updatedAt: new Date() } }).returning();
    return log(saved.id, "Target " + month, "", ownerName + " · " + amount / 1000);
  }
  let deal: Deal | undefined;
  if (input.id !== undefined) {
    if (!validId(input.id)) throw new UserError("Invalid deal.");
    [deal] = await db.select().from(deals).where(and(eq(deals.id, input.id), scope(user))).for("update");
    if (!deal) throw new UserError("Deal not found.", 404);
    sameRevision(deal, input);
  }
  if (action === "Save") {
    if (deal && deal.status !== "Open") throw new UserError("Reopen this deal before changing it.", 409);
    if (!validId(input.customerId)) throw new UserError("Choose a customer.");
    const [client] = await db.select().from(customers).where(eq(customers.id, input.customerId));
    if (!client || client.blocked) throw new UserError("Choose an active customer.");
    if (deal?.saleId && deal.customerId !== client.id) throw new UserError("This deal already has a quote for " + deal.customer + ".", 409);
    const kind = oneOf(input.kind, dealKinds, "Choose a deal or a tender."), stage = oneOf(input.stage, stages, "Choose a stage.");
    const values = {
      ...await ownerOf(input.owner ?? deal?.owner), title: text(input.title, 160), customerId: client.id, customer: client.name, kind, stage, value: money(input.value, true),
      probability: input.probability === undefined || input.probability === "" ? stageChance[stage] : whole(input.probability, 0, 100, "Enter a chance from 0 to 100%."),
      closeOn: calendarDay(input.closeOn, "Choose the expected closing date."),
      tender: kind === "Tender" ? { reference: text(input.reference, 100), deadline: calendarDay(input.deadline, "Choose the bid deadline."), bidFee: money(input.bidFee || 0, true), bidSecurity: money(input.bidSecurity || 0, true) } : null,
    };
    const [saved] = deal ? await db.update(deals).set({ ...values, revision: deal.revision + 1, updatedAt: new Date() }).where(eq(deals.id, deal.id)).returning()
      : await db.insert(deals).values({ ...values, no: await getNextNo(db, "DEAL") }).returning();
    return log(saved.id, saved.no, deal ? deal.stage + " · " + deal.value / 1000 : "", stage + " · " + values.value / 1000 + " · " + values.ownerName);
  }
  if (!deal) throw new UserError("Choose a deal.", 404);
  const current = deal;
  const save = async (values: Partial<Deal>, from: string, to: string) => {
    await db.update(deals).set({ ...values, revision: current.revision + 1, updatedAt: new Date() }).where(eq(deals.id, current.id));
    return log(current.id, current.no, from, to);
  };
  const [sale] = current.saleId ? await db.select().from(sales).where(eq(sales.id, current.saleId)) : [];
  if (action === "Reopen") {
    if (current.status === "Open") throw new UserError("This deal is already open.", 409);
    if (sale && ["Released", "Posted"].includes(sale.status)) throw new UserError("Its sale " + (sale.invoice ?? sale.no) + " is " + sale.status.toLowerCase() + ". Reopen or credit that first.", 409);
    return save({ status: "Open", closedOn: "", reason: "" }, current.status, "Open · " + text(input.reason, 250));
  }
  if (action === "Activity") {
    const nextOn = input.nextOn ? calendarDay(input.nextOn, "Choose a valid follow-up date.") : "";
    const entry = { at: new Date().toISOString(), by: actor, kind: oneOf(input.kind, activityKinds, "Choose the kind of activity."), note: text(input.note, 1000), nextOn };
    if (current.activities.length >= 500) throw new UserError("This deal has reached its activity limit.");
    return save({ activities: [...current.activities, entry] }, "", entry.kind + (nextOn ? " · next " + nextOn : ""));
  }
  if (action === "Cost") {
    const entry = { day: calendarDay(input.day), description: text(input.description, 250), amount: money(input.amount), by: actor };
    if (entry.day > today) throw new UserError("Choose a date up to today.");
    if (current.costs.length >= 500) throw new UserError("This deal has reached its cost limit.");
    return save({ costs: [...current.costs, entry] }, "", entry.description + " · " + entry.amount / 1000);
  }
  if (current.status !== "Open") throw new UserError("This deal is closed. Reopen it first.", 409);
  if (action === "Stage") {
    const stage = oneOf(input.stage, stages, "Choose a stage.");
    return save({ stage, probability: stageChance[stage] }, current.stage, stage);
  }
  if (action === "Quote") {
    // The quote lives in Sales: same discount limits, tax and numbering. Saving again updates it until it moves on.
    if (sale && !["Quote", "Draft", "Cancelled"].includes(sale.status)) throw new UserError("Its sale has moved on. Change it in Sales.", 409);
    const { tax } = await readSales(db, user), reuse = sale && sale.status !== "Cancelled" ? { id: sale.id, revision: sale.revision } : {};
    const { id } = await updateSales(db, user, { action: "Save", ...reuse, quote: true, customerId: current.customerId, location: input.location, lines: input.lines,
      reference: current.no, notes: sale?.notes ?? "", taxRevision: tax?.revision ?? null, overrideReason: input.overrideReason });
    const [quote] = await db.select().from(sales).where(eq(sales.id, id));
    const early = ["Lead", "Qualified"].includes(current.stage);
    return save({ saleId: id, value: quote.gross, ...early ? { stage: "Proposal", probability: stageChance.Proposal } : {} }, String(current.value / 1000), quote.no + " · " + quote.gross / 1000);
  }
  if (action === "Win") {
    // Winning turns the quote into a sales order, which Sales releases and invoices.
    let value = current.value, note = "";
    if (sale && sale.status !== "Cancelled") {
      if (sale.status === "Quote") await updateSales(db, user, { action: "Convert", id: sale.id, revision: sale.revision });
      value = sale.gross; note = " · " + sale.no;
    }
    return save({ status: "Won", closedOn: today, value, reason: text(input.reason, 250, false) }, current.stage, "Won · " + value / 1000 + note);
  }
  if (action === "Lose") return save({ status: "Lost", closedOn: today, reason: text(input.reason, 250) }, current.stage, "Lost · " + text(input.reason, 250));
  throw new UserError("Unknown deal action.");
}
