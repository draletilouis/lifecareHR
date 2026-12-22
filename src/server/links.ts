import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gte, inArray, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, enterpriseAccess, orgLinks, tenants, users } from "../db/schema.ts";
import { asTenant } from "../db/tenancy.ts";
import { areaName, areas, isArea, type Area } from "../shared/enterprise.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { sameRevision, text, validId, type Input } from "./input.ts";
import { guard, settings } from "./modules.ts";

export type Link = typeof orgLinks.$inferSelect;
/** A step in one organisation inside the caller's transaction. */
export type Step = <T>(tenantId: string, fn: (tx: Db) => Promise<T>) => Promise<T>;
const codeHash = (code: string) => createHash("sha256").update(code.replace(/[^0-9a-z]/gi, "").toLowerCase()).digest("hex");
const OFFER_DAYS = 7;

/** Runs fn as the platform, which can read links. Tenant rows are only reachable through a step that names one organisation. */
export const spanning = <T>(db: Db, fn: (tx: Db, step: Step) => Promise<T>) =>
  db.transaction(async raw => { const tx = raw as unknown as Db; return fn(tx, (id, work) => asTenant(tx, id, work)); });

/** Whether an organisation has Linked organisations on, and has kept it on since a moment. Adding it again does not bring old links back. */
async function keptOn(t: Db, since: Date) {
  if (!(await settings(t)).enabled.includes("enterprise")) return false;
  const [removed] = await t.select({ id: changeLogEntries.id }).from(changeLogEntries).where(and(eq(changeLogEntries.tableId, "modules"), eq(changeLogEntries.field, "enterprise"),
    ne(changeLogEntries.newValue, "Enabled"), gte(changeLogEntries.createdAt, since))).limit(1);
  return !removed;
}

/** Why a link cannot be used right now, or "" when it can. Both modules stay locked until the transaction ends. */
export async function linkProblem(tx: Db, step: Step, link: Link): Promise<string> {
  if (link.status !== "Active" || !link.holder || !link.acceptedAt) return link.status === "Ended" ? "This link has ended." : "This link was not accepted.";
  const sides = await tx.select({ id: tenants.id, name: tenants.name, status: tenants.status }).from(tenants).where(inArray(tenants.id, [link.member, link.holder])).for("share");
  for (const side of sides) if (side.status !== "active") return side.name + " is suspended.";
  for (const side of sides) {
    if (!await step(side.id, t => keptOn(t, link.acceptedAt!))) return side.name + " removed Linked organisations, which ended this link.";
  }
  return "";
}

/** The link, locked against being ended until this transaction finishes, or a refusal. Checked on every read and action. */
export async function useLink(tx: Db, step: Step, id: unknown, me: string, area?: Area): Promise<{ link: Link; other: string }> {
  const [link] = validId(id) ? await tx.select().from(orgLinks).where(and(eq(orgLinks.id, id), or(eq(orgLinks.member, me), eq(orgLinks.holder, me)))).for("share") : [];
  if (!link) throw new UserError("This link is not available to you.", 404);
  const problem = await linkProblem(tx, step, link);
  if (problem) throw new UserError(problem, 403);
  if (area && !link.grants.includes(area)) throw new UserError(areaName(area) + " is not shared on this link.", 403);
  return { link, other: link.member === me ? link.holder! : link.member };
}

/** What this person may do with one held link: administrators view, and everyone needs "operate" to act in it. */
export async function levelOf(t: Db, user: SessionUser, linkId: string) {
  const [row] = await t.select({ level: enterpriseAccess.level }).from(enterpriseAccess).where(and(eq(enterpriseAccess.userId, user.id), eq(enterpriseAccess.linkId, linkId)));
  return row?.level ?? (user.role === "admin" ? "view" : "");
}

export async function logIn(step: Step, tenantId: string, actor: string, link: { id: string }, key: string, field: string, from: string, to: string) {
  await step(tenantId, t => t.insert(changeLogEntries).values({ tableId: "enterprise", recordId: link.id, recordKey: key, field, oldValue: from, newValue: to, type: "Action", userName: actor }));
}
const nameOf = async (tx: Db, id: string) => (await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, id)))[0]?.name ?? "";
const list = (grants: string[]) => grants.map(areaName).join(", ") || "Nothing";
function chosen(v: unknown) {
  if (!Array.isArray(v) || v.some(a => !isArea(a))) throw new UserError("Choose what to share.");
  return areas.map(a => a.id).filter(id => v.includes(id)) as string[];
}

export async function readLinks(db: Db, user: SessionUser) {
  return spanning(db, async (tx, step) => {
    const mine = await step(user.tenantId, async t => {
      await guard(t, user, "enterprise");
      return { access: await t.select().from(enterpriseAccess), people: user.role === "admin" ? await t.select({ id: users.id, name: users.fullName }).from(users).where(eq(users.blocked, false)).orderBy(users.fullName) : [] };
    });
    const admin = user.role === "admin", today = kampalaToday();
    const rows = await tx.select().from(orgLinks).where(or(eq(orgLinks.member, user.tenantId), eq(orgLinks.holder, user.tenantId))).orderBy(desc(orgLinks.updatedAt));
    const links = [];
    for (const { codeHash: _, ...link } of rows) {
      const given = link.member === user.tenantId;
      const level = given ? "" : mine.access.find(a => a.userId === user.id && a.linkId === link.id)?.level ?? (admin ? "view" : "");
      if (!admin && !level) continue;
      const problem = link.status === "Active" ? await linkProblem(tx, step, { ...link, codeHash: "" }) : "";
      const state = problem ? "Paused" : link.status === "Offered" && link.expiresOn < today ? "Expired" : link.status;
      const other = given ? link.holder : link.member;
      // The organisation that shares sees who on the other side can look, by name only.
      const people = !admin || state !== "Active" ? [] : given ? await step(link.holder!, async t => {
        const levels = await t.select().from(enterpriseAccess).where(eq(enterpriseAccess.linkId, link.id));
        const staff = await t.select({ id: users.id, name: users.fullName, role: users.role }).from(users).where(eq(users.blocked, false));
        return staff.flatMap(p => { const level = levels.find(l => l.userId === p.id)?.level ?? (p.role === "admin" ? "view" : ""); return level ? [{ id: "", name: p.name, level }] : []; });
      }) : mine.access.filter(a => a.linkId === link.id).map(a => ({ id: a.userId, name: mine.people.find(p => p.id === a.userId)?.name ?? "Blocked user", level: a.level }));
      links.push({ id: link.id, given, name: other ? await nameOf(tx, other) : "", state, problem: problem || link.reason, grants: state === "Active" || given ? link.grants : [], level: state === "Active" ? level : "",
        since: link.acceptedAt, expiresOn: link.expiresOn, revision: link.revision, people });
    }
    return { admin, links, people: mine.people };
  });
}

/** Offers, joins, changes and ends links. Every change is written to both organisations' change logs. */
export async function updateLinks(db: Db, user: SessionUser, input: Input): Promise<{ id: string; code?: string }> {
  return spanning(db, async (tx, step) => {
    await step(user.tenantId, t => guard(t, user, "enterprise"));
    if (user.role !== "admin") throw new UserError("Only an administrator manages linked organisations.", 403);
    const action = text(input.action, 20), actor = user.fullName, now = new Date();
    if (action === "Offer") {
      const grants = chosen(input.grants), code = randomBytes(16).toString("hex").match(/.{4}/g)!.join("-");
      if (!grants.length) throw new UserError("Choose at least one thing to share.");
      const expiresOn = new Date(Date.parse(kampalaToday()) + OFFER_DAYS * 86_400_000).toISOString().slice(0, 10);
      const [link] = await tx.insert(orgLinks).values({ member: user.tenantId, codeHash: codeHash(code), grants, expiresOn, offeredBy: actor }).returning();
      await logIn(step, user.tenantId, actor, link, "New link", action, "", list(grants));
      return { id: link.id, code };
    }
    if (action === "Join") {
      const [link] = await tx.select().from(orgLinks).where(eq(orgLinks.codeHash, codeHash(text(input.code, 80)))).for("update");
      if (!link || link.status !== "Offered" || link.expiresOn < kampalaToday()) throw new UserError("This code is not valid. Ask for a new one.", 404);
      if (link.member === user.tenantId) throw new UserError("This is your own code. Give it to the other organisation.");
      const [other] = await tx.select().from(tenants).where(eq(tenants.id, link.member));
      if (other.status !== "active" || !await step(other.id, t => keptOn(t, link.createdAt))) throw new UserError("This code is not valid. Ask for a new one.", 404);
      const [open] = await tx.select({ id: orgLinks.id }).from(orgLinks).where(and(eq(orgLinks.member, link.member), eq(orgLinks.holder, user.tenantId), eq(orgLinks.status, "Active")));
      if (open) throw new UserError("You already have a link with " + other.name + ". End it before accepting a new one.", 409);
      await tx.update(orgLinks).set({ holder: user.tenantId, status: "Active", acceptedBy: actor, acceptedAt: sql`now()`, revision: link.revision + 1, updatedAt: now }).where(eq(orgLinks.id, link.id));
      await logIn(step, user.tenantId, actor, link, other.name, action, "", list(link.grants));
      await logIn(step, link.member, actor + " (" + user.tenantName + ")", link, user.tenantName, "Accepted", "", list(link.grants));
      return { id: link.id };
    }
    const [link] = validId(input.id) ? await tx.select().from(orgLinks).where(and(eq(orgLinks.id, input.id), or(eq(orgLinks.member, user.tenantId), eq(orgLinks.holder, user.tenantId)))).for("update") : [];
    if (!link) throw new UserError("Link not found.", 404);
    const given = link.member === user.tenantId, other = given ? link.holder : link.member, otherName = other ? await nameOf(tx, other) : "New link";
    const both = async (field: string, from: string, to: string) => {
      await logIn(step, user.tenantId, actor, link, otherName, field, from, to);
      if (other) await logIn(step, other, actor + " (" + user.tenantName + ")", link, user.tenantName, field, from, to);
    };
    if (action === "Access") {
      if (given || link.status !== "Active") throw new UserError("Choose a link you hold.", 409);
      const level = text(input.level, 10, false);
      if (level && level !== "view" && level !== "operate") throw new UserError("Choose what this person can do.");
      await step(user.tenantId, async t => {
        const [person] = validId(input.userId) ? await t.select().from(users).where(eq(users.id, input.userId)) : [];
        if (!person || person.blocked) throw new UserError("Choose an active user.");
        const where = and(eq(enterpriseAccess.userId, person.id), eq(enterpriseAccess.linkId, link.id));
        const [old] = await t.select().from(enterpriseAccess).where(where);
        if (!level) await t.delete(enterpriseAccess).where(where);
        else await t.insert(enterpriseAccess).values({ userId: person.id, linkId: link.id, level, grantedBy: actor })
          .onConflictDoUpdate({ target: [enterpriseAccess.tenantId, enterpriseAccess.userId, enterpriseAccess.linkId], set: { level, grantedBy: actor, updatedAt: now } });
        await t.insert(changeLogEntries).values({ tableId: "enterprise", recordId: link.id, recordKey: otherName, field: "Access: " + person.fullName, oldValue: old?.level ?? "", newValue: level || "None", type: "Action", userName: actor });
      });
      return { id: link.id };
    }
    sameRevision(link, input);
    if (action === "Grants") {
      if (!given) throw new UserError("Only the organisation that shares can change what is shared.", 403);
      if (!["Offered", "Active"].includes(link.status)) throw new UserError("This link has ended.", 409);
      const grants = chosen(input.grants);
      if (!grants.length) throw new UserError("End the link to stop sharing everything.");
      await tx.update(orgLinks).set({ grants, revision: link.revision + 1, updatedAt: now }).where(eq(orgLinks.id, link.id));
      await both("Shared areas", list(link.grants), list(grants));
      return { id: link.id };
    }
    if (action === "End") {
      if (!["Offered", "Active"].includes(link.status)) throw new UserError("This link has already ended.", 409);
      const reason = text(input.reason, 250);
      await tx.update(orgLinks).set({ status: "Ended", endedBy: actor + " (" + user.tenantName + ")", reason, revision: link.revision + 1, updatedAt: now }).where(eq(orgLinks.id, link.id));
      await both("Ended", link.status, "Ended · " + reason);
      return { id: link.id };
    }
    throw new UserError("Unknown link action.");
  });
}
