import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, customers, menuItems, restaurantChecks, sales, services } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canRestaurant, stockAccess } from "../shared/modules.ts";
import { charged, checkTotal, inKitchen, stations, type Check, type CheckLine } from "../shared/restaurant.ts";
import { UserError } from "./errors.ts";
import { calendarDay, oneOf, sameRevision, text, validId, whole, type Input } from "./input.ts";
import { guard } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { readSales, updateSales } from "./sales.ts";

async function access(db: Db, user: SessionUser) {
  await guard(db, user, "restaurant");
  if (!canRestaurant(user)) throw new UserError("Restaurant needs Sales access.", 403);
}

export async function readRestaurant(db: Db, user: SessionUser) {
  await access(db, user);
  const { items, setup, clients, documents } = await readSales(db, user);
  const list = await db.select().from(restaurantChecks).orderBy(desc(restaurantChecks.createdAt)).limit(500);
  return {
    manager: stockAccess(user) === "manager", write: stockAccess(user) !== "view",
    menu: await db.select().from(menuItems).orderBy(asc(menuItems.category), asc(menuItems.name)),
    checks: list.map(c => {
      const sale = documents.find(s => s.id === c.saleId);
      return { ...c, sale: sale ? { id: sale.id, no: sale.no, invoice: sale.invoice, status: sale.status } : null };
    }),
    stock: items.filter(i => !i.blocked).map(i => ({ id: i.id, no: i.no, name: i.name, unit: i.unit, price: i.price })),
    customers: clients.filter(c => !c.blocked).map(c => ({ id: c.id, name: c.name })),
    locations: setup.filter(s => s.kind === "Location" && !s.code.startsWith("TRANSIT")).map(s => ({ code: s.code, name: s.name })),
  };
}

export async function updateRestaurant(db: Db, user: SessionUser, input: Input) {
  await access(db, user);
  const manager = stockAccess(user) === "manager", actor = user.fullName;
  if (stockAccess(user) === "view") throw new UserError("You can view the restaurant but not change it.", 403);
  const action = text(input.action, 20);
  const log = async (id: string, key: string, from: string, to: string) => {
    await db.insert(changeLogEntries).values({ tableId: "restaurant", recordId: id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: actor });
    return { id };
  };
  if (action === "Menu") {
    if (!manager) throw new UserError("Only a Sales manager changes the menu.", 403);
    let old: typeof menuItems.$inferSelect | undefined;
    if (input.id !== undefined) {
      if (!validId(input.id)) throw new UserError("Invalid menu item.");
      [old] = await db.select().from(menuItems).where(eq(menuItems.id, input.id)).for("update");
      if (!old) throw new UserError("Menu item not found.", 404);
      sameRevision(old, input);
    }
    const kind = old?.kind ?? oneOf(input.kind, ["Dish", "Stock"], "Choose a dish or a stock item.");
    const values = { category: text(input.category, 60), station: oneOf(input.station, stations, "Choose where it is prepared."),
      price: whole(input.price, 1, 999_999_999, "Enter a price in whole UGX."), blocked: input.blocked === true };
    const { items, services: catalogue } = await readSales(db, user);
    let refId = old?.refId ?? "", name: string;
    if (kind === "Dish") {
      // Every dish is a service in Sales, so tax, invoices and returns treat it like any other sale.
      name = text(input.name, 120);
      const svc = catalogue.find(s => s.id === refId);
      ({ id: refId } = await updateSales(db, user, { action: "Service", ...svc && { id: svc.id, revision: svc.revision, taxCode: svc.taxCode }, name, category: "Menu", price: values.price, blocked: values.blocked }));
    } else {
      if (!old && !validId(input.refId)) throw new UserError("Choose a stock item.");
      const item = items.find(i => i.id === (old?.refId ?? input.refId));
      if (!item || (!old && item.blocked)) throw new UserError("Choose an active stock item.");
      if (!old && (await db.select().from(menuItems).where(eq(menuItems.refId, item.id))).length) throw new UserError(item.name + " is already on the menu.", 409);
      refId = item.id; name = item.name;
    }
    const [saved] = old ? await db.update(menuItems).set({ ...values, name, revision: old.revision + 1, updatedAt: new Date() }).where(eq(menuItems.id, old.id)).returning()
      : await db.insert(menuItems).values({ ...values, name, kind, refId }).returning();
    return log(saved.id, saved.name, old ? String(old.price) : "", saved.price + (saved.blocked ? " · off the menu" : ""));
  }
  if (action === "Open") {
    const kind = oneOf(input.kind, ["Table", "Bulk"], "Choose a table check or a bulk order.");
    const { setup } = await readSales(db, user), location = text(input.location, 64);
    if (!setup.some(s => s.kind === "Location" && s.code === location && !s.code.startsWith("TRANSIT"))) throw new UserError("Choose the store that stock items come from.");
    let customer: typeof customers.$inferSelect | undefined;
    if (input.customerId) {
      if (!validId(input.customerId)) throw new UserError("Choose a customer.");
      [customer] = await db.select().from(customers).where(eq(customers.id, input.customerId));
      if (!customer || customer.blocked) throw new UserError("Choose an active customer.");
    }
    if (kind === "Bulk" && !customer) throw new UserError("A bulk order needs a customer.");
    const [saved] = await db.insert(restaurantChecks).values({ no: await getNextNo(db, "CHECK"), kind, label: text(input.label, 80), location, waiter: actor,
      customerId: customer?.id ?? null, customer: customer?.name ?? "", dueOn: kind === "Bulk" ? calendarDay(input.dueOn, "Choose the day the order is needed.") : "" }).returning();
    return log(saved.id, saved.no, "", kind + " · " + saved.label);
  }
  if (!validId(input.id)) throw new UserError("Choose a check.");
  const [check] = await db.select().from(restaurantChecks).where(eq(restaurantChecks.id, input.id)).for("update");
  if (!check) throw new UserError("Check not found.", 404);
  sameRevision(check, input);
  if (check.status !== "Open") throw new UserError("This check is " + check.status.toLowerCase() + ".", 409);
  const save = async (values: Partial<Check>, to: string) => {
    await db.update(restaurantChecks).set({ ...values, revision: check.revision + 1, updatedAt: new Date() }).where(eq(restaurantChecks.id, check.id));
    return log(check.id, check.no, check.status, to);
  };
  const now = new Date().toISOString();
  if (action === "Add") {
    if (!Array.isArray(input.lines) || !input.lines.length || check.lines.length + input.lines.length > 200) throw new UserError("Add between 1 and 200 lines.");
    const menu = await db.select().from(menuItems);
    const added = input.lines.map((l: Input): CheckLine => {
      const item = menu.find(m => m.id === l?.menuId && !m.blocked);
      if (!item) throw new UserError("Choose items that are on the menu.");
      // A check keeps the price a dish was first ordered at, even if the menu changes while the guest is seated.
      const price = check.lines.find(x => x.menuId === item.id)?.price ?? item.price;
      return { key: randomUUID(), menuId: item.id, name: item.name, station: item.station, price, quantity: whole(l.quantity, 1, 9999, "Enter whole portions."),
        note: text(l.note, 200, false), status: "New", sentAt: "", refires: 0, reason: "", by: actor };
    });
    return save({ lines: [...check.lines, ...added] }, "Added " + added.map(l => l.quantity + " " + l.name).join(", "));
  }
  if (action === "Send") {
    if (!check.lines.some(l => l.status === "New")) throw new UserError("There is nothing new to send.", 409);
    // Counter items are handed over directly; the kitchen and bar get a queue.
    return save({ lines: check.lines.map(l => l.status !== "New" ? l : l.station === "Counter" ? { ...l, status: "Served", sentAt: now } : { ...l, status: "Sent", sentAt: now }) }, "Sent to the kitchen");
  }
  if (["Ready", "Serve", "Refire", "Void"].includes(action)) {
    const line = check.lines.find(l => l.key === input.key);
    if (!line) throw new UserError("Choose a line on this check.");
    const allowed: Record<string, string[]> = { Ready: ["Sent"], Serve: ["Ready"], Refire: ["Ready", "Served"], Void: ["New", "Sent", "Ready", "Served"] };
    if (!allowed[action].includes(line.status)) throw new UserError(line.name + " is " + line.status.toLowerCase() + ".", 409);
    if (action === "Refire" && line.station === "Counter") throw new UserError("Counter items are not prepared. Add another one instead.");
    if (action === "Void" && line.status !== "New" && !manager) throw new UserError("Only a Sales manager voids something already sent.", 403);
    const reason = action === "Refire" || (action === "Void" && line.status !== "New") ? text(input.reason, 200) : "";
    const next: CheckLine = action === "Ready" ? { ...line, status: "Ready" } : action === "Serve" ? { ...line, status: "Served" }
      : action === "Refire" ? { ...line, status: "Sent", sentAt: now, refires: line.refires + 1, reason } : { ...line, status: "Void", reason };
    return save({ lines: check.lines.map(l => l === line ? next : l) }, next.status + " · " + line.name + (reason ? " · " + reason : ""));
  }
  const [linked] = check.saleId ? await db.select().from(sales).where(eq(sales.id, check.saleId)) : [];
  const open = linked && ["Quote", "Draft"].includes(linked.status) ? linked : undefined;
  if (linked && !open && linked.status !== "Cancelled") throw new UserError("Its proforma " + linked.no + " was already processed in Sales.", 409);
  if (action === "Cancel") {
    if (charged(check.lines).some(l => l.status !== "New")) throw new UserError("Void what was already sent before cancelling.", 409);
    if (open) await updateSales(db, user, { action: "Cancel", id: open.id, revision: open.revision });
    return save({ status: "Cancelled", closedBy: actor }, "Cancelled · " + text(input.reason, 200));
  }
  if (action !== "Proforma" && action !== "Settle") throw new UserError("Unknown restaurant action.");
  if (action === "Proforma" && check.kind !== "Bulk") throw new UserError("Proformas are for bulk orders.");
  if (action === "Settle" && !manager) throw new UserError("Only a Sales manager settles checks, because it posts an invoice.", 403);
  const lines = charged(check.lines);
  if (!lines.length) throw new UserError("There is nothing to charge on this check.", 409);
  if (action === "Settle" && inKitchen(check.lines).length) throw new UserError("Some items are not ready yet. Finish or void them first.", 409);
  // One sale line per menu item, through the same rules as every other sale.
  const menu = await db.select().from(menuItems), { items, tax } = await readSales(db, user);
  const priced = new Map<string, Input>();
  for (const l of lines) {
    const item = menu.find(m => m.id === l.menuId)!, before = priced.get(item.refId);
    priced.set(item.refId, { itemId: item.refId, service: item.kind === "Dish", unit: items.find(i => i.id === item.refId)?.unit, quantity: Number(before?.quantity ?? 0) + l.quantity, price: l.price, discount: 0, lot: "" });
  }
  const dishes = [...priced.values()].filter(l => l.service).map(l => String(l.itemId));
  // A dish taken off the menu after it was ordered must still be charged.
  const paused = (await db.select().from(services)).filter(s => s.blocked && dishes.includes(s.id));
  for (const s of paused) await db.update(services).set({ blocked: false }).where(eq(services.id, s.id));
  const { id: saleId } = await updateSales(db, user, { action: "Save", ...open && { id: open.id, revision: open.revision }, quote: action === "Proforma", customerId: check.customerId ?? "",
    location: check.location, reference: (check.no + " · " + check.label).slice(0, 100), notes: "", inclusive: true, taxRevision: tax?.revision ?? null, lines: [...priced.values()] });
  if (action === "Settle") {
    const [draft] = await db.select().from(sales).where(eq(sales.id, saleId));
    await updateSales(db, user, { action: "Post", id: saleId, revision: draft.revision, taxRevision: tax?.revision ?? null, mode: input.mode, method: input.method, paymentRef: input.paymentRef, amount: input.amount });
  }
  for (const s of paused) await db.update(services).set({ blocked: true }).where(eq(services.id, s.id));
  const [sale] = await db.select().from(sales).where(eq(sales.id, saleId));
  if (action === "Proforma") return save({ saleId }, "Proforma " + sale.no + " · " + checkTotal(check.lines));
  return save({ saleId, status: "Settled", closedBy: actor }, "Settled · " + sale.invoice + " · " + sale.gross / 1000);
}
