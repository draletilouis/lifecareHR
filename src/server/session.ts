import "server-only";
import { cookies } from "next/headers";
import { and, eq, gt, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { employees, sessions, users } from "@/db/schema";
import type { RoleId, SessionUser } from "@/shared/meta";
import { hashPassword, hashToken, newSessionToken, passwordProblem, verifyPassword } from "./password";
import { UserError } from "./errors";

export const SESSION_COOKIE = "lc_session";
const ABSOLUTE_MS = 12 * 3600_000; // a session never lasts longer than a working shift
const IDLE_MS = 60 * 60_000; // signed out after an hour without activity (shared hospital computers)
const MAX_FAILED = 5;
const LOCK_MS = 15 * 60_000;

const GENERIC = "The email or password is not correct.";

/** The signed-in user, or null. Also slides the idle timeout forward. */
export async function currentUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const now = new Date();
  const [row] = await db
    .select({
      sessionId: sessions.id,
      lastSeenAt: sessions.lastSeenAt,
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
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
  if (now.getTime() - row.lastSeenAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.sessionId));
  }
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role as RoleId,
    employeeNo: row.employeeNo || null,
    departmentCode: row.departmentCode || null,
  };
}

export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw new UserError("Your session has ended. Sign in again.", 401);
  return u;
}

export async function signIn(emailRaw: string, password: string) {
  const email = emailRaw.trim().toLowerCase();
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.email, email));
  const now = new Date();
  if (u?.lockedUntil && u.lockedUntil > now) {
    await verifyPassword(password, ""); // same timing as a real attempt
    throw new UserError("Too many failed attempts. Try again in 15 minutes or ask an administrator.", 429);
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
    throw new UserError(u?.blocked && ok ? "Your account is blocked. Contact an administrator." : GENERIC, 401);
  }
  const token = newSessionToken();
  await db.transaction(async (tx) => {
    await tx.update(users).set({ failedAttempts: 0, lockedUntil: null, lastSignInAt: now }).where(eq(users.id, u.id));
    await tx.insert(sessions).values({ tokenHash: hashToken(token), userId: u.id, expiresAt: new Date(now.getTime() + ABSOLUTE_MS) });
  });
  (await cookies()).set(SESSION_COOKIE, token, {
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
  if (token) {
    const db = await getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }
  jar.delete(SESSION_COOKIE);
}

/** Sets a new password and signs the user out everywhere else. */
export async function setPassword(userId: string, password: string, keepCurrentSession: boolean) {
  const problem = passwordProblem(password);
  if (problem) throw new UserError(problem, 400, "password");
  const db = await getDb();
  const hash = await hashPassword(password);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await db.transaction(async (tx) => {
    const res = await tx.update(users).set({ passwordHash: hash, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() }).where(eq(users.id, userId)).returning({ id: users.id });
    if (!res.length) throw new UserError("The user does not exist.", 404);
    const keep = keepCurrentSession && token ? hashToken(token) : "";
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), sql`${sessions.tokenHash} <> ${keep}`));
  });
}

export async function changeOwnPassword(user: SessionUser, current: string, next: string) {
  const db = await getDb();
  const [u] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!u || !(await verifyPassword(current, u.passwordHash))) throw new UserError("Your current password is not correct.", 400, "current");
  await setPassword(user.id, next, true);
}

export async function revokeSessions(userId: string) {
  const db = await getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
