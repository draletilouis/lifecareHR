import "server-only";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { and, desc, eq } from "drizzle-orm";
import { getDb, withTenant, type Db } from "@/db/client";
import { applications, attachments, changeLogEntries } from "@/db/schema";
import type { SessionUser } from "@/shared/meta";
import { UserError } from "./errors";
import { assertAttachmentAccess } from "./records";
import { applyPublicly } from "./recruitment";
import { cleanFileName, sniffType } from "./fileTypes";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

function storageDir() {
  return process.env.STORAGE_DIR || path.join(process.cwd(), ".data", "files");
}

async function logFile(tx: Db, user: SessionUser, tableId: string, recordId: string, key: string, change: string, name: string) {
  await tx.insert(changeLogEntries).values({
    tableId,
    recordId,
    recordKey: key,
    type: "Modify",
    field: "Attachment",
    oldValue: change === "Removed" ? name : "",
    newValue: change === "Added" ? name : "",
    userName: user.fullName,
  });
}

export async function listAttachments(user: SessionUser, tableId: string, recordId: string) {
  return withTenant(user.tenantId, async (db) => {
    await assertAttachmentAccess(db, user, tableId, recordId, false);
    return db
      .select({
        id: attachments.id,
        fileName: attachments.fileName,
        contentType: attachments.contentType,
        size: attachments.size,
        uploadedBy: attachments.uploadedBy,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .where(and(eq(attachments.tableId, tableId), eq(attachments.recordId, recordId)))
      .orderBy(desc(attachments.createdAt));
  });
}

export async function addAttachment(user: SessionUser, tableId: string, recordId: string, file: File) {
  await withTenant(user.tenantId, (db) => assertAttachmentAccess(db, user, tableId, recordId, true));
  if (file.size === 0) throw new UserError("The file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new UserError("Files can be at most 10 MB.");
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf, file.name);
  if (!type) throw new UserError("Only PDF, Word (.docx), JPEG and PNG files can be attached.");
  // Each tenant's files are kept in a folder of their own.
  const storageKey = `${user.tenantId}/${randomUUID()}`;
  const fullPath = path.join(storageDir(), storageKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, buf, { flag: "wx" });
  try {
    return await withTenant(user.tenantId, async (tx) => {
      // Checked again inside the transaction that writes, so the record cannot change in between.
      const { key } = await assertAttachmentAccess(tx, user, tableId, recordId, true);
      const fileName = cleanFileName(file.name, type.ext);
      const [row] = await tx
        .insert(attachments)
        .values({
          tableId,
          recordId,
          fileName,
          contentType: type.contentType,
          size: buf.length,
          sha256: createHash("sha256").update(buf).digest("hex"),
          storageKey,
          uploadedBy: user.fullName,
        })
        .returning({ id: attachments.id, fileName: attachments.fileName });
      await logFile(tx, user, tableId, recordId, key, "Added", fileName);
      return row;
    });
  } catch (e) {
    await unlink(fullPath).catch(() => undefined); // no orphan file when the database refuses
    throw e;
  }
}

/** A CV sent with a public application. The application and its file are kept together or not at all. */
export async function applyWithFile(org: string, input: Record<string, unknown>, file: File | null) {
  const db = await getDb();
  if (!file || !file.size) return applyPublicly(db, org, input);
  if (file.size > 5 * 1024 * 1024) throw new UserError("Your CV can be at most 5 MB.");
  const buf = Buffer.from(await file.arrayBuffer()), type = sniffType(buf, file.name);
  if (!type || !["pdf", "docx"].includes(type.ext.replace(".", ""))) throw new UserError("Send your CV as a PDF or Word (.docx) file.");
  let fullPath = "";
  try {
    return await applyPublicly(db, org, input, async (tx, id) => {
      const [{ tenantId }] = await tx.select({ tenantId: applications.tenantId }).from(applications).where(eq(applications.id, id));
      const storageKey = `${tenantId}/${randomUUID()}`;
      fullPath = path.join(storageDir(), storageKey);
      await mkdir(path.dirname(fullPath), { recursive: true });
      await writeFile(fullPath, buf, { flag: "wx" });
      await tx.insert(attachments).values({ tableId: "applications", recordId: id, fileName: cleanFileName(file.name, type.ext), contentType: type.contentType, size: buf.length, sha256: createHash("sha256").update(buf).digest("hex"), storageKey, uploadedBy: "Careers page" });
    });
  } catch (e) {
    if (fullPath) await unlink(fullPath).catch(() => undefined);
    throw e;
  }
}

async function findAttachment(db: Db, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("The file does not exist.", 404);
  const [a] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!a) throw new UserError("The file does not exist.", 404);
  return a;
}

export async function readAttachment(user: SessionUser, id: string) {
  const a = await withTenant(user.tenantId, async (db) => {
    const found = await findAttachment(db, id);
    await assertAttachmentAccess(db, user, found.tableId, found.recordId, false);
    return found;
  });
  const buf = await readFile(path.join(storageDir(), a.storageKey)).catch(() => {
    throw new UserError("The file is missing from storage. Contact the administrator.", 410);
  });
  if (createHash("sha256").update(buf).digest("hex") !== a.sha256) {
    throw new UserError("The stored file does not match its checksum and was not sent. Contact the administrator.", 409);
  }
  return { buf, fileName: a.fileName, contentType: a.contentType };
}

export async function deleteAttachment(user: SessionUser, id: string) {
  const a = await withTenant(user.tenantId, async (tx) => {
    const found = await findAttachment(tx, id);
    const { key } = await assertAttachmentAccess(tx, user, found.tableId, found.recordId, true);
    await tx.delete(attachments).where(eq(attachments.id, id));
    await logFile(tx, user, found.tableId, found.recordId, key, "Removed", found.fileName);
    return found;
  });
  await unlink(path.join(storageDir(), a.storageKey)).catch(() => undefined);
}
