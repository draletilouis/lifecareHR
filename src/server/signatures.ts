import { createHash, randomBytes } from "node:crypto";
import { and, asc, desc, eq, isNotNull, ne, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, documentSignatures, purchaseOrders, sales, signers, stockItems, users } from "../db/schema.ts";
import { canonical, documentSources, orderSnapshot, saleSnapshot, type DocumentSnapshot, type DocumentSource } from "../shared/documents.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canPurchase, canSell, canSign } from "../shared/modules.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { oneOf, text, validId, type Input } from "./input.ts";
import { guard } from "./modules.ts";
import { verifyPassword } from "./password.ts";

export const snapshotHash = (s: DocumentSnapshot) => createHash("sha256").update(canonical(s)).digest("hex");
export const reachable = (u: SessionUser, source: DocumentSource) => source === "sale" ? canSell(u) : canPurchase(u);

type Current = { source: DocumentSource; id: string; status: string; snapshot: DocumentSnapshot; hash: string };
const current = (source: DocumentSource, id: string, status: string, snapshot: DocumentSnapshot): Current => ({ source, id, status, snapshot, hash: snapshotHash(snapshot) });

/** One document as it stands now, locked so it cannot change while it is signed or shared. */
export async function currentDocument(db: Db, source: DocumentSource, id: string): Promise<Current | null> {
  if (source === "sale") {
    const [s] = await db.select().from(sales).where(eq(sales.id, id)).for("update");
    return s ? current(source, id, s.status, saleSnapshot(s)) : null;
  }
  const [o] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).for("update");
  return o ? current(source, id, o.status, orderSnapshot(o, await db.select().from(stockItems))) : null;
}
export const settledStatus = (status: string) => !["Draft", "Cancelled", "Credited"].includes(status);

export async function readSignatures(db: Db, user: SessionUser) {
  await guard(db, user, "signatures");
  if (!canSign(user)) throw new UserError("Signatures need Sales or Purchases access.", 403);
  const documents: Current[] = [];
  if (reachable(user, "sale")) for (const s of await db.select().from(sales).where(or(ne(sales.status, "Draft"), isNotNull(sales.invoice))).orderBy(desc(sales.updatedAt)))
    documents.push(current("sale", s.id, s.status, saleSnapshot(s)));
  if (reachable(user, "purchase")) {
    const items = await db.select().from(stockItems);
    for (const o of await db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.updatedAt))) documents.push(current("purchase", o.id, o.status, orderSnapshot(o, items)));
  }
  const all = await db.select().from(documentSignatures).orderBy(desc(documentSignatures.signedAt));
  const people = await db.select().from(signers).orderBy(asc(signers.name));
  return {
    admin: user.role === "admin", signer: people.find(p => p.userId === user.id && p.active) ?? null, signers: user.role === "admin" ? people : [],
    users: user.role === "admin" ? await db.select({ id: users.id, name: users.fullName }).from(users).where(eq(users.blocked, false)).orderBy(asc(users.fullName)) : [],
    documents: documents.map(d => {
      const signatures = all.filter(s => s.source === d.source && s.recordId === d.id).map(s => ({
        ...s, intact: snapshotHash(s.snapshot) === s.hash, matches: s.hash === d.hash,
      }));
      const valid = signatures.filter(s => !s.revoked && s.intact), last = Math.max(0, ...valid.map(s => s.version));
      return { ...d, signatures, signable: settledStatus(d.status), state: valid.some(s => s.matches) ? "Signed" : last ? "Changed since signing" : "Unsigned" };
    }).filter(d => d.signable || d.signatures.length),
  };
}

export async function updateSignatures(db: Db, user: SessionUser, input: Input) {
  await guard(db, user, "signatures");
  const action = text(input.action, 20), actor = user.fullName;
  const log = (id: string, key: string, from: string, to: string) => db.insert(changeLogEntries).values({
    tableId: "signatures", recordId: id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: actor });
  if (action === "Signer") {
    if (user.role !== "admin") throw new UserError("Only an administrator authorises signers.", 403);
    if (!validId(input.userId)) throw new UserError("Choose a user.");
    const [person] = await db.select().from(users).where(eq(users.id, input.userId));
    if (!person || (person.blocked && input.active !== false)) throw new UserError("Choose an active user.");
    const values = { name: person.fullName, title: text(input.title, 80), stamp: text(input.stamp, 120, false), active: input.active !== false };
    const [saved] = await db.insert(signers).values({ ...values, userId: person.id })
      .onConflictDoUpdate({ target: [signers.tenantId, signers.userId], set: { ...values, updatedAt: new Date() } }).returning();
    await log(saved.id, saved.name, "", values.active ? "Authorised · " + values.title : "Withdrawn");
    return { id: saved.id };
  }
  if (!canSign(user)) throw new UserError("Signatures need Sales or Purchases access.", 403);
  if (action === "Revoke") {
    if (!validId(input.id)) throw new UserError("Choose a signature.");
    const [s] = await db.select().from(documentSignatures).where(eq(documentSignatures.id, input.id)).for("update");
    if (!s || !reachable(user, s.source as DocumentSource)) throw new UserError("Signature not found.", 404);
    if (s.signer !== user.id && user.role !== "admin") throw new UserError("Only the signer or an administrator can revoke a signature.", 403);
    if (s.revoked) throw new UserError("This signature is already revoked.", 409);
    const reason = text(input.reason, 250);
    await db.update(documentSignatures).set({ revoked: kampalaToday() + " · " + reason, revokedBy: actor }).where(eq(documentSignatures.id, s.id));
    await log(s.recordId, s.no, "Version " + s.version + " · " + s.signerName, "Revoked · " + reason);
    return { id: s.recordId };
  }
  if (action !== "Sign") throw new UserError("Unknown signature action.");
  const source = oneOf(input.source, documentSources, "Choose a document.");
  if (!validId(input.recordId) || !reachable(user, source)) throw new UserError("Document not found.", 404);
  const [me] = await db.select().from(signers).where(and(eq(signers.userId, user.id), eq(signers.active, true)));
  if (!me) throw new UserError("An administrator must authorise you to sign first.", 403);
  const doc = await currentDocument(db, source, input.recordId);
  if (!doc) throw new UserError("Document not found.", 404);
  if (!settledStatus(doc.status)) throw new UserError("A " + doc.status.toLowerCase() + " document cannot be signed.", 409);
  // The signer signs exactly what was on their screen.
  if (doc.hash !== input.hash) throw new UserError("The document changed while you were reading it. Review it again before signing.", 409);
  const [account] = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!account || !await verifyPassword(String(input.password ?? ""), account.passwordHash)) throw new UserError("Your password is not correct.", 400, "password");
  const earlier = await db.select().from(documentSignatures).where(and(eq(documentSignatures.source, source), eq(documentSignatures.recordId, doc.id)));
  const same = earlier.find(s => s.hash === doc.hash);
  if (earlier.some(s => s.hash === doc.hash && s.signer === user.id && !s.revoked)) throw new UserError("You already signed this version.", 409);
  const version = same?.version ?? Math.max(0, ...earlier.map(s => s.version)) + 1;
  const code = randomBytes(8).toString("hex").toUpperCase().replace(/(.{4})(?=.)/g, "$1-");
  const [saved] = await db.insert(documentSignatures).values({ source, recordId: doc.id, no: doc.snapshot.no, version, hash: doc.hash, snapshot: doc.snapshot,
    signer: user.id, signerName: actor, title: me.title, stamp: me.stamp, note: text(input.note, 250, false), code }).returning();
  await log(doc.id, doc.snapshot.no, "", "Signed version " + version + " · " + me.title);
  return { id: doc.id, code: saved.code, version };
}
