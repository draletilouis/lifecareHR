import { and, asc, desc, eq, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, consignments, orgLinks, stockEntries, stockItems, stockJournals, tenants } from "../db/schema.ts";
import { lineOpen, openValue, type ConsignmentLine } from "../shared/enterprise.ts";
import type { StockLine } from "../shared/inventory.ts";
import type { SessionUser } from "../shared/meta.ts";
import { UserError } from "./errors.ts";
import { sameRevision, text, validId, type Input } from "./input.ts";
import { linkProblem, spanning, useLink } from "./links.ts";
import { guard } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { itemLines, locations, lockStock, post, stockRole } from "./supplies.ts";

type Consignment = typeof consignments.$inferSelect;
// Goods come back or are lost only once, all that is left together, so what has left the line is what was received.
const outValue = (l: ConsignmentLine) => l.receivedValue;

async function access(t: Db, user: SessionUser) {
  const role = await stockRole(t, user, "transfers");
  if (!role) throw new UserError("Inventory access is required.", 403);
  return role;
}

/** Stock sent to and received from linked organisations. What is coming in shows only while the link is open. */
export async function readConsignments(db: Db, user: SessionUser) {
  return spanning(db, async (tx, step) => {
    const mine = await step(user.tenantId, async t => ({ role: await access(t, user), locations: await locations(t),
      items: await t.select({ id: stockItems.id, no: stockItems.no, name: stockItems.name, unit: stockItems.unit, tracked: stockItems.tracked, blocked: stockItems.blocked }).from(stockItems).orderBy(asc(stockItems.name)) }));
    const names = new Map((await tx.select({ id: tenants.id, name: tenants.name }).from(tenants)).map(t => [t.id, t.name]));
    const links = await tx.select().from(orgLinks).where(or(eq(orgLinks.member, user.tenantId), eq(orgLinks.holder, user.tenantId)));
    const open = new Map<string, boolean>(), partners = [];
    for (const l of links) {
      const usable = l.status === "Active" && l.grants.includes("transfers") && !await linkProblem(tx, step, l);
      open.set(l.id, usable);
      if (usable) partners.push({ linkId: l.id, name: names.get(l.member === user.tenantId ? l.holder! : l.member)! });
    }
    const rows = await tx.select().from(consignments).where(or(eq(consignments.sender, user.tenantId), eq(consignments.receiver, user.tenantId))).orderBy(desc(consignments.updatedAt));
    return { ...mine, partners, consignments: rows.flatMap(c => {
      const outgoing = c.sender === user.tenantId, usable = open.get(c.linkId) ?? false;
      if (!outgoing && !usable) {
        // After the link ends, this side keeps only what it took into its own stock.
        const kept = c.lines.filter(l => l.received);
        return kept.length ? [{ ...view(c, outgoing), other: names.get(c.sender)!, usable, status: "Received", lines: kept.map(l => ({ ...l, quantity: l.received, value: 0, receivedValue: 0 })), history: c.history.filter(h => h.organisation === user.tenantName) }] : [];
      }
      return [{ ...view(c, outgoing), other: names.get(outgoing ? c.receiver : c.sender)!, usable }];
    }) };
  });
}
const view = (c: Consignment, outgoing: boolean) => ({ id: c.id, no: c.no, outgoing, location: outgoing ? c.location : "", reason: c.reason, status: c.status, revision: c.revision, createdAt: c.createdAt,
  // What the goods cost the sender is the sender's business until they are received.
  lines: c.lines.map(l => outgoing ? l : { ...l, itemId: "", value: 0, receivedValue: 0 }), history: c.history });

/** Waiting on this organisation: goods to receive, or goods coming back. */
export async function consignmentAlerts(db: Db, user: SessionUser) {
  const data = await readConsignments(db, user);
  return { unread: data.consignments.filter(c => c.outgoing ? c.status === "Returning" : c.usable && c.status === "In transit").length };
}

export async function updateConsignments(db: Db, user: SessionUser, input: Input) {
  const action = text(input.action, 20), actor = user.fullName;
  return spanning(db, async (tx, step) => {
    const needsManager = ["Send", "Write off"].includes(action);
    const mine = <T>(fn: (t: Db) => Promise<T>) => step(user.tenantId, async t => {
      const role = await access(t, user);
      if (role !== "manager" && (needsManager || role !== "operator")) throw new UserError("Inventory management permission is required.", 403);
      return fn(t);
    });
    const event = (label: string, note: string, journal: string) => ({ at: new Date().toISOString(), action: label, by: actor, organisation: user.tenantName, note, journal });

    if (action === "Send") {
      const { link, other } = await useLink(tx, step, input.linkId, user.tenantId, "transfers");
      const reason = text(input.reason, 250);
      const sent = await mine(async t => {
        await guard(t, user, "enterprise");
        await lockStock(t);
        const from = text(input.location, 64).toUpperCase();
        if (!(await locations(t)).some(l => l.code === from)) throw new UserError("Choose a location from Inventory setup.");
        const wanted = await itemLines(t, input.lines), no = await getNextNo(t, "XTRANSFER");
        const journal = await post(t, user, "Linked dispatch", from, "", wanted.map(l => ({ itemId: l.itemId, quantity: l.quantity, unit: "", lot: "", expiry: "", cost: 0 })), "Sent to a linked organisation: " + reason, no, "Open");
        const items = await t.select().from(stockItems), moved = await t.select().from(stockEntries).where(eq(stockEntries.journalId, journal.id)).orderBy(asc(stockEntries.entryNo));
        await log(t, journal.id, no, action, "", "In transit");
        return { no, from, journal, lines: moved.map((e): ConsignmentLine => { const item = items.find(i => i.id === e.itemId)!; return { itemId: e.itemId, no: item.no, name: item.name, unit: item.unit, lot: e.lot, expiry: e.expiry, quantity: -e.quantity, value: -e.value, received: 0, receivedValue: 0, returned: 0, lost: 0 }; }) };
      });
      const [made] = await tx.insert(consignments).values({ no: sent.no, linkId: link.id, sender: user.tenantId, receiver: other, location: sent.from, reason, journalId: sent.journal.id, lines: sent.lines, history: [event("Sent", reason, sent.journal.no)] }).returning();
      return { id: made.id };
    }

    const [c] = validId(input.id) ? await tx.select().from(consignments).where(and(eq(consignments.id, input.id), or(eq(consignments.sender, user.tenantId), eq(consignments.receiver, user.tenantId)))).for("update") : [];
    if (!c) throw new UserError("Linked transfer not found.", 404);
    const incoming = ["Receive", "Reject"].includes(action);
    if (incoming !== (c.receiver === user.tenantId) || (!incoming && !["Take back", "Write off"].includes(action))) throw new UserError("This action belongs to the other organisation.", 403);
    // Receiving needs the link. Bringing your own goods home does not: a link that ended must not strand them.
    if (incoming) await useLink(tx, step, c.linkId, user.tenantId, "transfers");
    sameRevision(c, input);
    if (!["In transit", "Returning"].includes(c.status) || (incoming && c.status !== "In transit")) throw new UserError("Nothing is waiting on this transfer.", 409);
    const note = text(input.note, 250, action !== "Receive"), lines = c.lines.map(l => ({ ...l }));
    let journalNo = "";
    if (action === "Receive") {
      if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 200) throw new UserError("Choose what you received.");
      const seen = new Set<number>();
      journalNo = await mine(async t => {
        await guard(t, user, "enterprise");
        await lockStock(t);
        const into = text(input.location, 64).toUpperCase(), items = await t.select().from(stockItems);
        if (!(await locations(t)).some(l => l.code === into)) throw new UserError("Choose a location from Inventory setup.");
        const stock = (input.lines as Input[]).map((r): StockLine => {
          const index = Number(r?.index), line = lines[index], item = items.find(i => i.id === r?.itemId && !i.blocked);
          if (!Number.isInteger(index) || !line || seen.has(index)) throw new UserError("Choose each line once.");
          if (!item) throw new UserError("Choose which of your items matches " + line.name + ".");
          seen.add(index);
          if (item.unit.toLowerCase() !== line.unit.toLowerCase()) throw new UserError(line.name + " is counted in " + line.unit + ", but your item " + item.no + " is counted in " + item.unit + ".", 409);
          if (!/^\d{1,9}(\.\d{1,3})?$/.test(String(r.quantity ?? "")) || !Number(r.quantity)) throw new UserError("Enter quantities above zero with up to three decimal places.");
          const quantity = Math.round(Number(r.quantity) * 1000);
          if (quantity > lineOpen(line)) throw new UserError("Only " + lineOpen(line) / 1000 + " " + line.unit + " of " + line.name + " is still on the way.", 409);
          if (item.tracked && (!line.lot || !line.expiry)) throw new UserError("Your item " + item.no + " is tracked by lot, but these goods came without one. Choose an item without lot tracking.", 409);
          const value = openValue(line, outValue(line), quantity);
          line.received += quantity; line.receivedValue += value;
          return { itemId: item.id, quantity: quantity / 1000, unit: "", lot: item.tracked ? line.lot : "", expiry: item.tracked ? line.expiry : "", cost: 0, value };
        });
        const journal = await post(t, user, "Linked receipt", into, "", stock, "Received from a linked organisation" + (note ? ": " + note : ""), c.no);
        await log(t, journal.id, c.no, action, "In transit", lines.some(l => lineOpen(l)) ? "Partly received" : "Received");
        return journal.no;
      });
    } else if (action === "Reject") {
      await mine(async t => log(t, c.id, c.no, action, c.status, "Returning · " + note));
    } else {
      journalNo = await mine(async t => {
        await lockStock(t);
        // What left at a cost comes back at that cost. A loss then leaves again as an ordinary adjustment.
        const back = lines.filter(lineOpen).map((l): StockLine => { const quantity = lineOpen(l); return { itemId: l.itemId, quantity: quantity / 1000, unit: "", lot: l.lot, expiry: l.expiry, cost: 0, value: openValue(l, outValue(l), quantity) }; });
        const journal = await post(t, user, "Linked receipt", c.location, "", back, (action === "Take back" ? "Returned by" : "Lost on the way to") + " a linked organisation: " + note, c.no);
        if (action === "Write off") await post(t, user, "Negative adjustment", c.location, "", back.map(l => ({ ...l, value: undefined })), "Linked transfer loss: " + note, c.no);
        for (const l of lines) { if (action === "Take back") l.returned += lineOpen(l); else l.lost += lineOpen(l); }
        await log(t, journal.id, c.no, action, c.status, "Completed · " + note);
        return journal.no;
      });
    }
    const open = lines.some(l => lineOpen(l) > 0), status = !open ? "Completed" : action === "Reject" ? "Returning" : "In transit";
    await tx.update(consignments).set({ lines, status, history: [...c.history, event(action === "Receive" ? "Received" : action === "Reject" ? "Rejected" : action === "Take back" ? "Taken back" : "Written off", note, journalNo)], revision: c.revision + 1, updatedAt: new Date() }).where(eq(consignments.id, c.id));
    // The sender's dispatch journal stays marked open until every unit is accounted for.
    if (!open) await step(c.sender, t => t.update(stockJournals).set({ comment: "Settled" }).where(eq(stockJournals.id, c.journalId)));
    return { id: c.id };
  });
  function log(t: Db, id: string, no: string, field: string, from: string, to: string) {
    return t.insert(changeLogEntries).values({ tableId: "transfers", recordId: id, recordKey: no, field, oldValue: from, newValue: to, type: "Action", userName: actor });
  }
}
