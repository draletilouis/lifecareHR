import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq, gte, max, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { agents, attachments, billingEvents, changeLogEntries, commissions, consignments, employees, messages, moduleSettings, orgLinks, plans, platformAdmins, platformAudit, platformErrors,
  platformPayments, platformSessions, platformState, registrations, stockItems, stockSetup, subscriptions, supportImports, tenants, users } from "../db/schema.ts";
import { asTenant } from "../db/tenancy.ts";
import type { SessionUser } from "../shared/meta.ts";
import { addMonths, importKinds, paymentMethods, subscriptionState, subscriptionStates, type ImportKind } from "../shared/platform.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { calendarDay, money, oneOf, sameRevision, text, validId, whole, type Input } from "./input.ts";
import { updateInventory } from "./inventory.ts";
import { guard } from "./modules.ts";
import { hashPassword, passwordProblem } from "./password.ts";
import { emailPattern, operator, provision, slugPattern } from "./platform.ts";
import { updateSales } from "./sales.ts";

const PENDING_LIMIT = 40, REGISTRATIONS = "registrations", JOBS = "jobs";
const audit = (tx: Db, actor: string, action: string, subject: string, detail = "") => tx.insert(platformAudit).values({ actor, action, subject, detail });
const setState = (db: Db, key: string, value: unknown) => db.insert(platformState).values({ key, value }).onConflictDoUpdate({ target: platformState.key, set: { value, updatedAt: new Date() } });
const getState = async (db: Db, key: string) => (await db.select().from(platformState).where(eq(platformState.key, key)))[0];

// ---------- Service health ----------
export const heartbeat = (db: Db, idle = false) => setState(db, JOBS, idle ? "idle" : "ran");

/** Keeps what kind of fault happened and where. The message stays in the server log, because it can quote someone's data. */
export async function recordFault(db: Db, e: unknown, area: string) {
  const error = e instanceof Error ? e : new Error("Unknown"), cause = (error.cause ?? {}) as { code?: unknown };
  const name = [error.name, typeof cause.code === "string" ? cause.code : ""].filter(Boolean).join(" ").slice(0, 80);
  const place = area + " · " + (/\(?([^\s()]+:\d+):\d+\)?\s*$/m.exec((error.stack ?? "").split("\n").slice(1).find(l => !l.includes("node_modules")) ?? "")?.[1].split(/[\\/]/).slice(-2).join("/") ?? "unknown");
  const id = createHash("sha256").update(name + place).digest("hex").slice(0, 32);
  await db.insert(platformErrors).values({ id, name, place }).onConflictDoUpdate({ target: platformErrors.id, set: { times: sql`${platformErrors.times} + 1`, lastAt: new Date() } });
}

async function health(db: Db) {
  const start = performance.now();
  await db.execute(sql`select 1`);
  const latency = Math.round(performance.now() - start), beat = await getState(db, JOBS);
  const raw = await db.execute(sql`select count(*)::int as n, max(created_at)::text as at from drizzle.__drizzle_migrations`) as unknown as { rows: { n: number; at: string }[] };
  const errors = await db.select().from(platformErrors).orderBy(desc(platformErrors.lastAt)).limit(50);
  return { latency, jobsIdle: beat?.value === "idle", jobs: beat?.updatedAt ?? null, migrations: raw.rows[0].n, latest: raw.rows[0].at ? new Date(Number(raw.rows[0].at)) : null, errors,
    mail: !!process.env.MAIL_API_KEY && !!process.env.MAIL_FROM, billing: !!process.env.BILLING_WEBHOOK_SECRET };
}

// ---------- Console ----------
/** Counts only. The platform never reads an organisation's records here. */
async function usage(tx: Db, id: string) {
  return asTenant(tx, id, async t => {
    const n = async (table: typeof users | typeof employees | typeof attachments | typeof messages | typeof stockItems, where?: SQL) => (await t.select({ n: count() }).from(table as typeof users).where(where))[0].n;
    const [config] = await t.select({ limit: moduleSettings.userLimit }).from(moduleSettings);
    const [seen] = await t.select({ at: max(users.lastSignInAt) }).from(users);
    const people = await n(users, eq(users.blocked, false)), day = new Date(Date.now() - 86_400_000);
    const staff = await n(employees), files = await n(attachments), emails = await n(messages, gte(messages.createdAt, day)), failed = await n(messages, eq(messages.status, "Failed"));
    const [changed] = await t.select({ n: count() }).from(changeLogEntries).where(eq(changeLogEntries.tableId, "modules"));
    const steps = [{ name: "Administrator signed in", done: !!seen.at }, { name: "Modules reviewed", done: changed.n > 0 }, { name: "A second user added", done: people > 1 }, { name: "Staff or items added", done: staff > 0 || await n(stockItems) > 0 }];
    return { users: people, limit: config?.limit ?? null, staff, files, emails, failed, lastSignIn: seen.at, steps };
  });
}

export async function readOperations(db: Db, token: string) {
  const account = await operator(db, token), today = kampalaToday();
  const organisations = [];
  const plan = await db.select().from(plans).orderBy(plans.name), subs = await db.select().from(subscriptions), payments = await db.select().from(platformPayments).orderBy(desc(platformPayments.day), desc(platformPayments.createdAt));
  for (const t of await db.select().from(tenants).orderBy(tenants.name)) {
    const s = subs.find(x => x.tenantId === t.id) ?? null;
    organisations.push({ id: t.id, name: t.name, slug: t.slug, status: t.status, subscription: s, state: subscriptionState(s, today), usage: await db.transaction(async raw => usage(raw as unknown as Db, t.id)) });
  }
  const applied = await db.select().from(registrations).orderBy(desc(registrations.createdAt)).limit(300), people = await db.select().from(agents).orderBy(agents.name), earned = await db.select().from(commissions).orderBy(desc(commissions.createdAt));
  const paying = new Set(payments.map(p => p.tenantId));
  const links = await db.select({ id: orgLinks.id, member: orgLinks.member, holder: orgLinks.holder, status: orgLinks.status, grants: orgLinks.grants, since: orgLinks.acceptedAt, revision: orgLinks.revision }).from(orgLinks).where(eq(orgLinks.status, "Active"));
  const [moving] = await db.select({ n: count() }).from(consignments).where(sql`${consignments.status} <> 'Completed'`);
  return {
    owner: account.role === "owner", me: account.id, organisations, plans: plan, payments, registrationsOpen: (await getState(db, REGISTRATIONS))?.value === true, registrations: applied, links, moving: moving.n,
    events: await db.select().from(billingEvents).orderBy(desc(billingEvents.receivedAt)).limit(100), agents: people, commissions: earned,
    funnel: [undefined, ...people].map(a => { const list = applied.filter(r => !a || r.agentId === a.id); return { agent: a?.name ?? "Everyone", registered: list.length, verified: list.filter(r => r.verifiedAt).length, provisioned: list.filter(r => r.provisionedAt).length, paying: list.filter(r => r.tenantId && paying.has(r.tenantId)).length }; }),
    team: await db.select({ id: platformAdmins.id, email: platformAdmins.email, role: platformAdmins.role, disabled: platformAdmins.disabled }).from(platformAdmins).orderBy(platformAdmins.email),
    audit: await db.select().from(platformAudit).orderBy(desc(platformAudit.createdAt)).limit(200), health: await health(db),
  };
}

const row = async <T extends { id: string }>(find: Promise<T[]>, what: string) => { const [r] = await find; if (!r) throw new UserError(what + " not found.", 404); return r; };
const need = (id: unknown, what: string) => { if (!validId(id)) throw new UserError("Choose " + what + "."); return id; };

/** Records one payment, moves the renewal date on and credits the agent who referred the organisation. The reference is unique, so a repeat is refused. */
async function takePayment(tx: Db, p: { tenantId: string; amount: number; months: number; method: string; reference: string; day: string; by: string }) {
  const [sub] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, p.tenantId)).for("update");
  if (!sub) throw new UserError("Choose a plan for this organisation first.", 409);
  const [first] = await tx.select({ n: count() }).from(platformPayments).where(eq(platformPayments.tenantId, p.tenantId));
  const [payment] = await tx.insert(platformPayments).values({ tenantId: p.tenantId, amount: p.amount, months: p.months, method: p.method, reference: p.reference, day: p.day, recordedBy: p.by }).onConflictDoNothing().returning();
  if (!payment) throw new UserError("This payment reference is already recorded.", 409);
  const from = sub.renewsOn > p.day ? sub.renewsOn : p.day, renewsOn = addMonths(from, p.months);
  await tx.update(subscriptions).set({ status: "Active", renewsOn, revision: sub.revision + 1, updatedAt: new Date() }).where(eq(subscriptions.tenantId, p.tenantId));
  const [agent] = sub.agentId ? await tx.select().from(agents).where(eq(agents.id, sub.agentId)) : [];
  if (agent?.active) {
    const base = { agentId: agent.id, tenantId: p.tenantId, paymentId: payment.id }, share = Math.round(p.amount * agent.rate / 100);
    if (share) await tx.insert(commissions).values({ ...base, kind: "Commission", amount: share });
    if (!first.n && agent.reward) await tx.insert(commissions).values({ ...base, kind: "Reward", amount: agent.reward });
  }
  return renewsOn;
}
const setLimit = (tx: Db, tenantId: string, limit: number | null, actor: string, slug: string) => asTenant(tx, tenantId, async t => {
  const [config] = await t.select().from(moduleSettings).for("update");
  if (!config) await t.insert(moduleSettings).values({ userLimit: limit });
  else if (config.userLimit !== limit) await t.update(moduleSettings).set({ userLimit: limit });
  else return;
  await t.insert(changeLogEntries).values({ tableId: "organisation", recordId: tenantId, recordKey: slug, field: "User limit", type: "Modify", oldValue: String(config?.userLimit ?? "None"), newValue: String(limit ?? "None"), userName: actor });
});

export async function updateOperations(db: Db, token: string, input: Input): Promise<{ id: string }> {
  return db.transaction(async raw => {
    const tx = raw as unknown as Db, account = await operator(tx, token, true), actor = "Platform: " + account.email;
    const action = text(input.action, 24), today = kampalaToday(), now = new Date();
    const tenantOf = () => row(tx.select().from(tenants).where(eq(tenants.id, need(input.tenantId, "an organisation"))), "Organisation");
    if (action === "Registrations") {
      const open = input.open === true;
      await setState(tx, REGISTRATIONS, open);
      await audit(tx, account.email, "Registration form", "Platform", open ? "Opened" : "Closed");
      return { id: REGISTRATIONS };
    }
    if (["Verify", "Reject", "Provision"].includes(action)) {
      const r = await row(tx.select().from(registrations).where(eq(registrations.id, need(input.id, "a registration"))).for("update"), "Registration");
      sameRevision(r, input);
      const save = async (values: Partial<typeof registrations.$inferInsert>, detail: string) => {
        await tx.update(registrations).set({ ...values, decidedBy: account.email, revision: r.revision + 1, updatedAt: now }).where(eq(registrations.id, r.id));
        await audit(tx, account.email, action, r.name, detail);
        return { id: r.id };
      };
      if (action === "Provision") {
        if (r.status !== "Verified") throw new UserError("Verify the organisation before creating it.", 409);
        const tenantId = await provision(tx, actor, { name: r.name, slug: input.slug || r.slug, email: r.email, password: input.password });
        const chosen = input.planId ? await row(tx.select().from(plans).where(eq(plans.id, need(input.planId, "a plan"))), "Plan") : null;
        if (chosen) {
          await tx.insert(subscriptions).values({ tenantId, planId: chosen.id, status: "Trial", renewsOn: addMonths(today, 1), agentId: r.agentId });
          await setLimit(tx, tenantId, chosen.userLimit, actor, String(input.slug || r.slug));
        }
        return save({ status: "Provisioned", tenantId, provisionedAt: now }, "Created" + (chosen ? " on " + chosen.name : ""));
      }
      if (!["Pending", "Verified"].includes(r.status) || (action === "Verify" && r.status !== "Pending")) throw new UserError("This registration was already decided.", 409);
      const evidence = text(input.evidence, 300);
      return action === "Verify" ? save({ status: "Verified", evidence, verifiedAt: now }, evidence) : save({ status: "Rejected", evidence }, evidence);
    }
    if (action === "Plan") {
      const values = { name: text(input.name, 60), price: money(input.price, true), userLimit: input.userLimit ? whole(input.userLimit, 1, 100000, "Enter a user limit of at least 1, or leave it empty.") : null, active: input.active !== false };
      const old = input.id ? await row(tx.select().from(plans).where(eq(plans.id, need(input.id, "a plan"))), "Plan") : null;
      const [saved] = old ? await tx.update(plans).set({ ...values, updatedAt: now }).where(eq(plans.id, old.id)).returning() : await tx.insert(plans).values(values).onConflictDoNothing().returning();
      if (!saved) throw new UserError("A plan with this name already exists.", 409);
      if (old) for (const s of await tx.select({ id: subscriptions.tenantId, slug: tenants.slug }).from(subscriptions).innerJoin(tenants, eq(tenants.id, subscriptions.tenantId)).where(eq(subscriptions.planId, saved.id))) await setLimit(tx, s.id, saved.userLimit, actor, s.slug);
      await audit(tx, account.email, "Plan", saved.name, saved.price / 1000 + " a month · " + (saved.userLimit ?? "no") + " user limit");
      return { id: saved.id };
    }
    if (action === "Subscribe") {
      const org = await tenantOf(), chosen = await row(tx.select().from(plans).where(eq(plans.id, need(input.planId, "a plan"))), "Plan");
      const status = oneOf(input.status, subscriptionStates, "Choose a status."), renewsOn = calendarDay(input.renewsOn), agentId = input.agentId ? need(input.agentId, "an agent") : null;
      if (agentId) await row(tx.select().from(agents).where(eq(agents.id, agentId)), "Agent");
      const [old] = await tx.select().from(subscriptions).where(eq(subscriptions.tenantId, org.id)).for("update");
      if ((old?.revision ?? null) !== (input.revision ?? null)) throw new UserError("This subscription changed. Refresh and try again.", 409);
      const values = { planId: chosen.id, status, renewsOn, agentId, updatedAt: now };
      if (old) await tx.update(subscriptions).set({ ...values, revision: old.revision + 1 }).where(eq(subscriptions.tenantId, org.id)); else await tx.insert(subscriptions).values({ ...values, tenantId: org.id });
      await setLimit(tx, org.id, chosen.userLimit, actor, org.slug);
      await audit(tx, account.email, "Subscription", org.name, chosen.name + " · " + status + " · renews " + renewsOn);
      return { id: org.id };
    }
    if (action === "Payment") {
      const org = await tenantOf(), day = calendarDay(input.day);
      if (day > today) throw new UserError("Choose the day the money arrived, up to today.");
      const amount = money(input.amount), reference = text(input.reference, 100);
      const renewsOn = await takePayment(tx, { tenantId: org.id, amount, months: whole(input.months, 1, 60, "Enter 1 to 60 months."), method: oneOf(input.method, paymentMethods.filter(m => m !== "Provider"), "Choose how it was paid."), reference, day, by: account.email });
      await audit(tx, account.email, "Payment", org.name, amount / 1000 + " · " + reference + " · renews " + renewsOn);
      return { id: org.id };
    }
    if (action === "Event") {
      const [event] = await tx.select().from(billingEvents).where(eq(billingEvents.id, text(input.id, 200))).for("update");
      if (!event || event.status !== "Held") throw new UserError("This message is not waiting for a decision.", 409);
      if (oneOf(input.decision, ["Apply", "Dismiss"], "Apply or dismiss the message.") === "Apply") {
        const org = await tenantOf(), p = readEvent(event.payload);
        if (!p) throw new UserError("This message does not hold a payment. Dismiss it.", 409);
        await takePayment(tx, { tenantId: org.id, ...p, method: "Provider", day: today, by: account.email });
        await tx.update(billingEvents).set({ status: "Applied", reason: "Applied to " + org.name, decidedBy: account.email }).where(eq(billingEvents.id, event.id));
      } else await tx.update(billingEvents).set({ status: "Dismissed", reason: text(input.reason, 250), decidedBy: account.email }).where(eq(billingEvents.id, event.id));
      await audit(tx, account.email, "Provider message", event.id, String(input.decision));
      return { id: event.id };
    }
    if (action === "Agent") {
      const values = { name: text(input.name, 100), contact: text(input.contact, 150), code: text(input.code, 30).toUpperCase(), rate: whole(input.rate, 0, 50, "Enter a commission between 0 and 50 percent."), reward: money(input.reward || 0, true), active: input.active !== false };
      if (!/^[A-Z0-9-]{3,30}$/.test(values.code)) throw new UserError("Use 3 to 30 letters, digits or hyphens for the referral code.");
      const [taken] = await tx.select({ id: agents.id }).from(agents).where(eq(agents.code, values.code));
      if (taken && taken.id !== input.id) throw new UserError("This referral code is already used.", 409);
      const [saved] = input.id ? await tx.update(agents).set({ ...values, updatedAt: now }).where(eq(agents.id, need(input.id, "an agent"))).returning() : await tx.insert(agents).values(values).returning();
      if (!saved) throw new UserError("Agent not found.", 404);
      await audit(tx, account.email, "Agent", saved.name, saved.code + " · " + saved.rate + "% · " + (saved.active ? "active" : "stopped"));
      return { id: saved.id };
    }
    if (action === "Commission") {
      const c = await row(tx.select().from(commissions).where(eq(commissions.id, need(input.id, "a commission"))).for("update"), "Commission");
      const decision = oneOf(input.decision, ["Approve", "Reject", "Pay"], "Choose a decision.");
      if (c.status !== (decision === "Pay" ? "Approved" : "Pending")) throw new UserError("This commission was already decided.", 409);
      const status = decision === "Approve" ? "Approved" : decision === "Pay" ? "Paid" : "Rejected";
      await tx.update(commissions).set({ status, reference: decision === "Approve" ? "" : text(input.reference, 150), decidedBy: account.email, updatedAt: now }).where(eq(commissions.id, c.id));
      await audit(tx, account.email, c.kind, c.id, status + " · " + c.amount / 1000);
      return { id: c.id };
    }
    if (action === "Team") {
      const role = oneOf(input.role, ["owner", "monitor"], "Choose what this person can do.");
      if (input.id) {
        const person = await row(tx.select().from(platformAdmins).where(eq(platformAdmins.id, need(input.id, "a person"))).for("update"), "Platform account");
        if (person.id === account.id) throw new UserError("Someone else must change your own account.", 403);
        const disabled = input.disabled === true;
        await tx.update(platformAdmins).set({ role, disabled }).where(eq(platformAdmins.id, person.id));
        if (disabled || role !== person.role) await tx.delete(platformSessions).where(eq(platformSessions.adminId, person.id));
        await audit(tx, account.email, "Platform account", person.email, disabled ? "Disabled" : role);
        return { id: person.id };
      }
      const email = text(input.email, 90).toLowerCase(), password = typeof input.password === "string" ? input.password : "", problem = passwordProblem(password);
      if (!emailPattern.test(email)) throw new UserError("Enter a valid email.");
      if (problem) throw new UserError(problem);
      const [made] = await tx.insert(platformAdmins).values({ email, role, passwordHash: await hashPassword(password) }).onConflictDoNothing().returning();
      if (!made) throw new UserError("This email already has a platform account.", 409);
      await audit(tx, account.email, "Platform account", email, "Added as " + role);
      return { id: made.id };
    }
    if (action === "End link") {
      const link = await row(tx.select().from(orgLinks).where(eq(orgLinks.id, need(input.id, "a link"))).for("update"), "Link");
      if (link.status !== "Active") throw new UserError("This link has already ended.", 409);
      const reason = text(input.reason, 250);
      await tx.update(orgLinks).set({ status: "Ended", endedBy: "Lefori", reason, revision: link.revision + 1, updatedAt: now }).where(eq(orgLinks.id, link.id));
      for (const id of [link.member, link.holder!]) await asTenant(tx, id, t => t.insert(changeLogEntries).values({ tableId: "enterprise", recordId: link.id, recordKey: "Link", field: "Ended", oldValue: "Active", newValue: "Ended by Lefori · " + reason, type: "Action", userName: actor }));
      await audit(tx, account.email, "Ended link", link.id, reason);
      return { id: link.id };
    }
    if (action === "Import") {
      const org = await tenantOf(), kind = oneOf(input.kind, Object.keys(importKinds) as ImportKind[], "Choose what to import."), head: readonly string[] = importKinds[kind].head;
      if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > 500) throw new UserError("Provide between 1 and 500 rows.");
      const rows = input.rows.map((r, i) => {
        if (!r || typeof r !== "object" || Object.keys(r).some(k => !head.includes(k))) throw new UserError("Row " + (i + 1) + ": use the template's columns.");
        const clean = Object.fromEntries(head.map(k => [k, String((r as Input)[k] ?? "").trim()]));
        if (!clean.name || Object.values(clean).some(v => v.length > 300)) throw new UserError("Row " + (i + 1) + ": check the name and text lengths.");
        return clean;
      });
      const note = text(input.note, 250);
      const id = await asTenant(tx, org.id, async t => (await t.insert(supportImports).values({ kind, rows, note, preparedBy: actor }).returning())[0].id);
      await audit(tx, account.email, "Support import", org.name, rows.length + " " + kind.toLowerCase() + " · " + note);
      return { id };
    }
    throw new UserError("Unknown platform action.");
  });
}

// ---------- Provider callback ----------
const readEvent = (p: Record<string, unknown>) => {
  const amount = Number(p.amount), months = Number(p.months ?? 1), reference = typeof p.reference === "string" ? p.reference.trim() : "";
  return p.type === "payment" && Number.isFinite(amount) && amount > 0 && amount < 1e11 && Number.isInteger(months) && months > 0 && months <= 60 && reference && reference.length <= 100 ? { amount: Math.round(amount * 1000), months, reference } : null;
};
/** A payment provider's signed message. Kept whatever happens, applied at most once, and held for a person when it does not match. */
export async function billingCallback(db: Db, body: string, signature: string, secret: string) {
  const expected = createHmac("sha256", secret).update(body).digest(), given = Buffer.from(/^[0-9a-f]{64}$/i.test(signature) ? signature : "", "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new UserError("Signature check failed.", 401);
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(body); } catch { throw new UserError("Expected JSON."); }
  const id = typeof payload?.id === "string" ? payload.id.trim() : "";
  if (!id || id.length > 200) throw new UserError("The message has no id.");
  return db.transaction(async raw => {
    const tx = raw as unknown as Db, [event] = await tx.insert(billingEvents).values({ id, payload, status: "Held" }).onConflictDoNothing().returning();
    if (!event) return { status: "Repeated" };
    const settle = async (status: string, reason: string) => { await tx.update(billingEvents).set({ status, reason }).where(eq(billingEvents.id, id)); return { status }; };
    const p = readEvent(payload);
    if (!p) return settle("Held", "Not a payment message");
    const [org] = typeof payload.organisation === "string" ? await tx.select().from(tenants).where(eq(tenants.slug, payload.organisation.toLowerCase())) : [];
    if (!org) return settle("Held", "No organisation has this code");
    try {
      await tx.transaction(async step => { await takePayment(step as unknown as Db, { tenantId: org.id, ...p, method: "Provider", day: kampalaToday(), by: "Provider" }); });
    } catch (e) { if (e instanceof UserError) return settle("Held", e.message); throw e; }
    await audit(tx, "Provider", "Payment", org.name, p.amount / 1000 + " · " + p.reference);
    return settle("Applied", "Applied to " + org.name);
  });
}

// ---------- Public registration ----------
export const registrationOpen = async (db: Db) => (await getState(db, REGISTRATIONS))?.value === true;
/** A request for an organisation. Creates nothing but the request, and says the same whatever is already on file. */
export async function register(db: Db, input: Input) {
  if (!await registrationOpen(db)) throw new UserError("Registration is closed. Contact Lefori.", 403);
  // People leave this field empty because they cannot see it.
  if (input.website) return { ok: true };
  const name = text(input.name, 120), email = text(input.email, 120).toLowerCase(), slug = text(input.slug, 40).toLowerCase();
  if (!emailPattern.test(email)) throw new UserError("Enter a valid email.");
  if (!slugPattern.test(slug)) throw new UserError("Use a short name of up to 40 letters, digits or internal hyphens.");
  const values = { name, email, slug, contact: text(input.contact, 100), phone: text(input.phone, 40), note: text(input.note, 500, false) };
  const referral = text(input.referral, 30, false).toUpperCase();
  return db.transaction(async raw => {
    const tx = raw as unknown as Db;
    await tx.select().from(platformState).where(eq(platformState.key, REGISTRATIONS)).for("update");
    const [mine] = await tx.select({ id: registrations.id }).from(registrations).where(and(eq(registrations.email, email), eq(registrations.status, "Pending")));
    if (mine) return { ok: true };
    const [recent] = await tx.select({ n: count() }).from(registrations).where(gte(registrations.createdAt, new Date(Date.now() - 86_400_000)));
    if (recent.n >= PENDING_LIMIT) throw new UserError("Too many requests today. Try again tomorrow or contact Lefori.", 429);
    const [agent] = referral ? await tx.select().from(agents).where(and(eq(agents.code, referral), eq(agents.active, true))) : [];
    await tx.insert(registrations).values({ ...values, agentId: agent?.id });
    return { ok: true };
  });
}

// ---------- Support imports, decided by the organisation ----------
export async function readImports(db: Db, user: SessionUser) {
  if (user.role !== "admin") throw new UserError("Only an administrator reviews support imports.", 403);
  return { imports: await db.select().from(supportImports).orderBy(desc(supportImports.createdAt)).limit(50) };
}
export async function decideImport(db: Db, user: SessionUser, input: Input) {
  if (user.role !== "admin") throw new UserError("Only an administrator reviews support imports.", 403);
  const batch = await row(db.select().from(supportImports).where(eq(supportImports.id, need(input.id, "an import"))).for("update"), "Import");
  if (batch.status !== "Waiting") throw new UserError("This import was already decided.", 409);
  const accept = oneOf(input.decision, ["Accept", "Decline"], "Accept or decline the import.") === "Accept";
  if (accept) {
    await guard(db, user, importKinds[batch.kind as ImportKind].module);
    // The ordinary services create the rows as this administrator. One bad row undoes the whole import.
    if (batch.kind === "Items") {
      const setup = await db.select().from(stockSetup), fallback = (kind: string) => setup.find(s => s.kind === kind)?.code ?? "";
      await updateInventory(db, user, { action: "Import", items: batch.rows.map(r => ({ name: r.name, unit: r.unit.toUpperCase() || fallback("Unit"), category: r.category.toUpperCase() || fallback("Category"), cost: r.cost || 0, price: r.price || 0, reorder: r.reorder || 0, target: r.reorder || 0 })) });
    } else for (const r of batch.rows)
      await updateSales(db, user, { action: "Customer", name: r.name, phone: r.phone, email: r.email, address: r.address, terms: r.terms || 0 });
  }
  await db.update(supportImports).set({ status: accept ? "Accepted" : "Declined", decidedBy: user.fullName, updatedAt: new Date() }).where(eq(supportImports.id, batch.id));
  await db.insert(changeLogEntries).values({ tableId: "organisation", recordId: batch.id, recordKey: "Support import", field: batch.kind, type: "Action", oldValue: "Waiting", newValue: (accept ? "Accepted" : "Declined") + " · " + batch.rows.length + " rows", userName: user.fullName });
  return { id: batch.id };
}
