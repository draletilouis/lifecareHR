import "server-only";
import { eq } from "drizzle-orm";
import { getDb, withTenant } from "@/db/client";
import { tenants } from "@/db/schema";
import { deliver, mailer } from "./communications";
import { heartbeat, recordFault } from "./platformOps";
import { runDue } from "./reports";

/** One pass over every active organisation: scheduled reports first, then the emails they and people queued. */
export async function sweep() {
  const active = await (await getDb()).select({ id: tenants.id, name: tenants.name }).from(tenants).where(eq(tenants.status, "active"));
  await heartbeat(await getDb());
  const send = mailer();
  for (const t of active) {
    // One organisation's problem must not hold up the others.
    try {
      await withTenant(t.id, tx => runDue(tx, t));
      await deliver(fn => withTenant(t.id, fn), send);
    } catch (e) { void recordFault(await getDb(), e, "background work"); console.error("Background work failed for organisation", t.id, e); }
  }
}

const g = globalThis as unknown as { __leforiJobs?: ReturnType<typeof setInterval> };
export function startJobs() {
  if (g.__leforiJobs) return;
  let busy = false;
  g.__leforiJobs = setInterval(() => {
    if (busy) return;
    busy = true;
    sweep().catch(e => console.error("Background work failed", e)).finally(() => { busy = false; });
  }, 60_000);
  g.__leforiJobs.unref();
}
