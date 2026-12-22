import { asc, eq, sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { tenants } from "./schema.ts";

export type Tenant = typeof tenants.$inferSelect;

/** The database role tenant work runs as. It owns no table, so row-level security always applies to it. */
export const APP_ROLE = "lefori_app";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Runs fn in one transaction that can reach only the given tenant's rows. Postgres enforces it: the transaction
 * switches to the application role and row-level security filters every read and refuses any write for another
 * tenant. New rows get this tenant automatically.
 */
export async function inTenant<T>(db: Db, tenantId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  if (!UUID.test(tenantId)) throw new Error("A tenant is required.");
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`);
    await tx.execute(sql.raw(`set local role ${APP_ROLE}`));
    return fn(tx);
  });
}

/**
 * One tenant's step inside a larger transaction that spans organisations by agreement. Row-level security applies
 * exactly as in inTenant, and afterwards the transaction can reach no tenant until the next step names one.
 */
export async function asTenant<T>(tx: Db, tenantId: string, fn: (tx: Db) => Promise<T>): Promise<T> {
  return tx.transaction(async (raw) => {
    const step = raw as unknown as Db;
    const result = await inTenant(step, tenantId, fn);
    await step.execute(sql`set local role none`);
    await step.execute(sql`select set_config('app.tenant_id', '', true)`);
    return result;
  });
}

export function normalizeHost(host: string | null | undefined): string {
  return (host ?? "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/**
 * Finds the tenant a web address belongs to, in this order: a tenant's own domain; <slug>.<platform domain>
 * (or <slug>.localhost when developing); the DEFAULT_TENANT slug; and finally the only tenant, while there is
 * just one, so a single-tenant installation keeps working at any address.
 */
export async function tenantForHost(
  db: Db,
  rawHost: string | null | undefined,
  opts: { platformDomain?: string; defaultSlug?: string } = {},
): Promise<Tenant | null> {
  const host = normalizeHost(rawHost);
  if (host) {
    const [byDomain] = await db.select().from(tenants).where(eq(tenants.domain, host));
    if (byDomain) return byDomain;
    for (const base of [normalizeHost(opts.platformDomain), "localhost"]) {
      if (!base || !host.endsWith(`.${base}`)) continue;
      const slug = host.slice(0, -(base.length + 1));
      if (!slug || slug.includes(".")) continue;
      const [bySlug] = await db.select().from(tenants).where(eq(tenants.slug, slug));
      if (bySlug) return bySlug;
    }
  }
  if (opts.defaultSlug) {
    const [byDefault] = await db.select().from(tenants).where(eq(tenants.slug, opts.defaultSlug));
    if (byDefault) return byDefault;
  }
  const two = await db.select().from(tenants).orderBy(asc(tenants.createdAt)).limit(2);
  return two.length === 1 ? two[0] : null;
}

/** The shared entry point never falls back to the default organisation. */
export async function activeOrganisation(db: Db, code: string): Promise<Tenant | null> {
  const slug = code.trim().toLowerCase();
  if (!slug || slug.length > 40) return null;
  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, slug));
  return tenant?.status === "active" ? tenant : null;
}

/** Creates a tenant if its slug is not taken yet, and returns it. */
export async function ensureTenant(db: Db, t: { slug: string; name: string; domain?: string | null }): Promise<Tenant> {
  const [found] = await db.select().from(tenants).where(eq(tenants.slug, t.slug));
  if (found) return found;
  const [made] = await db.insert(tenants).values({ slug: t.slug, name: t.name, domain: t.domain ?? null }).returning();
  return made;
}
