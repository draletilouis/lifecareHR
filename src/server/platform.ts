import { and, asc, desc, eq, gt, inArray, lt, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, moduleSettings, platformAdmins, platformSessions, sessions, tenants } from "../db/schema.ts";
import { asTenant, inTenant } from "../db/tenancy.ts";
import { seedTenant } from "../db/seed.ts";
import { hashToken, newSessionToken, passwordProblem, verifyPassword } from "./password.ts";
import { UserError } from "./errors.ts";
import { defaultModules } from "../shared/modules.ts";
import { applyModule } from "./modules.ts";

const idle = 30 * 60_000;
export const lifetime = 8 * 3600;
export const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function loginPlatform(db: Db, email: string, password: string) {
  const token = newSessionToken();
  const accepted = await db.transaction(async tx => {
    const [admin] = await tx.select().from(platformAdmins).where(eq(platformAdmins.email,email.trim().toLowerCase())).for("update");
    const now = Date.now();
    const ok = await verifyPassword(password, admin?.passwordHash ?? "");
    if (!admin || admin.disabled || (admin.lockedUntil && admin.lockedUntil.getTime() > now)) return false;
    if (!ok) {
      const attempts = admin.failed + 1;
      await tx.update(platformAdmins).set({
        failed: attempts >= 5 ? 0 : attempts,
        lockedUntil: attempts >= 5 ? new Date(now + 15 * 60_000) : null,
      }).where(eq(platformAdmins.id,admin.id));
      return false;
    }
    await tx.update(platformAdmins).set({failed:0, lockedUntil:null}).where(eq(platformAdmins.id,admin.id));
    await tx.delete(platformSessions).where(or(lt(platformSessions.expiresAt,new Date(now)),lt(platformSessions.lastSeenAt,new Date(now-idle))));
    await tx.insert(platformSessions).values({tokenHash:hashToken(token),adminId:admin.id,expiresAt:new Date(now + lifetime * 1000)});
    return true;
  });
  if (!accepted) throw new UserError("Sign-in failed. Check your platform credentials or try again in 15 minutes.",401);
  return token;
}

export async function logoutPlatform(db: Db, token: string) {
  await db.delete(platformSessions).where(eq(platformSessions.tokenHash,hashToken(token)));
}

export async function platformAccount(db: Db, token: string) {
  if (!token) return null;
  const [session] = await db.update(platformSessions).set({lastSeenAt:new Date()}).where(and(
    eq(platformSessions.tokenHash,hashToken(token)), gt(platformSessions.expiresAt,new Date()),
    gt(platformSessions.lastSeenAt,new Date(Date.now()-idle)),
  )).returning({adminId:platformSessions.adminId});
  if (!session) return null;
  const [admin] = await db.select({id:platformAdmins.id,email:platformAdmins.email,role:platformAdmins.role,disabled:platformAdmins.disabled}).from(platformAdmins).where(eq(platformAdmins.id,session.adminId));
  return admin && !admin.disabled ? admin : null;
}

/** The signed-in platform account. Monitors read; only owners change anything. */
export async function operator(db: Db, token: string, write = false) {
  const account = await platformAccount(db,token);
  if (!account) throw new UserError("Sign in to platform administration.",401);
  if (write && account.role !== "owner") throw new UserError("Your platform account can only view.",403);
  return account;
}

export async function directory(db: Db, token: string) {
  const account = await operator(db,token);
  const rows = await db.select({
    id:tenants.id, name:tenants.name, slug:tenants.slug, domain:tenants.domain, status:tenants.status,
    revision:moduleSettings.revision, enabled:moduleSettings.enabled, restricted:moduleSettings.restricted,
  }).from(tenants).leftJoin(moduleSettings,eq(tenants.id,moduleSettings.tenantId)).orderBy(asc(tenants.name));
  return {
    email:account.email, owner:account.role === "owner",
    organisations:rows.map(r => ({...r, revision:r.revision ?? 0, enabled:r.enabled ?? defaultModules, restricted:r.restricted ?? []})),
  };
}

export async function recentChanges(db: Db, token: string, id:string) {
  await operator(db,token);
  if (!validId(id)) throw new UserError("Choose an organisation.");
  const log = changeLogEntries;
  return inTenant(db,id,tx => tx.select({
    id:log.id, name:log.recordKey, field:log.field, before:log.oldValue, after:log.newValue,
    actor:log.userName, date:log.createdAt,
  }).from(log).where(inArray(log.tableId,["modules","organisation"])).orderBy(desc(log.createdAt)).limit(20));
}

const validId = (id:string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const value = (s:unknown) => typeof s === "string" ? s.trim() : "";

/** Creates an organisation with its first administrator, inside the caller's transaction. */
export async function provision(tx: Db, actor: string, input: Record<string,unknown>) {
  const name = value(input.name), slug = value(input.slug).toLowerCase(), email = value(input.email).toLowerCase();
  if (!name || name.length > 120) throw new UserError("Enter an organisation name of up to 120 characters.");
  const password = typeof input.password === "string" ? input.password : "";
  const domain = value(input.domain).toLowerCase() || null;
  if (!slugPattern.test(slug)) throw new UserError("Use a short name of up to 40 letters, digits or internal hyphens.");
  if (domain && (domain.length > 120 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ||
    ["localhost",process.env.PLATFORM_DOMAIN?.toLowerCase()].some(base => base && (domain === base || domain.endsWith("."+base))))) {
    throw new UserError("Use a separate custom domain or leave the domain blank.");
  }
  if (!emailPattern.test(email) || email.length > 120) throw new UserError("Enter a valid administrator email.");
  const problem = passwordProblem(password);
  if (problem) throw new UserError(problem);
  const [created] = await tx.insert(tenants).values({slug,name,domain}).onConflictDoNothing().returning();
  if (!created) throw new UserError("The short name or domain is already in use.",409);
  await asTenant(tx,created.id,async scoped => {
    await seedTenant(scoped,{admin:{email,password}});
    await scoped.insert(moduleSettings).values({});
    await scoped.insert(changeLogEntries).values({tableId:"organisation", recordId:created.id,recordKey:slug,
      type:"Insert", field:"Created",newValue:name,userName:actor});
  });
  return created.id;
}

export async function manageOrganisation(db: Db, token: string, input: Record<string,unknown>) {
  return db.transaction(async raw => {
    const tx = raw as unknown as Db;
    const account = await operator(tx,token,true);
    const actor = "Platform: " + account.email;
    const action = input.action;
    const name = value(input.name);
    if (action === "rename" && (!name || name.length > 120)) throw new UserError("Enter an organisation name of up to 120 characters.");
    if (action === "create") return {id:await provision(tx,actor,input)};

    const id = value(input.tenantId);
    if (!validId(id)) throw new UserError("Choose an organisation.");
    const [org] = await tx.select().from(tenants).where(eq(tenants.id,id)).for("update");
    if (!org) throw new UserError("Organisation not found.",404);
    if (action === "module") {
      const {mode} = input;
      if (mode !== "enable" && mode !== "restrict" && mode !== "release") throw new UserError("Choose a module action.");
      await inTenant(tx,id,async scoped => {
        if (mode === "release") {
          const [config] = await scoped.select().from(moduleSettings).for("update");
          if (!config?.restricted.includes(value(input.id))) throw new UserError("This module is not restricted.",409);
        }
        await applyModule(scoped,id,actor,{id:input.id,enabled:mode === "enable",revision:input.revision},mode === "restrict" ? "restrict" : "allow");
      });
      return {id};
    }
    if (action !== "rename" && action !== "suspend" && action !== "resume") throw new UserError("Unknown organisation action.");
    const field = action === "rename" ? "name" : "status";
    const next = action === "rename" ? name : action === "suspend" ? "suspended" : "active";
    if (org[field] !== input.previous || org[field] === next) throw new UserError("Check the current organisation details and refresh.",409);
    await tx.update(tenants).set({[field]:next,updatedAt:new Date()}).where(eq(tenants.id,id));
    await inTenant(tx,id,async scoped => {
      if (action === "suspend") await scoped.delete(sessions);
      await scoped.insert(changeLogEntries).values({tableId:"organisation",recordId:id,recordKey:org.slug,
        field,type:"Modify",oldValue:org[field],newValue:next,userName:actor});
    });
    return {id};
  });
}
