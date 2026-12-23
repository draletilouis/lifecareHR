import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getBackgroundDb, type Db } from "@/db/client";
import { inTenant } from "@/db/tenancy";
import { messages, reportSchedules, tenants } from "@/db/schema";
import { deliver, mailer } from "./communications";
import { heartbeat, recordFault } from "./platformOps";
import { runDue } from "./reports";
import { clock } from "./jobClock";

/** Future reports, delayed email retries and interrupted sends all need a clock. */
async function pending(tx: Db, tenantId: string) {
  const reports = await tx.select({ id: reportSchedules.id }).from(reportSchedules)
    .where(and(eq(reportSchedules.tenantId, tenantId), eq(reportSchedules.status, "Active"))).limit(1);
  if (reports.length) return true;
  const mail = await tx.select({ id: messages.id }).from(messages)
    .where(and(eq(messages.tenantId, tenantId), inArray(messages.status, ["Queued", "Sending"]))).limit(1);
  return mail.length > 0;
}

export async function sweep() {
  const db = await getBackgroundDb();
  const active = await db.select({ id: tenants.id, name: tenants.name }).from(tenants).where(eq(tenants.status, "active"));
  const send = mailer();
  let keepRunning = false;
  for (const t of active) {
    try {
      await inTenant(db, t.id, tx => runDue(tx, t));
      await deliver(fn => inTenant(db, t.id, fn), send);
      if (!keepRunning) keepRunning = await inTenant(db, t.id, tx => pending(tx, t.id));
    } catch (e) {
      keepRunning = true;
      void recordFault(db, e, "background work").catch(() => console.error("Cannot record background fault"));
      console.error("Background work failed for organisation", t.id, e);
    }
  }
  await heartbeat(db, !keepRunning);
  return keepRunning;
}

const g = globalThis as unknown as { __leforiJobs?: ReturnType<typeof setInterval> };
export function startJobs() {
  if (g.__leforiJobs) return;
  g.__leforiJobs = setInterval(() => {
    clock.tick(sweep).catch(e => console.error("Background work failed", e));
  }, 60_000);
  g.__leforiJobs.unref();
}
