import "server-only";
import { purchaseAttachment } from "./purchases";
import { inventoryAttachment } from "./inventory";
import { guard } from "./modules";
import { workRecord } from "./work";
import { claimAttachment } from "./expenses";
import { applicationAttachment } from "./recruitment";
import { ownership, visibleField } from "@/shared/modules";
import { notInArray, and, asc, count, desc, eq, gte, ilike, lt, lte, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { withTenant, type Db } from "@/db/client";
import { changeLogEntries, contracts, departments, employees, employmentHistory, noSeries, users, vendors } from "@/db/schema";
import {
  accessTo,
  actionAvailable,
  attachmentsVisible,
  canRunAction,
  canWrite,
  relationFor,
  canDelete,
  canInsert,
  fieldVisible,
  fieldWritable,
  isEditable,
  isManualKey,
  isOwnRecord,
  isUnlocked,
  permissionFor,
  tables,
  type FieldDef,
  type SessionUser,
  type TableDef,
} from "@/shared/meta";
import { kampalaToday, validateField, type FieldValue } from "@/shared/validate";
import { UserError } from "./errors";
import { assignNo } from "./noSeries";
import { hooks, type HookCtx, type Row } from "./hooks";
import { addDays } from "@/shared/contracts";

export { UserError };

const physical: Record<string, PgTable> = {
  departments,
  employees,
  employmentHistory,
  users,
  vendors,
  contracts,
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

/** What HR reads in the change log. Everything else there is for administrators, including modules added later. */
const hrTables = ["employees", "departments", "employmentHistory", "vendors", "contracts", "performance", "recruitment", "lifecycle"];

/** Limits which records a user can reach: all, their department, or only their own. */
function scopeWhere(user: SessionUser, def: TableDef, t: PgTable): SQL | undefined {
  if (def.id === "changeLog") {
    const hidden = Object.keys(ownership).filter(key => !user.modules.includes(ownership[key]) || (!hrTables.includes(key) && user.role !== "admin"));
    return hidden.length ? notInArray(changeLogEntries.tableId, hidden) : undefined;
  }
  if (def.id === "noSeries") {
    const hidden = [...(user.modules.includes("people") ? [] : ["EMP"]), ...(user.modules.includes("contracts") ? [] : ["CTR", "CON"]), "STKITEM", "STKDOC", "WORK"];
    return notInArray(noSeries.code, hidden);
  }
  const scope = permissionFor(user.role, def.id)?.scope ?? "all";
  if (scope === "all") return undefined;
  const empField = def.scope?.employee;
  const own =
    empField && user.employeeNo
      ? and(eq(column(t, empField), user.employeeNo), ...Object.entries(def.scope?.employeeWhen ?? {}).map(([k, v]) => eq(column(t, k), v)))!
      : NONE;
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
  for (const f of def.fields) if (visibleField(user, def.id, f.name) && fieldVisible(user.role, def, f, own)) out[f.name] = full[f.name];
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
  const visible = def.fields.filter((f) => visibleField(user, def.id, f.name) && fieldVisible(user.role, def, f));
  const parts: (SQL | undefined)[] = [scopeWhere(user, def, t)];
  for (const [name, value] of Object.entries(p.filters)) {
    if (def.id === "employees" && name === "profile" && value === "incomplete") {
      parts.push(or(eq(employees.firstName, ""), eq(employees.lastName, ""), eq(employees.departmentCode, ""), eq(employees.jobTitle, ""), sql`${employees.employmentDate} is null`));
      continue;
    }
    const f = visible.find((x) => x.name === name);
    if (!f || value === "" || !column(t, name)) continue;
    const c = column(t, name);
    if (f.type === "boolean") parts.push(eq(c, value === "true"));
    else if (f.type === "integer") parts.push(Number.isFinite(Number(value)) ? eq(c, Number(value)) : NONE);
    else if (f.type === "guid") parts.push(UUID.test(value) ? eq(c, value) : NONE);
    else if (f.type === "date") {
      const today = kampalaToday();
      if (value === "next30") parts.push(and(gte(c, today), lte(c, addDays(today, 30))));
      else if (value === "past") parts.push(lt(c, today));
      else parts.push(/^\d{4}-\d{2}-\d{2}$/.test(value) ? eq(c, value) : NONE);
    } else if (f.type === "option") parts.push(eq(c, value));
    else if (f.type === "datetime") {
      if (value === "today") parts.push(gte(c, startOfKampalaDay()));
    } else parts.push(ilike(c, `%${escapeLike(value)}%`));
  }
  const q = p.q?.trim();
  if (q) parts.push(or(...visible.filter((f) => searchable(f) && column(t, f.name)).map((f) => ilike(column(t, f.name), `%${escapeLike(q)}%`))));
  const real = parts.filter(Boolean) as SQL[];
  return real.length ? and(...real) : undefined;
}

export async function listRecords(user: SessionUser, tableId: string, p: ListParams) {
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  const where = buildWhere(user, def, t, p);
  const sortable = def.fields.find((f) => f.name === p.sort && visibleField(user, def.id, f.name) && fieldVisible(user.role, def, f) && column(t, f.name));
  const sortField = sortable?.name ?? def.keyField;
  const order = p.dir === "desc" ? desc(column(t, sortField)) : asc(column(t, sortField));
  return withTenant(user.tenantId, async (db) => {
    await guard(db, user, tableId);
    const rows = await db.select().from(t).where(where).orderBy(order, asc(column(t, "id"))).limit(p.limit).offset(p.offset);
    const [{ total }] = await db.select({ total: count() }).from(t).where(where);
    return { rows: (rows as Row[]).map((r) => project(user, def, r)), total };
  });
}

async function fetchRow(db: Db, user: SessionUser, def: TableDef, t: PgTable, id: string): Promise<Row> {
  await guard(db, user, def.id);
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
  return project(user, def, await withTenant(user.tenantId, (db) => fetchRow(db, user, def, t, id)));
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
  return new UserError(`${def.caption} ${asText(key)} already exists. Choose another ${kf.caption.replace(/\.$/, "")}.`, 409, kf.name);
}

/** A lookup must point at an existing, unblocked record, like a TableRelation in Business Central. */
async function checkRelation(tx: Db, f: FieldDef, value: FieldValue, row: Record<string, unknown>) {
  const relation = relationFor(f, row);
  if (f.type !== "lookup" || !relation || !value) return;
  const relDef = tables[relation.table];
  const relT = physical[relation.table];
  const [rel] = await tx.select().from(relT).where(eq(column(relT, relation.field), String(value)));
  if (!rel) throw new UserError(`${relDef.caption} ${value} does not exist.`, 400, f.name);
  if (relDef.blockedField && (rel as Row)[relDef.blockedField]) {
    throw new UserError(`${relDef.caption} ${value} is blocked and cannot be used.`, 400, f.name);
  }
}

/** The No. of a new numbered record: typed by the user (manual series) or the next free number (automatic series). */
async function numberRecord(tx: Db, def: TableDef, t: PgTable, typed: string): Promise<string> {
  const key = column(t, def.keyField);
  const taken = async (no: string) => (await tx.select({ key }).from(t).where(eq(key, no)).limit(1)).length > 0;
  const kf = def.fields.find((f) => f.name === def.keyField)!;
  const no = await assignNo(tx, def.noSeries!, typed, taken, kf);
  if (typed && (await taken(no))) throw duplicate(def, no);
  return no;
}

export async function insertRecord(user: SessionUser, tableId: string, values: Record<string, unknown>) {
  const { def, t, h } = resolve(tableId);
  if (!canInsert(user.role, def)) throw new UserError(`You do not have permission to create ${def.caption.toLowerCase()} records.`, 403);
  const clean: Record<string, FieldValue> = {};
  for (const f of def.fields) {
    if (!(isEditable(def, f) || isManualKey(def, f)) || !column(t, f.name)) continue;
    const isKey = f.name === def.keyField;
    const given = values[f.name];
    if ((!isKey || def.noSeries) && !f.required && (given === undefined || given === "" || given === null)) continue;
    const r = validateField(f, given);
    if (r.error) throw new UserError(r.error, 400, f.name);
    clean[f.name] = r.value;
  }
  try {
    return await withTenant(user.tenantId, async (tx) => {
      await guard(tx, user, tableId);
      if(tableId==="users"&&clean.payrollRole&&!user.modules.includes("payroll")) throw new UserError("Payroll is disabled.",403);
      if(tableId==="users" && clean.financeRole && !user.modules.includes("finance")) throw new UserError("Finance is disabled.",403);
      if (tableId === "users" && clean.inventoryRole && !user.modules.includes("inventory")) throw new UserError("Inventory is disabled.",403);
      if (tableId === "users" && clean.employeeNo && !user.modules.includes("people")) throw new UserError("People is disabled.", 403);
      if (tableId === "noSeries" && ["STKITEM","STKDOC","WORK","EMP","CTR","CON"].includes(String(clean.code))) throw new UserError("Reserved number series.");
      const ctx: HookCtx = { tx, user };
      for (const f of def.fields) await checkRelation(tx, f, clean[f.name] ?? null, clean);
      if (def.noSeries) clean[def.keyField] = await numberRecord(tx, def, t, asText(clean[def.keyField]));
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
  try {
    return await withTenant(user.tenantId, async (tx) => {
      const old = await fetchRow(tx, user, def, t, id);
      if (tableId === "noSeries" && field === "code" && ["WORK","STKITEM","STKDOC"].includes(String(r.value))) throw new UserError("Reserved number series.");
      if (!visibleField(user, tableId, field)) throw new UserError("The module is disabled.", 403);
      if (!fieldWritable(user.role, def, f, isOwnRecord(user, def, old), old)) {
        if (!isUnlocked(def, old)) throw new UserError(`${def.caption} ${asText(old[def.keyField])} is ${asText(old[def.lock!.field])} and can no longer be changed.`, 409, field);
        throw new UserError(`You do not have permission to change ${f.caption}.`, 403, field);
      }
      if (asText(old[field]) === asText(r.value)) return project(user, def, old);
      await checkRelation(tx, f, r.value, { ...old, [field]: r.value });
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
  await withTenant(user.tenantId, async (tx) => {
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

/** Runs a process action such as Activate or Renew in one transaction, and records it in the change log. */
export async function runAction(user: SessionUser, tableId: string, id: string, actionId: string, rawParams: Record<string, unknown>) {
  const { def, t, h } = resolve(tableId);
  requireRead(user, def);
  const action = def.actions?.find((a) => a.id === actionId);
  const run = h.actions?.[actionId];
  if (!action || !run) throw new UserError(`${def.caption} has no action ${actionId}.`, 404);
  if (!canRunAction(user.role, def, action)) throw new UserError(`You do not have permission to ${action.caption.toLowerCase()} ${def.caption.toLowerCase()}s.`, 403);
  const params: Record<string, FieldValue> = {};
  for (const p of action.params ?? []) {
    const r = validateField(p, rawParams[p.name]);
    if (r.error) throw new UserError(r.error, 400, p.name);
    if (p.required && (r.value === null || r.value === "")) throw new UserError(`${p.caption} must have a value.`, 400, p.name);
    params[p.name] = r.value;
  }
  return withTenant(user.tenantId, async (tx) => {
    // Lock the row so two people cannot activate or renew the same record at once.
    await tx.execute(sql`select 1 from ${t} where id = ${id} for update`);
    const row = await fetchRow(tx, user, def, t, id);
    if (!actionAvailable(action, row)) {
      throw new UserError(`${action.caption} is not possible: ${def.caption.toLowerCase()} ${asText(row[def.keyField])} is ${asText(row.status)}.`, 409);
    }
    const result = await run({ tx, user }, row, params);
    if (result.openId) {
      const [made] = await tx.select().from(t).where(eq(column(t, "id"), result.openId));
      if (made) {
        await tx.insert(changeLogEntries).values({
          tableId,
          recordId: result.openId,
          recordKey: asText((made as Row)[def.keyField]),
          type: "Insert",
          newValue: `${action.caption} of ${asText(row[def.keyField])}`,
          userName: user.fullName,
        });
      }
    }
    await tx.insert(changeLogEntries).values({
      tableId,
      recordId: id,
      recordKey: asText(row[def.keyField]),
      type: "Action",
      field: action.caption,
      newValue: Object.values(params).map(asText).join(" · "),
      userName: user.fullName,
    });
    const after = await fetchRow(tx, user, def, t, id);
    return { record: project(user, def, after), openId: result.openId, message: result.message };
  });
}

/**
 * Checks that the user may reach a record's attachments: read needs the record in scope and the right to see
 * restricted details (or their own record); write needs modify rights on the table.
 */
export async function assertAttachmentAccess(db: Db, user: SessionUser, tableId: string, recordId: string, write: boolean) {
  if (tableId === "purchases") return purchaseAttachment(db,user,recordId,write);
  if (tableId === "expenses") return claimAttachment(db,user,recordId,write);
  if (tableId === "applications") return applicationAttachment(db,user,recordId,write);
  if (tableId === "inventory" || tableId === "stockJournal") return inventoryAttachment(db,user,tableId,recordId,write);
  if (tableId === "tasks") {
    await guard(db, user, tableId);
    const item = await workRecord(db, user, recordId);
    if (write && (item.status === "Closed" || item.status === "Awaiting approval" || ![item.creator, item.assignee].includes(user.id))) {
      throw new UserError("Attachments are locked.", 403);
    }
    return { key: item.no };
  }
  const { def, t } = resolve(tableId);
  requireRead(user, def);
  if (!def.attachments) throw new UserError(`${def.caption} records do not take attachments.`, 400);
  const row = await fetchRow(db, user, def, t, recordId);
  if (!attachmentsVisible(user.role, def, isOwnRecord(user, def, row))) {
    throw new UserError(`You do not have permission to see the files of this ${def.caption.toLowerCase()}.`, 403);
  }
  if (write && !canWrite(user.role, def)) throw new UserError(`You do not have permission to change the files of this ${def.caption.toLowerCase()}.`, 403);
  return { def, row, key: asText(row[def.keyField]) };
}
