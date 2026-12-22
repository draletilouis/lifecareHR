import "server-only";
import { settings } from "./modules";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb, usesSampleDatabase, withTenant } from "@/db/client";
import { employees, enterpriseAccess, sessions, users } from "@/db/schema";
import { activeOrganisation, normalizeHost, tenantForHost, type Tenant } from "@/db/tenancy";
import type { RoleId, SessionUser } from "@/shared/meta";
import { hashPassword, hashToken, newSessionToken, passwordProblem, verifyPassword } from "./password";
import { UserError } from "./errors";

export const SESSION_COOKIE = "lc_session";
const ABSOLUTE_MS = 12 * 3600_000; // a session never lasts longer than a working shift
const IDLE_MS = 60 * 60_000; // signed out after an hour without activity (shared hospital computers)
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

const GENERIC = "The email or password is not correct.";

export const sharedSignIn = cache(async () => {
  const h = await headers();
  const host = normalizeHost(h.get("x-forwarded-host") ?? h.get("host"));
  return host === "saas.lefori.com" || (usesSampleDatabase() && host === "saas.localhost");
});

/**
 * The organisation this web address belongs to, or null when there is none or it is suspended. The cookie of a
 * session is only ever looked up inside this tenant, so a session can never be used at another tenant's address.
 */
export const currentTenant = cache(async (): Promise<Tenant | null> => {
  const h = await headers();
  if (await sharedSignIn()) {
    // The entire cookie, including its routing prefix, must match a stored session hash.
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    const split = token?.lastIndexOf(".") ?? -1;
    return token && split > 0 ? activeOrganisation(await getDb(), token.slice(0, split)) : null;
  }
  const t = await tenantForHost(await getDb(), h.get("x-forwarded-host") ?? h.get("host"), {
    platformDomain: process.env.PLATFORM_DOMAIN,
    // The local sample database opens Life Care Hospital at plain localhost; nile.localhost opens Nile Clinic.
    defaultSlug: process.env.DEFAULT_TENANT || (usesSampleDatabase() ? "lifecare" : undefined),
  });
  return t?.status === "active" ? t : null;
});

/** The signed-in user, or null. Also slides the idle timeout forward. */
export async function currentUser(touch = true): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const tenant = await currentTenant();
  if (!tenant) return null;
  const now = new Date();
  return withTenant(tenant.id, async (db) => {
    const [row] = await db
      .select({
        sessionId: sessions.id,
        lastSeenAt: sessions.lastSeenAt,
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        payrollRole: users.payrollRole,
        financeRole: users.financeRole,
        inventoryRole: users.inventoryRole,
        employeeNo: users.employeeNo,
        blocked: users.blocked,
        departmentCode: employees.departmentCode,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(employees, and(eq(employees.no, users.employeeNo), sql`${users.employeeNo} <> ''`))
      .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)));
    if (!row || row.blocked) return null;
    if (now.getTime() - row.lastSeenAt.getTime() > IDLE_MS) {
      await db.delete(sessions).where(eq(sessions.id, row.sessionId));
      return null;
    }
    if (touch && now.getTime() - row.lastSeenAt.getTime() > 60_000) {
      await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.sessionId));
    }
    const config = await settings(db);
    const [linked] = config.enabled.includes("enterprise") ? await db.select({ id: enterpriseAccess.id }).from(enterpriseAccess).where(eq(enterpriseAccess.userId, row.id)).limit(1) : [];
    return {
      enterprise: !!linked,
      modules: config.enabled,
      moduleRevision: config.revision,
      restrictedModules: config.restricted,
      id: row.id,
      tenantId: tenant.id,
      tenantName: tenant.name,
      email: row.email,
      fullName: row.fullName,
      role: row.role as RoleId,
      payrollRole: row.payrollRole,
      financeRole: row.financeRole,
      inventoryRole: row.inventoryRole,
      employeeNo: row.employeeNo || null,
      departmentCode: row.departmentCode || null,
    };
  });
}

export async function requireUser(touch = true): Promise<SessionUser> {
  const u = await currentUser(touch);
  if (!u) throw new UserError("Your session has ended. Sign in again.", 401);
  return u;
}

export async function signIn(emailRaw: string, password: string, organisation = "") {
  const shared = await sharedSignIn();
  const tenant = shared ? await activeOrganisation(await getDb(), organisation) : await currentTenant();
  const invalid = shared ? "Check your organisation code, email and password." : GENERIC;
  if (!tenant && shared) {
    await verifyPassword(password, "");
    throw new UserError(invalid, 401);
  }
  if (!tenant) throw new UserError("No organisation uses this web address. Check the address you were given.", 404);
  const email = emailRaw.trim().toLowerCase();
  const now = new Date();
  // A failed attempt is recorded before the error is raised, so the count survives the refusal.
  const outcome = await withTenant(tenant.id, async (db): Promise<UserError | string> => {
    const [u] = await db.select().from(users).where(eq(users.email, email));
    if (u?.lockedUntil && u.lockedUntil > now) {
      await verifyPassword(password, ""); // same timing as a real attempt
      return new UserError("Too many failed attempts. Try again in 15 minutes or ask an administrator.", 429);
    }
    const ok = await verifyPassword(password, u?.passwordHash ?? "");
    if (!u || !ok || u.blocked) {
      if (u && !ok) {
        const failed = u.failedAttempts + 1;
        await db
          .update(users)
          .set({ failedAttempts: failed >= MAX_FAILED ? 0 : failed, lockedUntil: failed >= MAX_FAILED ? new Date(now.getTime() + LOCK_MS) : null })
          .where(eq(users.id, u.id));
      }
      return new UserError(u?.blocked && ok ? "Your account is blocked. Contact an administrator." : invalid, 401);
    }
    const token = (shared ? tenant.slug + "." : "") + newSessionToken();
    await db.update(users).set({ failedAttempts: 0, lockedUntil: null, lastSignInAt: now }).where(eq(users.id, u.id));
    await db.insert(sessions).values({ tokenHash: hashToken(token), userId: u.id, expiresAt: new Date(now.getTime() + ABSOLUTE_MS) });
    return token;
  });
  if (outcome instanceof UserError) throw outcome;
  (await cookies()).set(SESSION_COOKIE, outcome, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ABSOLUTE_MS / 1000,
  });
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const tenant = await currentTenant();
  if (token && tenant) {
    await withTenant(tenant.id, (db) => db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))));
  }
  jar.delete(SESSION_COOKIE);
}

/** Sets a new password for a user of the given tenant and signs them out everywhere else. */
export async function setPassword(tenantId: string, userId: string, password: string, keepCurrentSession: boolean) {
  const problem = passwordProblem(password);
  if (problem) throw new UserError(problem, 400, "password");
  const hash = await hashPassword(password);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await withTenant(tenantId, async (tx) => {
    const res = await tx.update(users).set({ passwordHash: hash, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() }).where(eq(users.id, userId)).returning({ id: users.id });
    if (!res.length) throw new UserError("The user does not exist.", 404);
    const keep = keepCurrentSession && token ? hashToken(token) : "";
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), sql`${sessions.tokenHash} <> ${keep}`));
  });
}

export async function changeOwnPassword(user: SessionUser, current: string, next: string) {
  const [u] = await withTenant(user.tenantId, (db) => db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id)));
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new UserError("Your current password is not correct.", 400, "current");
  await setPassword(user.tenantId, user.id, next, true);
}
