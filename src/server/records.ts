import "server-only";
import { and, asc, count, desc, eq, gte, ilike, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { getDb, type Db } from "@/db/client";
import { changeLogEntries, departments, employees, employmentHistory, noSeries, users } from "@/db/schema";
import {
  accessTo,
  canDelete,
  canInsert,
  fieldVisible,
  fieldWritable,
  isEditable,
  isOwnRecord,
  permissionFor,
  tables,
  type FieldDef,
  type SessionUser,
  type TableDef,
} from "@/shared/meta";
import { validateField, type FieldValue } from "@/shared/validate";
import { UserError } from "./errors";
import { hooks, type HookCtx, type Row } from "./hooks";

export { UserError };

const physical: Record<string, PgTable> = {
  departments,
  employees,
  employmentHistory,
  users,
  noSeries,
  changeLog: changeLogEntries,
};

function resolve(tableId: string) {
  const def = tables[tableId];
  const t = physical[tableId];
  if (!def || !t) throw new UserError(`Table ${tableId} does not exist.`, 404);
  return { def, t, h: hooks[tableId] ?? {} };
}

function column(t: PgTable, name: string): PgColumn {
  return (t as unknown as Record<string, PgColumn>)[name];
}

const NONE = sql`false`;

/** Limits which records a user can reach: all, their department, or only their own. */
function scopeWhere(user: SessionUser, def: TableDef, t: PgTable): SQL | undefined {
  const scope = permissionFor(user.role, def.id)?.scope ?? "all";
  if (scope === "all") return undefined;
  const empField = def.scope?.employee;
  const own = empField && user.employeeNo ? eq(column(t, empField), user.employeeNo) : NONE;
  if (scope === "self") return own;
  const deptField = def.scope?.department;
  if (!deptField || !user.departmentCode) return own;
  return or(eq(column(t, deptField), user.departmentCode), own);
}

function requireRead(user: SessionUser, def: TableDef) {
  if (!accessTo(user.role, def.id)) throw new UserError(`You do not have permission to view ${def.caption} records.`, 403);
}

/** Only the fields this user may see leave the server. Secrets such as password hashes never do. */
function project(user: SessionUser, def: TableDef, row: Row): Row {
  const own = isOwnRecord(user, def, row);
  const extra = hooks[def.id]?.computed?.(row) ?? {};
  const full = { ...row, ...extra };
  const out: Row = { id: row.id };
  for (const f of def.fields) if (fieldVisible(user.role, def, f, own)) out[f.name] = full[f.name];
  return out;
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

const searchable = (f: FieldDef) => ["code", "text", "email", "phone", "lookup"].includes(f.type);

function buildWhere(user: SessionUser, def: TableDef, t: PgTable, p: ListParams): SQL | undefined {
  // Hidden fields can never be filtered, searched or sorted on, so they cannot be guessed.
  const visible = def.fields.filter((f) => fieldVisible(user.role, def, f));
  const parts: (SQL | undefined)[] = [scopeWhere(user, def, t)];
  for (const [name, value] of Object.entries(p.filters)) {
    const f = visible.find((x) => x.name === name);
    if (!f || value === "") continue;
    const c = column(t, name);
    if (f.type === "boolean") parts.push(eq(c, value === "true"));
    else if (f.type === "integer") parts.push(Number.isFinite(Number(value)) ? eq(c, Number(value)) : NONE);
    else if (f.type === "guid") parts.push(UUID.test(value) ? eq(c, value) : NONE);
    else if (f.type === "option" || f.type === "date") parts.push(eq(c, value));
    else if (f.type === "datetime") {
      if (value === "today") parts.push(gte(c, startOfKampalaDay()));
    } else parts.push(ilike(c, `%${escapeLike(value)}%`));
  }
  const q = p.q?.trim();
  if (q) parts.push(or(...visible.filter(searchable).map((f) => ilike(column(t, f.name), `%${escapeLike(q)}%`))));
  const real = parts.filter(Boolean) as SQL[];
  return real.length ? and(...real) : undefined;
}

export async function listRecords(user: SessionUser, tableId: string, p: ListParams) {
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  const db = await getDb();
  const where = buildWhere(user, def, t, p);
  const sortable = def.fields.find((f) => f.name === p.sort && fieldVisible(user.role, def, f) && column(t, f.name));
  const sortField = sortable?.name ?? def.keyField;
  const order = p.dir === "desc" ? desc(column(t, sortField)) : asc(column(t, sortField));
  const [rows, [{ total }]] = await Promise.all([
    db.select().from(t).where(where).orderBy(order, asc(column(t, "id"))).limit(p.limit).offset(p.offset),
    db.select({ total: count() }).from(t).where(where),
  ]);
  return { rows: (rows as Row[]).map((r) => project(user, def, r)), total };
}

async function fetchRow(db: Db, user: SessionUser, def: TableDef, t: PgTable, id: string): Promise<Row> {
  const missing = new UserError(`The ${def.caption.toLowerCase()} does not exist, or you do not have access to it.`, 404);
  if (!UUID.test(id)) throw missing;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(column(t, "id"), id), scopeWhere(user, def, t)));
  if (!row) throw missing;
  return row as Row;
}

export async function getRecord(user: SessionUser, tableId: string, id: string) {
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  return project(user, def, await fetchRow(await getDb(), user, def, t, id));
}

function asText(v: unknown) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function logValue(f: FieldDef | undefined, v: unknown) {
  // Identity and bank details are never copied into the change log.
  return f?.sensitivity === "restricted" ? (asText(v) ? "(hidden)" : "") : asText(v);
}

function isUniqueViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } };
  return err?.code === "23505" || err?.cause?.code === "23505";
}

function duplicate(def: TableDef, key: unknown) {
  const kf = def.fields.find((f) => f.name === def.keyField)!;
  return new UserError(`${def.caption} ${asText(key)} already exists. Choose another ${kf.caption}.`, 409, kf.name);
}

/** A lookup must point at an existing, unblocked record, like a TableRelation in Business Central. */
async function checkRelation(tx: Db, f: FieldDef, value: FieldValue) {
  if (f.type !== "lookup" || !f.relation || !value) return;
  const relDef = tables[f.relation.table];
  const relT = physical[f.relation.table];
  const [rel] = await tx.select().from(relT).where(eq(column(relT, f.relation.field), String(value)));
  if (!rel) throw new UserError(`${relDef.caption} ${value} does not exist.`, 400, f.name);
  if (relDef.blockedField && (rel as Row)[relDef.blockedField]) {
    throw new UserError(`${relDef.caption} ${value} is blocked and cannot be used.`, 400, f.name);
  }
}

export async function insertRecord(user: SessionUser, tableId: string, values: Record<string, unknown>) {
  const { def, t, h } = resolve(tableId);
  if (!canInsert(user.role, def)) throw new UserError(`You do not have permission to create ${def.caption.toLowerCase()} records.`, 403);
  const clean: Record<string, FieldValue> = {};
  for (const f of def.fields) {
    if (!isEditable(def, f) || !column(t, f.name)) continue;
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
    return await db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as Db;
      const ctx: HookCtx = { tx, user };
      for (const f of def.fields) await checkRelation(tx, f, clean[f.name] ?? null);
      await h.beforeInsert?.(ctx, clean);
      const [row] = (await tx.insert(t).values(clean).returning()) as Row[];
      await h.afterInsert?.(ctx, row);
      await tx.insert(changeLogEntries).values({
        tableId,
        recordId: row.id,
        recordKey: asText(row[def.keyField]),
        type: "Insert",
        userName: user.fullName,
      });
      return project(user, def, row);
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate(def, clean[def.keyField]);
    throw e;
  }
}

export async function modifyRecord(user: SessionUser, tableId: string, id: string, field: string, value: unknown) {
  const { def, t, h } = resolve(tableId);
  requireRead(user, def);
  const f = def.fields.find((x) => x.name === field);
  if (!f || !column(t, field)) throw new UserError(`${field} cannot be changed.`, 400, field);
  const r = validateField(f, value);
  if (r.error) throw new UserError(r.error, 400, field);
  const db = await getDb();
  try {
    return await db.transaction(async (rawTx) => {
      const tx = rawTx as unknown as Db;
      const old = await fetchRow(tx, user, def, t, id);
      if (!fieldWritable(user.role, def, f, isOwnRecord(user, def, old))) {
        throw new UserError(`You do not have permission to change ${f.caption}.`, 403, field);
      }
      if (asText(old[field]) === asText(r.value)) return project(user, def, old);
      await checkRelation(tx, f, r.value);
      const patch: Record<string, unknown> = { [field]: r.value, updatedAt: new Date() };
      const ctx: HookCtx = { tx, user };
      await h.beforeModify?.(ctx, old, field, r.value, patch);
      const [row] = (await tx.update(t).set(patch).where(eq(column(t, "id"), id)).returning()) as Row[];
      await h.afterModify?.(ctx, old, row, field);
      await tx.insert(changeLogEntries).values(
        Object.keys(patch)
          .filter((k) => k !== "updatedAt")
          .map((k) => {
            const pf = def.fields.find((x) => x.name === k);
            return {
              tableId,
              recordId: id,
              recordKey: asText(row[def.keyField]),
              type: "Modify",
              field: pf?.caption ?? k,
              oldValue: logValue(pf, old[k]),
              newValue: logValue(pf, row[k]),
              userName: user.fullName,
            };
          }),
      );
      return project(user, def, row);
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw duplicate(def, r.value);
    throw e;
  }
}

export async function deleteRecord(user: SessionUser, tableId: string, id: string) {
  const { def, t, h } = resolve(tableId);
  if (!canDelete(user.role, def)) throw new UserError(`You do not have permission to delete ${def.caption.toLowerCase()} records.`, 403);
  const db = await getDb();
  await db.transaction(async (rawTx) => {
    const tx = rawTx as unknown as Db;
    const old = await fetchRow(tx, user, def, t, id);
    await h.beforeDelete?.({ tx, user }, old);
    await tx.delete(t).where(eq(column(t, "id"), id));
    await tx.insert(changeLogEntries).values({
      tableId,
      recordId: id,
      recordKey: asText(old[def.keyField]),
      type: "Delete",
      userName: user.fullName,
    });
  });
}
