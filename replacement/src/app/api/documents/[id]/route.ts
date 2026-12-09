import {unseal} from "../../../../server/vault";
import { session, ready } from "../../../../server/hr";
import { visibleDocuments } from "../../../../server/documents";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await session();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const db = await ready();
  const { rows } = await db.query<{ file_name: string; storage_key: string }>(
    `select file_name, storage_key from hr_documents where ${visibleDocuments} and id = $3`,
    [user.id, user.role, (await params).id]
  );
  if (!rows[0]) return new Response("Document unavailable", { status: 404 });
  const { storage_key, file_name } = rows[0];
  const bytes = await readFile(path.join(path.resolve(process.env.STORAGE_DIR || "./data/documents"), path.basename(storage_key)));
  await db.query("insert into hr_events(actor,action,record) values($1,'document download',$2)",[user.id,(await params).id]);
  return new Response(new Uint8Array(storage_key.endsWith(".enc")?unseal(bytes):bytes), { headers: {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file_name),
    "Cache-Control": "private, no-store"
  } });
}

