import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, departments, requisitions, stockEntries, stockItems, stockJournals, stockSetup, transferOrders } from "../db/schema.ts";
import type { StockLine } from "../shared/inventory.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canSeeStock, stockAccess } from "../shared/modules.ts";
import { byItem, requisitionPosition, thousandths, transferPosition, transitOf, type Leg, type LegRole, type SupplyLine } from "../shared/supplies.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { guard } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { postLines } from "./stockPosting.ts";

type Input = Record<string, unknown>;
type Transfer = typeof transferOrders.$inferSelect;
type Requisition = typeof requisitions.$inferSelect;
const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

function text(value: unknown, limit = 250, required = false) {
  const v = typeof value === "string" ? value.trim() : "";
  if (v.length > limit || (required && !v)) throw new UserError(required ? "Give a reason or note." : "Text is too long.");
  return v;
}
function quantity(raw: unknown, allowZero = false) {
  const str = String(raw ?? "").trim();
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(str) || (!allowZero && !Number(str))) throw new UserError("Enter quantities above zero with up to three decimal places.");
  return Number(str);
}
function list(v: unknown): Input[] {
  if (!Array.isArray(v) || !v.length || v.length > 200 || v.some(r => !r || typeof r !== "object")) throw new UserError("Provide between 1 and 200 lines.");
  return v;
}

export async function stockRole(db: Db, user: SessionUser, table: "transfers" | "requisitions") {
  await guard(db, user, "inventory");
  await guard(db, user, table);
  return canSeeStock(user) ? stockAccess(user) : "";
}

// The same tenant-local lock that orders every inventory posting.
export async function lockStock(db: Db) {
  const [store] = await db.select().from(stockSetup).where(and(eq(stockSetup.kind, "Location"), eq(stockSetup.code, "MAIN"))).for("update");
  if (!store) throw new UserError("Inventory setup is incomplete.");
}

export async function locations(db: Db) {
  return (await db.select().from(stockSetup).where(eq(stockSetup.kind, "Location")).orderBy(asc(stockSetup.code)))
    .map(l => ({ code: l.code, name: l.name }));
}

export async function itemLines(db: Db, raw: unknown) {
  const items = await db.select().from(stockItems);
  const seen = new Set<string>();
  return list(raw).map(r => {
    const item = items.find(i => i.id === r.itemId && !i.blocked);
    if (!item) throw new UserError("Choose an active item.");
    if (seen.has(item.id)) throw new UserError("Combine duplicate lines for " + item.no + ".");
    seen.add(item.id);
    return { itemId: item.id, quantity: quantity(r.quantity) } as SupplyLine;
  });
}

// Every leg is an ordinary posted item journal, so the item ledger, lots view and Finance see it as usual.
export async function post(db: Db, user: SessionUser, kind: string, location: string, destination: string, lines: StockLine[], reason: string, reference: string, comment = "") {
  const items = await db.select().from(stockItems);
  for (const l of lines) l.unit = items.find(i => i.id === l.itemId)!.unit;
  const [journal] = await db.insert(stockJournals).values({
    no: await getNextNo(db, "STKDOC"), kind, status: "Posted", location, destination, reference, reason, lines, tax: null, comment,
    creator: user.id, createdBy: user.fullName, processedBy: user.fullName,
  }).returning();
  await postLines(db, journal, items, user.fullName);
  return journal;
}

const leg = (journal: { id: string; no: string }, role: LegRole, user: SessionUser, note: string): Leg =>
  ({ journalId: journal.id, no: journal.no, role, by: user.fullName, day: kampalaToday(), note });

async function entriesFor(db: Db, legs: Leg[]) {
  const ids = legs.map(l => l.journalId);
  return ids.length ? db.select().from(stockEntries).where(inArray(stockEntries.journalId, ids)).orderBy(asc(stockEntries.entryNo)) : [];
}

async function log(db: Db, user: SessionUser, table: string, id: string, no: string, field: string, from: string, to: string) {
  await db.insert(changeLogEntries).values({ tableId: table, recordId: id, recordKey: no, field, oldValue: from, newValue: to, type: "Action", userName: user.fullName });
}

// Lines that name an item, a lot and a quantity, each within what is still open for that lot.
function lotLines(raw: unknown, open: { itemId: string; lot: string; expiry: string; open: number }[]) {
  const seen = new Set<string>();
  return list(raw).map(r => {
    const row = open.find(o => o.itemId === r.itemId && o.lot === String(r.lot ?? ""));
    if (!row) throw new UserError("Choose an item and lot from this document.");
    const k = row.itemId + "/" + row.lot;
    if (seen.has(k)) throw new UserError("Combine duplicate item and lot lines.");
    seen.add(k);
    const q = quantity(r.quantity);
    if (thousandths(q) > row.open) throw new UserError("Quantity exceeds what is open for lot " + (row.lot || "(none)") + ". Open: " + row.open / 1000 + ".", 409);
    return { row, q };
  });
}

// ---------- Transfers ----------

export async function readTransfers(db: Db, user: SessionUser) {
  const role = await stockRole(db, user, "transfers");
  if (!role) throw new UserError("Inventory access is required.", 403);
  const orders = await db.select().from(transferOrders).orderBy(desc(transferOrders.updatedAt));
  const entries = await entriesFor(db, orders.flatMap(o => o.legs));
  const items = await db.select({ id: stockItems.id, no: stockItems.no, name: stockItems.name, unit: stockItems.unit, tracked: stockItems.tracked, blocked: stockItems.blocked })
    .from(stockItems).orderBy(asc(stockItems.name));
  return {
    role, items, locations: (await locations(db)),
    orders: orders.map(o => ({ ...o, position: transferPosition(o.no, o.legs, entries) })),
  };
}

export async function updateTransfers(db: Db, user: SessionUser, input: Input) {
  const role = await stockRole(db, user, "transfers");
  const action = String(input.action ?? "");
  const manager = role === "manager", operator = manager || role === "operator";
  if (!operator || (["Dispatch", "Write off"].includes(action) && !manager)) throw new UserError("Inventory management permission is required.", 403);
  await lockStock(db);
  let order: Transfer | undefined;
  if (input.id !== undefined) {
    if (!validId(input.id)) throw new UserError("Invalid transfer.");
    [order] = await db.select().from(transferOrders).where(eq(transferOrders.id, input.id)).for("update");
    if (!order) throw new UserError("Transfer not found.", 404);
    if (order.revision !== input.revision) throw new UserError("This transfer changed. Refresh and try again.", 409);
  }
  const save = async (values: Partial<Transfer>, field: string, note = "") => {
    const [next] = await db.update(transferOrders).set({ ...values, revision: order!.revision + 1, updatedAt: new Date() })
      .where(eq(transferOrders.id, order!.id)).returning();
    await log(db, user, "transfers", next.id, next.no, field, order!.status, next.status + (note ? " " + note : ""));
    return { id: next.id };
  };

  if (action === "Save") {
    if (order && order.status !== "Draft") throw new UserError("Only draft transfers can be edited.", 409);
    const places = (await locations(db)).map(l => l.code);
    const from = String(input.from ?? "").trim().toUpperCase(), to = String(input.to ?? "").trim().toUpperCase();
    if (!places.includes(from) || !places.includes(to)) throw new UserError("Choose locations from Inventory setup.");
    if (from === to) throw new UserError("Choose two different locations.");
    const values = { fromLocation: from, toLocation: to, reason: text(input.reason, 250, true), lines: await itemLines(db, input.lines) };
    if (order) return save(values, "Edit");
    const [created] = await db.insert(transferOrders).values({ ...values, no: await getNextNo(db, "TRANSFER"), creator: user.id, createdBy: user.fullName }).returning();
    await log(db, user, "transfers", created.id, created.no, "Create", "", "Draft");
    return { id: created.id };
  }
  if (!order) throw new UserError("Transfer not found.", 404);
  const transit = transitOf(order.no);

  if (action === "Cancel") {
    if (order.status !== "Draft") throw new UserError("Only a draft can be cancelled. Receive, reject or write off what was dispatched.", 409);
    return save({ status: "Cancelled" }, "Cancel", text(input.note));
  }
  if (action === "Dispatch") {
    if (order.status !== "Draft") throw new UserError("This transfer was already dispatched.", 409);
    // Tracked items leave in earliest-expiry order and keep their lots on the road.
    const journal = await post(db, user, "Transfer", order.fromLocation, transit,
      order.lines.map(l => ({ itemId: l.itemId, quantity: l.quantity, unit: "", lot: "", expiry: "", cost: 0 })),
      "Dispatch to " + order.toLocation + ": " + order.reason, order.no);
    return save({ status: "In transit", dispatcher: user.id, legs: [...order.legs, leg(journal, "Dispatch", user, "")] }, "Dispatch");
  }
  if (!["Receive", "Reject", "Write off"].includes(action)) throw new UserError("Action unavailable for this transfer.", 409);
  if (order.status !== "In transit") throw new UserError("Nothing is in transit on this transfer.", 409);
  // Confirmation at the other end must come from someone other than the dispatcher.
  if (action !== "Write off" && order.dispatcher === user.id && user.role !== "admin")
    throw new UserError("A different person must confirm or reject this delivery.", 403);
  const open = transferPosition(order.no, order.legs, await entriesFor(db, order.legs))
    .filter(p => p.inTransit > 0).map(p => ({ itemId: p.itemId, lot: p.lot, expiry: p.expiry, open: p.inTransit }));
  const note = text(input.note, 250, action !== "Receive");
  const lines = action === "Write off" || input.lines === undefined
    ? open.map(row => ({ row, q: row.open / 1000 }))
    : lotLines(input.lines, open);
  if (!lines.length) throw new UserError("Nothing is in transit on this transfer.", 409);
  const stock = lines.map(({ row, q }) => ({ itemId: row.itemId, quantity: q, unit: "", lot: row.lot, expiry: row.expiry, cost: 0 }));
  const [kind, destination, role2, label] = action === "Receive"
    ? ["Transfer", order.toLocation, "Receipt", "Received at " + order.toLocation] as const
    : action === "Reject"
      ? ["Transfer", order.fromLocation, "Rejection", "Rejected back to " + order.fromLocation] as const
      : ["Negative adjustment", "", "Write-off", "Transit loss"] as const;
  const journal = await post(db, user, kind, transit, destination, stock, label + (note ? ": " + note : "") + " (" + order.no + ")", order.no);
  const legs = [...order.legs, leg(journal, role2, user, note)];
  const remaining = transferPosition(order.no, legs, await entriesFor(db, legs)).some(p => p.inTransit > 0);
  return save({ legs, status: remaining ? "In transit" : "Completed" }, action, note);
}

// ---------- Department supplies ----------

const issuable = (r: Requisition, issued: Map<string, number>) =>
  r.lines.map(l => ({ itemId: l.itemId, open: thousandths(l.approved ?? 0) - (issued.get(l.itemId) ?? 0) }));

export async function readSupplies(db: Db, user: SessionUser) {
  const role = await stockRole(db, user, "requisitions");
  const own = user.departmentCode;
  if (!role && user.role !== "admin" && !own) throw new UserError("Department supplies are available to store staff and department members.", 403);
  const scope = role || user.role === "admin" ? undefined : or(eq(requisitions.department, own!), eq(requisitions.requester, user.id));
  const rows = await db.select().from(requisitions).where(scope).orderBy(desc(requisitions.updatedAt));
  const entries = await entriesFor(db, rows.flatMap(r => r.legs));
  const items = await db.select({ id: stockItems.id, no: stockItems.no, name: stockItems.name, unit: stockItems.unit, tracked: stockItems.tracked, blocked: stockItems.blocked, cost: stockItems.cost })
    .from(stockItems).orderBy(asc(stockItems.name));
  const depts = await db.select({ code: departments.code, name: departments.name, costCenter: departments.costCenter, blocked: departments.blocked })
    .from(departments).orderBy(asc(departments.code));
  const list = rows.map(r => ({ ...r, position: requisitionPosition(r.location, r.legs, entries) }));
  // Consumption by cost centre: value issued less value returned, per department. Store staff see every department.
  const consumption = depts.map(d => {
    const mine = list.filter(r => r.department === d.code).flatMap(r => r.position);
    return { ...d, value: mine.reduce((n, p) => n + p.value, 0) / 1000,
      quantity: [...byItem(mine, "issued")].map(([itemId, q]) => ({ itemId, issued: q / 1000, returned: (byItem(mine, "returned").get(itemId) ?? 0) / 1000 })) };
  }).filter(d => d.value || d.quantity.length);
  return { role, items, departments: depts, locations: await locations(db), requisitions: list, consumption };
}

export async function updateSupplies(db: Db, user: SessionUser, input: Input) {
  const role = await stockRole(db, user, "requisitions");
  const store = role === "manager" || role === "operator";
  const action = String(input.action ?? "");
  await lockStock(db);
  let req: Requisition | undefined;
  if (input.id !== undefined) {
    if (!validId(input.id)) throw new UserError("Invalid requisition.");
    [req] = await db.select().from(requisitions).where(eq(requisitions.id, input.id)).for("update");
    if (!req || (!store && user.role !== "admin" && req.department !== user.departmentCode && req.requester !== user.id))
      throw new UserError("Requisition not found.", 404);
    if (req.revision !== input.revision) throw new UserError("This requisition changed. Refresh and try again.", 409);
  }
  const save = async (values: Partial<Requisition>, field: string, note = "") => {
    const [next] = await db.update(requisitions).set({ ...values, revision: req!.revision + 1, updatedAt: new Date() })
      .where(eq(requisitions.id, req!.id)).returning();
    await log(db, user, "requisitions", next.id, next.no, field, req!.status, next.status + (note ? " " + note : ""));
    return { id: next.id };
  };
  const approver = (r: Requisition) => user.id !== r.requester &&
    (user.role === "admin" || (user.role === "head" && user.departmentCode === r.department));

  if (action === "Save") {
    if (req && (req.status !== "Draft" || req.requester !== user.id)) throw new UserError("Only the requester can edit a draft.", 409);
    const department = String(input.department ?? "").trim().toUpperCase();
    if (!store && user.role !== "admin" && department !== user.departmentCode) throw new UserError("Request supplies for your own department.", 403);
    const [dept] = await db.select().from(departments).where(eq(departments.code, department));
    if (!dept || dept.blocked) throw new UserError("Choose an active department.");
    const location = String(input.location ?? "MAIN").trim().toUpperCase();
    if (!(await locations(db)).some(l => l.code === location)) throw new UserError("Choose a store location from Inventory setup.");
    const values = { department, location, reason: text(input.reason, 250, true), lines: await itemLines(db, input.lines) };
    if (req) return save(values, "Edit");
    const [created] = await db.insert(requisitions).values({ ...values, no: await getNextNo(db, "REQ"), requester: user.id, requestedBy: user.fullName }).returning();
    await log(db, user, "requisitions", created.id, created.no, "Create", "", "Draft");
    return { id: created.id };
  }
  if (!req) throw new UserError("Requisition not found.", 404);
  const note = text(input.note, 250, ["Reject", "Close", "Cancel"].includes(action));

  if (action === "Submit" || action === "Cancel") {
    if (req.requester !== user.id && user.role !== "admin") throw new UserError("Only the requester can do this.", 403);
    if (action === "Submit" && req.status !== "Draft") throw new UserError("Only a draft can be submitted.", 409);
    if (action === "Cancel" && !["Draft", "Submitted"].includes(req.status)) throw new UserError("Close an approved requisition instead.", 409);
    return save({ status: action === "Submit" ? "Submitted" : "Cancelled" }, action, note);
  }
  if (action === "Approve" || action === "Reject") {
    if (req.status !== "Submitted") throw new UserError("Only a submitted requisition can be decided.", 409);
    if (!approver(req)) throw new UserError("The department head or an administrator other than the requester must decide.", 403);
    if (action === "Reject") return save({ status: "Rejected", approver: user.id, approvedBy: user.fullName, decisionNote: note }, "Reject", note);
    const granted = input.lines === undefined ? null : list(input.lines);
    const lines = req.lines.map(l => {
      const raw = granted?.find(g => g.itemId === l.itemId);
      const approved = raw ? quantity(raw.approved, true) : l.quantity;
      if (approved > l.quantity) throw new UserError("Approve no more than was requested.");
      return { ...l, approved };
    });
    if (!lines.some(l => l.approved)) throw new UserError("Approve at least one line, or reject the requisition.");
    return save({ status: "Approved", lines, approver: user.id, approvedBy: user.fullName, decisionNote: note }, "Approve", note);
  }
  if (!store) throw new UserError("Inventory permission is required to issue, take back or close.", 403);
  const entries = await entriesFor(db, req.legs);
  const position = requisitionPosition(req.location, req.legs, entries);
  const issued = byItem(position, "issued");

  if (action === "Issue") {
    if (req.status !== "Approved") throw new UserError("Only an approved requisition with quantities outstanding can be issued.", 409);
    const open = issuable(req, issued);
    const lines = (input.lines === undefined ? open.filter(o => o.open > 0).map(o => ({ itemId: o.itemId, quantity: o.open / 1000 })) : list(input.lines))
      .map(r => {
        const row = open.find(o => o.itemId === r.itemId);
        if (!row) throw new UserError("Choose an item on this requisition.");
        const q = quantity(r.quantity);
        if (thousandths(q) > row.open) throw new UserError("Issue no more than is approved and outstanding (" + row.open / 1000 + ").", 409);
        return { itemId: row.itemId, quantity: q, unit: "", lot: "", expiry: "", cost: 0 };
      });
    if (!lines.length) throw new UserError("Nothing is outstanding on this requisition.", 409);
    const [dept] = await db.select().from(departments).where(eq(departments.code, req.department));
    const journal = await post(db, user, "Issue", req.location, "", lines,
      "Issue to " + (dept?.name ?? req.department) + " (" + (dept?.costCenter || "no cost centre") + ", " + req.no + ")", req.no);
    const legs = [...req.legs, leg(journal, "Issue", user, note)];
    const after = byItem(requisitionPosition(req.location, legs, await entriesFor(db, legs)), "issued");
    return save({ legs, status: issuable(req, after).every(o => o.open <= 0) ? "Issued" : "Approved" }, "Issue", note);
  }
  if (action === "Return") {
    if (!["Approved", "Issued", "Closed"].includes(req.status)) throw new UserError("Nothing was issued on this requisition.", 409);
    const open = position.map(p => ({ itemId: p.itemId, lot: p.lot, expiry: p.expiry, open: p.issued - p.returned, p }));
    const lines = lotLines(input.lines, open).map(({ row, q }) => {
      // Returned stock comes back at the cost it left with, lot by lot.
      const p = open.find(o => o.itemId === row.itemId && o.lot === row.lot)!.p;
      const remainingValue = (() => {
        let v = 0;
        for (const e of entries) if (e.itemId === p.itemId && e.lot === p.lot && e.location === req!.location &&
          req!.legs.some(l => l.journalId === e.journalId)) v -= e.value;
        return v;
      })();
      const units = thousandths(q), left = p.issued - p.returned;
      const value = units === left ? remainingValue : Math.round(remainingValue * units / left);
      return { itemId: p.itemId, quantity: q, unit: "", lot: p.lot, expiry: p.expiry, cost: 0, value };
    });
    const journal = await post(db, user, "Return", req.location, "", lines, "Return from " + req.department + " (" + req.no + ")" + (note ? ": " + note : ""), req.no);
    return save({ legs: [...req.legs, leg(journal, "Return", user, note)] }, "Return", note);
  }
  if (action === "Close") {
    if (req.status !== "Approved") throw new UserError("Only an approved requisition with quantities outstanding can be closed.", 409);
    if (role !== "manager") throw new UserError("Inventory management permission is required.", 403);
    return save({ status: "Closed" }, "Close", note);
  }
  throw new UserError("Action unavailable for this requisition.", 409);
}

// Item journals posted for a transfer or requisition are corrected there, not reversed in Inventory.
export async function linkedDocument(db: Db, journalId: string) {
  const match = JSON.stringify([{ journalId }]);
  const [t] = await db.select({ no: transferOrders.no }).from(transferOrders).where(sql`${transferOrders.legs} @> ${match}::jsonb`);
  if (t) return t.no;
  const [r] = await db.select({ no: requisitions.no }).from(requisitions).where(sql`${requisitions.legs} @> ${match}::jsonb`);
  return r?.no ?? "";
}
