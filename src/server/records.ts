import "server-only";
import { and, asc, count, desc, eq, gte, ilike, or, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, type Db } from "@/db/client";
import { changeLogEntries, departments, noSeries } from "@/db/schema";
import { accessTo, canWrite, isEditable, tables, type RoleDef, type TableDef } from "@/shared/meta";
import { validateField, type FieldValue } from "@/shared/validate";

/** An error the user can fix. Shown as the message on the page or under the field. */
export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
    public field?: string,
  ) {
    super(message);
  }
}

type Row = Record<string, unknown> & { id: string };

const physical: Record<string, PgTable> = {
  departments,
  noSeries,
  changeLog: changeLogEntries,
};

function resolve(tableId: string) {
  const def = tables[tableId];
  const t = physical[tableId];
  if (!def || !t) throw new UserError(`Table ${tableId} does not exist.`, 404);
  return { def, t };
}

function column(t: PgTable, name: string): PgColumn {
  return (t as unknown as Record<string, PgColumn>)[name];
}

function requireRead(user: RoleDef, def: TableDef) {
  if (!accessTo(user.id, def.id)) throw new UserError(`You do not have permission to view ${def.caption} records.`, 403);
}

function requireWrite(user: RoleDef, def: TableDef) {
  if (!canWrite(user.id, def)) throw new UserError(`You do not have permission to change ${def.caption} records.`, 403);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function startOfKampalaDay(now = new Date()) {
  const offset = 3 * 3600_000; // Africa/Kampala is UTC+3 all year
  const k = new Date(now.getTime() + offset);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - offset);
}

export interface ListParams {
  q?: string;
  sort?: string;
  dir?: "asc" | "desc";
  filters: Record<string, string>;
  limit: number;
  offset: number;
}

function buildWhere(def: TableDef, t: PgTable, p: ListParams): SQL | undefined {
  const parts: (SQL | undefined)[] = [];
  for (const [name, value] of Object.entries(p.filters)) {
    const f = def.fields.find((x) => x.name === name);
    if (!f || value === "") continue;
    const c = column(t, name);
    if (f.type === "boolean") parts.push(eq(c, value === "true"));
    else if (f.type === "integer") parts.push(eq(c, Number(value)));
    else if (f.type === "guid") parts.push(UUID.test(value) ? eq(c, value) : eq(c, "00000000-0000-0000-0000-000000000000"));
    else if (f.type === "datetime") {
      if (value === "today") parts.push(gte(c, startOfKampalaDay()));
    } else parts.push(ilike(c, `%${escapeLike(value)}%`));
  }
  const q = p.q?.trim();
  if (q) {
    const text = def.fields.filter((f) => f.type === "code" || f.type === "text");
    parts.push(or(...text.map((f) => ilike(column(t, f.name), `%${escapeLike(q)}%`))));
  }
  const real = parts.filter(Boolean) as SQL[];
  return real.length ? and(...real) : undefined;
}

export async function listRecords(user: RoleDef, tableId: string, p: ListParams) {
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  const db = await getDb();
  const where = buildWhere(def, t, p);
  const sortField = def.fields.find((f) => f.name === p.sort)?.name ?? def.keyField;
  const order = p.dir === "desc" ? desc(column(t, sortField)) : asc(column(t, sortField));
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(t).where(where).orderBy(order, asc(column(t, "id"))).limit(p.limit).offset(p.offset),
    db.select({ total: count() }).from(t).where(where),
  ]);
  return { rows: rows as Row[], total };
}

export async function getRecord(user: RoleDef, tableId: string, id: string) {
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  return fetchRow(await getDb(), def, t, id);
}

async function fetchRow(db: Db, def: TableDef, t: PgTable, id: string): Promise<Row> {
  if (!UUID.test(id)) throw new UserError(`The ${def.caption} record does not exist.`, 404);
  const [row] = await db.select().from(t).where(eq(column(t, "id"), id));
  if (!row) throw new UserError(`The ${def.caption} record does not exist. It may have been deleted.`, 404);
  return row as Row;
}

function asText(v: unknown) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

function duplicate(def: TableDef, key: unknown) {
  const kf = def.fields.find((f) => f.name === def.keyField)!;
  return new UserError(`${def.caption} ${asText(key)} already exists. Choose another ${kf.caption}.`, 409, kf.name);
}

export async function insertRecord(user: RoleDef, tableId: string, values: Record<string, unknown>) {
  const { def, t } = resolve(tableId);
  requireWrite(user, def);
  const clean: Record<string, FieldValue> = {};
  for (const f of def.fields) {
    if (!isEditable(def, f)) continue;
    // Like Business Central, only the key is needed to create a record; other mandatory fields are flagged on the card.
    const isKey = f.name === def.keyField;
    const given = values[f.name];
    if (!isKey && (given === undefined || given === "" || given === null)) continue;
    const r = validateField(f, given);
    if (r.error) throw new UserError(r.error, 400, f.name);
    clean[f.name] = r.value;
  }
  const db = await getDb();
  try {
    return await db.transaction(async (tx) => {
      const [row] = (await tx.insert(t).values(clean).returning()) as Row[];
      await tx.insert(changeLogEntries).values({
        tableId,
        recordId: row.id,
        recordKey: asText(row[def.keyField]),
        type: "Insert",
        userName: user.userName,
      });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate(def, clean[def.keyField]);
    throw e;
  }
}

export async function modifyRecord(user: RoleDef, tableId: string, id: string, field: string, value: unknown) {
  const { def, t } = resolve(tableId);
  requireWrite(user, def);
  const f = def.fields.find((x) => x.name === field);
  if (!f || !isEditable(def, f)) throw new UserError(`${f?.caption ?? field} cannot be changed.`, 400, field);
  const r = validateField(f, value);
  if (r.error) throw new UserError(r.error, 400, field);
  const db = await getDb();
  try {
    return await db.transaction(async (tx) => {
      const old = await fetchRow(tx as unknown as Db, def, t, id);
      if (asText(old[field]) === asText(r.value)) return old;
      const [row] = (await tx
        .update(t)
        .set({ [field]: r.value, updatedAt: new Date() })
        .where(eq(column(t, "id"), id))
        .returning()) as Row[];
      await tx.insert(changeLogEntries).values({
        tableId,
        recordId: id,
        recordKey: asText(row[def.keyField]),
        type: "Modify",
        field: f.caption,
        oldValue: asText(old[field]),
        newValue: asText(r.value),
        userName: user.userName,
      });
      return row;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate(def, r.value);
    throw e;
  }
}

export async function deleteRecord(user: RoleDef, tableId: string, id: string) {
  const { def, t } = resolve(tableId);
  requireWrite(user, def);
  const db = await getDb();
  await db.transaction(async (tx) => {
    const old = await fetchRow(tx as unknown as Db, def, t, id);
    await tx.delete(t).where(eq(column(t, "id"), id));
    await tx.insert(changeLogEntries).values({
      tableId,
      recordId: id,
      recordKey: asText(old[def.keyField]),
      type: "Delete",
      userName: user.userName,
    });
  });
}
