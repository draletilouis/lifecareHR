import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, gte, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, documentSignatures, messages, moduleSettings, publicLinks, purchaseOrders, sales } from "../db/schema.ts";
import { activeOrganisation, inTenant } from "../db/tenancy.ts";
import { DAILY_EMAILS, defaultCommConfig, linkDays, linkState, MAX_ATTEMPTS, type CommConfig } from "../shared/communications.ts";
import { documentSources, sourceModule, type DocumentSource } from "../shared/documents.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canShare } from "../shared/modules.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { oneOf, text, validId, type Input } from "./input.ts";
import { guard, settings } from "./modules.ts";
import { currentDocument, reachable, readSignatures, settledStatus, snapshotHash } from "./signatures.ts";

export const commConfig = async (db: Db): Promise<CommConfig> => (await settings(db)).commConfig ?? defaultCommConfig;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const HIDDEN = "[link removed]";
const redact = (body: string) => body.replace(/https?:\/\/\S+/g, HIDDEN);

/** Sends one email. The id lets the provider ignore a repeat of the same message. */
export type Mailer = (m: { id: string; to: string; subject: string; body: string }) => Promise<void>;
/** The email service, when the server has one configured. */
export function mailer(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  const key = env.MAIL_API_KEY, from = env.MAIL_FROM;
  if (!key || !from) return null;
  return async m => {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15000), headers: { authorization: "Bearer " + key, "content-type": "application/json", "idempotency-key": m.id },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.body }),
    });
    if (!res.ok) throw new Error("The email service answered " + res.status + ".");
  };
}

export async function queueEmail(db: Db, m: { recipient: string; subject: string; body: string; linkId?: string; createdBy: string }) {
  const [today] = await db.select({ n: count() }).from(messages).where(gte(messages.createdAt, new Date(Date.now() - 86_400_000)));
  if (today.n >= DAILY_EMAILS) throw new UserError("Your organisation reached its limit of " + DAILY_EMAILS + " emails a day.", 429);
  await db.insert(messages).values(m);
}

export async function readCommunications(db: Db, user: SessionUser) {
  await guard(db, user, "communications");
  if (!canShare(user)) throw new UserError("Only administrators and managers share documents.", 403);
  const today = kampalaToday(), allowed = documentSources.filter(s => reachable(user, s));
  const links = allowed.length ? await db.select().from(publicLinks).where(inArray(publicLinks.source, allowed)).orderBy(desc(publicLinks.createdAt)).limit(500) : [];
  const sent = await db.select().from(messages).orderBy(desc(messages.createdAt)).limit(200);
  // The same signed state people see under Signatures, for documents they may open.
  const signed = user.modules.includes("signatures") && allowed.length ? (await readSignatures(db, user)).documents : [];
  const documents = [];
  for (const s of allowed) for (const d of await shareable(db, s)) documents.push({ ...d, signed: signed.find(x => x.source === s && x.id === d.id)?.state === "Signed" });
  return {
    admin: user.role === "admin", config: await commConfig(db), mailReady: !!mailer(), documents,
    links: links.map(({ tokenHash: _, snapshot, ...l }) => ({ ...l, party: snapshot.party, state: linkState(l, today) })),
    messages: sent.filter(m => user.role === "admin" || links.some(l => l.id === m.linkId)).map(({ body: _, ...m }) => m),
  };
}
async function shareable(db: Db, source: DocumentSource) {
  const rows = source === "sale" ? await db.select({ id: sales.id, no: sales.no, invoice: sales.invoice, party: sales.customer, status: sales.status }).from(sales).orderBy(desc(sales.updatedAt))
    : await db.select({ id: purchaseOrders.id, no: purchaseOrders.no, invoice: sql<string | null>`null`, party: purchaseOrders.vendor, status: purchaseOrders.status }).from(purchaseOrders).orderBy(desc(purchaseOrders.updatedAt));
  return rows.filter(r => settledStatus(r.status)).map(r => ({ source, id: r.id, no: r.invoice ?? r.no, party: r.party, status: r.status }));
}

/** base is the web address the request came to, so a link opens on the same site. */
export async function updateCommunications(db: Db, user: SessionUser, input: Input, slug: string, base: string) {
  await guard(db, user, "communications");
  if (!canShare(user)) throw new UserError("Only administrators and managers share documents.", 403);
  const action = text(input.action, 20), actor = user.fullName, today = kampalaToday();
  const log = (id: string, key: string, from: string, to: string) => db.insert(changeLogEntries).values({
    tableId: "communications", recordId: id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: actor });
  if (action === "Setup") {
    if (user.role !== "admin") throw new UserError("Only an administrator turns external sharing on or off.", 403);
    await settings(db, true);
    const old = await commConfig(db), next: CommConfig = { publicLinks: input.publicLinks === true, email: input.email === true };
    await db.update(moduleSettings).set({ commConfig: next }).where(eq(moduleSettings.tenantId, user.tenantId));
    // Turning a channel off ends what it already sent out. Turning it on again does not bring it back.
    if (!next.publicLinks) await revokeLinks(db, documentSources, "Public links were turned off", actor);
    if (!next.email) await cancelMessages(db, "Email was turned off");
    const show = (c: CommConfig) => "Links " + (c.publicLinks ? "on" : "off") + " · email " + (c.email ? "on" : "off");
    await log(user.tenantId, "External sharing", show(old), show(next));
    return { id: user.tenantId };
  }
  const config = await commConfig(db);
  if (action === "Share") {
    if (!config.publicLinks) throw new UserError("Public links are off. An administrator can turn them on here.", 403);
    const source = oneOf(input.source, documentSources, "Choose a document.");
    if (!validId(input.recordId) || !reachable(user, source)) throw new UserError("Document not found.", 404);
    const days = linkDays.find(d => d === Number(input.days));
    if (!days) throw new UserError("Choose how long the link works.");
    const to = text(input.to, 200, false).toLowerCase();
    if (to && !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(to)) throw new UserError("Enter one valid email address.");
    if (to && (!config.email || !mailer())) throw new UserError("Email is not available. Copy the link and send it yourself.", 409);
    const doc = await currentDocument(db, source, input.recordId);
    if (!doc || !settledStatus(doc.status)) throw new UserError("This document cannot be shared.", 409);
    const token = slug + "." + randomBytes(24).toString("base64url"), url = base + "/share/" + token;
    const expiresOn = new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
    const [link] = await db.insert(publicLinks).values({ tokenHash: hashToken(token), source, recordId: doc.id, no: doc.snapshot.no, hash: doc.hash, snapshot: doc.snapshot, expiresOn, createdBy: actor }).returning();
    if (to) await queueEmail(db, { recipient: to, linkId: link.id, createdBy: actor, subject: doc.snapshot.kind + " " + doc.snapshot.no + " from " + user.tenantName,
      body: user.tenantName + " shared " + doc.snapshot.kind.toLowerCase() + " " + doc.snapshot.no + " with you.\n\n" + url + "\n\nThe link works until " + expiresOn + "." });
    await log(doc.id, doc.snapshot.no, "", "Link until " + expiresOn + (to ? " · emailed to " + to : ""));
    // Shown once: only its hash is stored.
    return { id: link.id, url };
  }
  if (action === "Revoke") {
    if (!validId(input.id)) throw new UserError("Choose a link.");
    const [link] = await db.select().from(publicLinks).where(eq(publicLinks.id, input.id)).for("update");
    if (!link || !reachable(user, link.source as DocumentSource)) throw new UserError("Link not found.", 404);
    if (link.revoked) throw new UserError("This link is already revoked.", 409);
    await db.update(publicLinks).set({ revoked: today, revokedBy: actor, updatedAt: new Date() }).where(eq(publicLinks.id, link.id));
    await cancelMessages(db, "The link was revoked", link.id);
    await log(link.recordId, link.no, "Active", "Revoked");
    return { id: link.id };
  }
  throw new UserError("Unknown sharing action.");
}

async function revokeLinks(db: Db, sources: readonly DocumentSource[], reason: string, actor: string) {
  const gone = await db.update(publicLinks).set({ revoked: kampalaToday(), revokedBy: actor + " · " + reason, updatedAt: new Date() })
    .where(and(inArray(publicLinks.source, [...sources]), eq(publicLinks.revoked, ""))).returning({ id: publicLinks.id });
  for (const l of gone) await cancelMessages(db, reason, l.id);
}
async function cancelMessages(db: Db, reason: string, linkId?: string) {
  const waiting = await db.select().from(messages).where(and(eq(messages.status, "Queued"), linkId ? eq(messages.linkId, linkId) : undefined)).for("update");
  for (const m of waiting) await db.update(messages).set({ status: "Cancelled", error: reason, body: redact(m.body), updatedAt: new Date() }).where(eq(messages.id, m.id));
}
/** Called when a module is removed: its links stop for good, and email stops with External sharing. */
export async function stopSharing(db: Db, moduleId: string, name: string, actor: string) {
  const sources = documentSources.filter(s => moduleId === "communications" || sourceModule[s] === moduleId);
  if (sources.length) await revokeLinks(db, sources, name + " was removed", actor);
  if (moduleId === "communications") await cancelMessages(db, name + " was removed");
}

/** What a public link shows, or null. Every condition is checked again each time it is opened. */
export async function openLink(db: Db, token: string) {
  const split = token.lastIndexOf(".");
  if (token.length > 120 || split < 1) return null;
  const tenant = await activeOrganisation(db, token.slice(0, split));
  if (!tenant) return null;
  return inTenant(db, tenant.id, async tx => {
    const config = await settings(tx);
    if (!config.enabled.includes("communications") || !config.commConfig?.publicLinks) return null;
    const [link] = await tx.select().from(publicLinks).where(eq(publicLinks.tokenHash, hashToken(token)));
    if (!link || linkState(link, kampalaToday()) !== "Active" || !config.enabled.includes(sourceModule[link.source as DocumentSource])) return null;
    await tx.update(publicLinks).set({ views: sql`${publicLinks.views} + 1`, lastViewed: new Date() }).where(eq(publicLinks.id, link.id));
    const signatures = config.enabled.includes("signatures") ? (await tx.select().from(documentSignatures)
      .where(and(eq(documentSignatures.recordId, link.recordId), eq(documentSignatures.hash, link.hash), eq(documentSignatures.revoked, "")))).filter(s => snapshotHash(s.snapshot) === s.hash) : [];
    const now = await currentDocument(tx, link.source as DocumentSource, link.recordId);
    return { organisation: tenant.name, snapshot: link.snapshot, expiresOn: link.expiresOn, changed: now?.hash !== link.hash || !settledStatus(now.status),
      signatures: signatures.map(s => ({ name: s.signerName, title: s.title, stamp: s.stamp, code: s.code, version: s.version, signedAt: s.signedAt })) };
  });
}

/** Sends what is due for one tenant. Each message is claimed first, so two servers never send the same one. */
export async function deliver(run: <T>(fn: (tx: Db) => Promise<T>) => Promise<T>, send: Mailer | null, now = new Date()) {
  if (!send) return 0;
  let done = 0;
  for (let i = 0; i < 20; i++) {
    const m = await run(async tx => {
      const config = await settings(tx);
      if (!config.enabled.includes("communications") || !config.commConfig?.email) return null;
      // A server that stopped mid-send leaves the message claimed. The provider ignores the repeat because the id is the same.
      const due = or(and(eq(messages.status, "Queued"), lte(messages.nextAt, now)), and(eq(messages.status, "Sending"), lt(messages.updatedAt, new Date(now.getTime() - 600_000))));
      const [next] = await tx.select().from(messages).where(due).orderBy(messages.createdAt).limit(1).for("update", { skipLocked: true });
      if (!next) return null;
      const [link] = next.linkId ? await tx.select().from(publicLinks).where(eq(publicLinks.id, next.linkId)) : [];
      const dead = link && linkState(link, kampalaToday(now)) !== "Active";
      const values = dead ? { status: "Cancelled", error: "The link no longer works", body: redact(next.body) }
        : next.attempts >= MAX_ATTEMPTS ? { status: "Failed", error: next.error || "Delivery was interrupted", body: redact(next.body) } : { status: "Sending", attempts: next.attempts + 1 };
      const [claimed] = await tx.update(messages).set({ ...values, updatedAt: now }).where(eq(messages.id, next.id)).returning();
      return claimed;
    });
    if (!m) break;
    if (m.status !== "Sending") continue;
    let error = "";
    try { await send({ id: m.id, to: m.recipient, subject: m.subject, body: m.body }); } catch (e) { error = e instanceof Error ? e.message.slice(0, 200) : "Delivery failed"; }
    const final = !error || m.attempts >= MAX_ATTEMPTS;
    await run(tx => tx.update(messages).set({ status: !error ? "Sent" : final ? "Failed" : "Queued", error, sentAt: error ? null : now, updatedAt: now,
      nextAt: new Date(now.getTime() + m.attempts * 300_000), ...final && { body: redact(m.body) } }).where(eq(messages.id, m.id)));
    if (!error) done++;
  }
  return done;
}
