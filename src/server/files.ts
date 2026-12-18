import "server-only";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { and, desc, eq } from "drizzle-orm";
import { getDb, type Db } from "@/db/client";
import { attachments, changeLogEntries } from "@/db/schema";
import type { SessionUser } from "@/shared/meta";
import { UserError } from "./errors";
import { assertAttachmentAccess } from "./records";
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
  await assertAttachmentAccess(user, tableId, recordId, false);
  const db = await getDb();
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
}

export async function addAttachment(user: SessionUser, tableId: string, recordId: string, file: File) {
  const { key } = await assertAttachmentAccess(user, tableId, recordId, true);
  if (file.size === 0) throw new UserError("The file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new UserError("Files can be at most 10 MB.");
  const buf = Buffer.from(await file.arrayBuffer());
  const type = sniffType(buf, file.name);
  if (!type) throw new UserError("Only PDF, Word (.docx), JPEG and PNG files can be attached.");
  const storageKey = randomUUID();
  const dir = storageDir();
  await mkdir(dir, { recursive: true });
  const fullPath = path.join(dir, storageKey);
  await writeFile(fullPath, buf, { flag: "wx" });
  try {
    const db = await getDb();
    return await db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as Db;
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

async function findAttachment(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("The file does not exist.", 404);
  const db = await getDb();
  const [a] = await db.select().from(attachments).where(eq(attachments.id, id));
  if (!a) throw new UserError("The file does not exist.", 404);
  return a;
}

export async function readAttachment(user: SessionUser, id: string) {
  const a = await findAttachment(id);
  await assertAttachmentAccess(user, a.tableId, a.recordId, false);
  const buf = await readFile(path.join(storageDir(), a.storageKey)).catch(() => {
    throw new UserError("The file is missing from storage. Contact the administrator.", 410);
  });
  if (createHash("sha256").update(buf).digest("hex") !== a.sha256) {
    throw new UserError("The stored file does not match its checksum and was not sent. Contact the administrator.", 409);
  }
  return { buf, fileName: a.fileName, contentType: a.contentType };
}

export async function deleteAttachment(user: SessionUser, id: string) {
  const a = await findAttachment(id);
  const { key } = await assertAttachmentAccess(user, a.tableId, a.recordId, true);
  const db = await getDb();
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    await tx.delete(attachments).where(eq(attachments.id, id));
    await logFile(tx, user, a.tableId, a.recordId, key, "Removed", a.fileName);
  });
  await unlink(path.join(storageDir(), a.storageKey)).catch(() => undefined);
}
