import { and, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { available as depositLeft } from "../shared/deposits.ts";
import { voidedDocuments } from "./deposits.ts";
import { stopSharing } from "./communications.ts";
import { reportCatalogue } from "../shared/reports.ts";
import { changeLogEntries, deposits, expenseClaims, lifecycleCases, moduleSettings, payRuns, performanceCycles, vacancies, purchaseOrders, reportSchedules, requisitions, restaurantChecks, sales, salesReturns, stockJournals, transferOrders, workItems } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import { available, catalogue } from "../shared/modules.ts";
import { UserError } from "./errors.ts";

export async function settings(db: Db, changing = false) {
  const load = () => db.select().from(moduleSettings).for(changing ? "update" : "share");
  let [row] = await load();
  if (!row) {
    await db.insert(moduleSettings).values({}).onConflictDoNothing();
    [row] = await load();
  }
  return row;
}

// Hold the shared lock until the record operation finishes. Removal takes the exclusive lock.
export async function guard(db: Db, user: SessionUser, table: string) {
  const config = await settings(db);
  if (config.revision !== user.moduleRevision) throw new UserError("Organisation modules changed. Refresh the page.", 409);
  if (!available(config.enabled, table)) throw new UserError("This module is disabled for your organisation.", 403);
}

export async function changeModule(db: Db, user: SessionUser, input: Record<string, unknown>) {
  if (user.role !== "admin") throw new UserError("Only an organisation administrator can manage modules.", 403);
  return applyModule(db, user.tenantId, user.fullName, input);
}

// Only the authenticated platform service supplies a platform policy. Never read it from tenant input.
export async function applyModule(db: Db, tenantId: string, actor: string, input: Record<string, unknown>, policy?: "restrict" | "allow") {
  const mod = catalogue.find(m => m.id === input.id);
  if (!mod || typeof input.enabled !== "boolean" || "tenantId" in input) throw new UserError("Invalid module change.");
  const current = await settings(db, true);
  if (input.revision !== current.revision) throw new UserError("Modules have changed. Refresh before trying again.", 409);
  const enabled = new Set(current.enabled);
  const restricted = new Set(current.restricted);
  const before = restricted.has(mod.id) ? "Restricted" : enabled.has(mod.id) ? "Enabled" : "Disabled";
  if (!policy && restricted.has(mod.id)) throw new UserError("This module is restricted by the platform administrator.", 403);
  if (policy === "restrict") restricted.add(mod.id);
  if (policy === "allow") restricted.delete(mod.id);
  if (restricted.has(mod.id) && input.enabled) throw new UserError("A restricted module cannot be active.");
  const after = restricted.has(mod.id) ? "Restricted" : input.enabled ? "Enabled" : "Disabled";
  if (before === after) return current;
  if (input.enabled) enabled.add(mod.id);
  else enabled.delete(mod.id);
  if (mod.id === "tax" && !input.enabled) {
    const [open] = await db.select({id:stockJournals.id}).from(stockJournals).where(and(eq(stockJournals.kind,"Receipt"),inArray(stockJournals.status,["Draft","Pending"]))).limit(1);
    if (open) throw new UserError("Resolve open receipts before removing Tax management.",409);
  }
  if (mod.id === "inventory" && !input.enabled) {
    const [open] = await db.select({id:stockJournals.id}).from(stockJournals).where(inArray(stockJournals.status,["Draft","Pending"])).limit(1);
    if (open) throw new UserError("Post or cancel open inventory journals before removing Inventory.",409);
  }
  if ((mod.id==="purchases" || mod.id==="tax") && !input.enabled) {
    const [open]=await db.select({id:purchaseOrders.id}).from(purchaseOrders)
      .where(inArray(purchaseOrders.status,["Released","Partial"])).limit(1);
    if(open) throw new UserError("Receive or close open purchase orders before removing "+mod.name+".",409);
  }
  if(!input.enabled && (mod.id==="sales"||mod.id==="tax")){
    const [open]=await db.select({id:sales.id}).from(sales).where(eq(sales.status,"Released")).limit(1);
    if(open) throw new UserError("Post or reopen released sales orders before removing "+mod.name+".",409);
  }
  if(!input.enabled&&(mod.id==="payroll"||mod.id==="finance")){
    const runs=await db.select({status:payRuns.status,journal:payRuns.journal,payment:payRuns.payment}).from(payRuns);
    if(runs.some(r=>["Pending approval","Approved"].includes(r.status)||r.status==="Posted"&&r.journal&&!r.payment))
      throw new UserError("Resolve pending payroll approvals and unpaid Finance batches first.",409);
  }
  if(!input.enabled&&(mod.id==="transfers"||mod.id==="inventory")){
    // Goods sent to a linked organisation stay this organisation's concern until they are received, returned or written off.
    const [open]=await db.select({no:stockJournals.reference}).from(stockJournals).where(and(eq(stockJournals.kind,"Linked dispatch"),eq(stockJournals.comment,"Open"))).limit(1);
    if(open) throw new UserError("Settle linked transfer "+open.no+" before removing "+mod.name+".",409);
  }
  if(!input.enabled&&mod.id==="transfers"){
    const [open]=await db.select({id:transferOrders.id}).from(transferOrders).where(eq(transferOrders.status,"In transit")).limit(1);
    if(open) throw new UserError("Receive, reject or write off transfers in transit before removing Transfers.",409);
  }
  if(!input.enabled&&mod.id==="supplies"){
    const [open]=await db.select({id:requisitions.id}).from(requisitions).where(inArray(requisitions.status,["Submitted","Approved"])).limit(1);
    if(open) throw new UserError("Decide, issue or close open requisitions before removing Department supplies.",409);
  }
  if(!input.enabled&&mod.id==="deposits"){
    const voided=await voidedDocuments(db);
    const held=(await db.select().from(deposits)).filter(d=>depositLeft(d,voided)>0||d.refunds.some(r=>r.status==="Requested"));
    if(held.length) throw new UserError("Apply, refund or reverse the open deposits before removing Deposits.",409);
  }
  if(!input.enabled&&mod.id==="expenses"){
    const [open]=await db.select({id:expenseClaims.id}).from(expenseClaims).where(inArray(expenseClaims.status,["Submitted","Approved"])).limit(1);
    if(open) throw new UserError("Decide and pay open expense claims before removing Expense claims.",409);
  }
  if(!input.enabled&&(mod.id==="sales"||mod.id==="services")){
    const [pending]=await db.select({id:salesReturns.id}).from(salesReturns).where(eq(salesReturns.status,"Requested")).limit(1);
    if(pending&&mod.id==="sales") throw new UserError("Approve or reject pending sales returns before removing Sales.",409);
    const open=await db.select({lines:sales.lines}).from(sales).where(inArray(sales.status,["Quote","Draft","Released"]));
    if(mod.id==="services"&&open.some(s=>s.lines.some(l=>l.service))) throw new UserError("Post or cancel open sales with service lines before removing Services.",409);
  }
  if(!input.enabled&&mod.id==="performance"){
    const [open]=await db.select({name:performanceCycles.name}).from(performanceCycles).where(eq(performanceCycles.status,"Open")).limit(1);
    if(open) throw new UserError("Close the review cycle "+open.name+" before removing Performance.",409);
  }
  if(!input.enabled&&mod.id==="recruitment"){
    const [open]=await db.select({no:vacancies.no}).from(vacancies).where(eq(vacancies.status,"Open")).limit(1);
    if(open) throw new UserError("Close vacancy "+open.no+" before removing Recruitment.",409);
  }
  if(!input.enabled&&mod.id==="lifecycle"){
    const [open]=await db.select({no:lifecycleCases.no}).from(lifecycleCases).where(and(eq(lifecycleCases.kind,"Leaving"),inArray(lifecycleCases.status,["Requested","Open"]))).limit(1);
    if(open) throw new UserError("Finish or cancel "+open.no+" before removing Joining & leaving.",409);
  }
  if(!input.enabled&&mod.id==="restaurant"){
    const [open]=await db.select({id:restaurantChecks.id}).from(restaurantChecks).where(eq(restaurantChecks.status,"Open")).limit(1);
    if(open) throw new UserError("Settle or cancel open checks before removing Restaurant.",409);
  }
  for(const m of catalogue) {
    const missing=m.requires.find(key=>!enabled.has(key));
    if(enabled.has(m.id)&&missing) throw new UserError(m.name+" requires "+catalogue.find(row=>row.id===missing)?.name+".",409);
  }
  if (mod.id === "tasks" && !input.enabled) {
    const [pending] = await db.select({ id: workItems.id }).from(workItems).where(ne(workItems.status, "Closed")).limit(1);
    if (pending) throw new UserError("Close outstanding tasks and inquiries before removing this module.", 409);
  }
  const [next] = await db.update(moduleSettings).set({ enabled: [...enabled], restricted: [...restricted], revision: current.revision + 1 })
    .where(eq(moduleSettings.tenantId, tenantId)).returning();
  if (!input.enabled) {
    // Scheduled reports that read this module stop, and its public links end. Neither comes back by itself.
    const reports = reportCatalogue.filter(r => mod.id === "reports" || r.sources.includes(mod.id)).map(r => r.id);
    if (reports.length) await db.update(reportSchedules).set({ status: "Stopped", reason: mod.name + " was removed", updatedAt: new Date() })
      .where(and(inArray(reportSchedules.report, reports), eq(reportSchedules.status, "Active")));
    await stopSharing(db, mod.id, mod.name, actor);
  }
  await db.insert(changeLogEntries).values({
    tableId: "modules", recordId: next.tenantId, recordKey: mod.name, field: mod.id, type: "Modify",
    oldValue: before, newValue: after, userName: actor,
  });
  return next;
}
