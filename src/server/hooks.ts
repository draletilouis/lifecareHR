import "server-only";
import { and, count, eq, ne } from "drizzle-orm";
import type { Db } from "@/db/client";
import { employees, employmentHistory, sessions, users } from "@/db/schema";
import { fieldOf, tables, type SessionUser } from "@/shared/meta";
import { displayValue, kampalaToday, type FieldValue } from "@/shared/validate";
import { getNextNo } from "./noSeries";
import { UserError } from "./errors";

export type Row = Record<string, unknown> & { id: string };

export interface HookCtx {
  tx: Db;
  user: SessionUser;
}

/** Table triggers, like OnInsert / OnValidate / OnDelete in Business Central. */
export interface TableHooks {
  beforeInsert?(ctx: HookCtx, values: Record<string, FieldValue>): Promise<void>;
  afterInsert?(ctx: HookCtx, row: Row): Promise<void>;
  /** Add any extra columns to change to `patch`. Throw a UserError to refuse the change. */
  beforeModify?(ctx: HookCtx, old: Row, field: string, value: FieldValue, patch: Record<string, unknown>): Promise<void>;
  afterModify?(ctx: HookCtx, old: Row, row: Row, field: string): Promise<void>;
  beforeDelete?(ctx: HookCtx, old: Row): Promise<void>;
  /** Values shown to users that are worked out rather than stored. */
  computed?(row: Row): Record<string, unknown>;
}

function composeName(r: Record<string, unknown>) {
  return [r.firstName, r.middleName, r.lastName].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
}

const historyEvents: Record<string, string> = {
  departmentCode: "Transfer",
  jobTitle: "Job change",
  status: "Status change",
  managerNo: "Manager change",
};

async function addHistory(ctx: HookCtx, row: Row, type: string, oldValue: string, newValue: string, effectiveDate?: string | null) {
  await ctx.tx.insert(employmentHistory).values({
    employeeNo: String(row.no),
    employeeName: String(row.fullName ?? ""),
    effectiveDate: effectiveDate || kampalaToday(),
    type,
    oldValue,
    newValue,
    userName: ctx.user.fullName,
  });
}

const employeeHooks: TableHooks = {
  async beforeInsert(ctx, values) {
    values.no = await getNextNo(ctx.tx, "EMP");
    values.fullName = composeName(values);
    values.status ||= "active";
  },
  async afterInsert(ctx, row) {
    const what = [row.jobTitle, row.departmentCode].filter(Boolean).join(", ");
    await addHistory(ctx, row, "Hired", "", what, row.employmentDate as string | null);
  },
  async beforeModify(ctx, old, field, value, patch) {
    if (field === "firstName" || field === "middleName" || field === "lastName") {
      patch.fullName = composeName({ ...old, [field]: value });
    }
    if (field === "managerNo" && value && value === old.no) {
      throw new UserError("An employee cannot report to themselves.", 400, field);
    }
    if (field === "status" && value === "terminated" && !old.terminationDate) {
      patch.terminationDate = kampalaToday();
    }
    if (field === "terminationDate" && value && old.employmentDate && String(value) < String(old.employmentDate)) {
      throw new UserError("The termination date cannot be before the employment date.", 400, field);
    }
    if (field === "employmentDate" && value && old.terminationDate && String(value) > String(old.terminationDate)) {
      throw new UserError("The employment date cannot be after the termination date.", 400, field);
    }
  },
  async afterModify(ctx, old, row, field) {
    const event = historyEvents[field];
    if (!event) return;
    const f = fieldOf(tables.employees, field);
    await addHistory(ctx, row, event, displayValue(f, old[field]), displayValue(f, row[field]));
  },
  async beforeDelete(ctx, old) {
    const [{ n: linked }] = await ctx.tx.select({ n: count() }).from(users).where(eq(users.employeeNo, String(old.no)));
    if (linked) throw new UserError(`Employee ${old.no} has a user account. Remove the link on the user first, or set the status to Terminated instead.`);
    const [{ n: reports }] = await ctx.tx.select({ n: count() }).from(employees).where(eq(employees.managerNo, String(old.no)));
    if (reports) throw new UserError(`${reports} employee(s) report to ${old.no}. Change who they report to first.`);
  },
};

const departmentHooks: TableHooks = {
  async beforeModify(ctx, old, field) {
    if (field !== "code") return;
    const [{ n }] = await ctx.tx.select({ n: count() }).from(employees).where(eq(employees.departmentCode, String(old.code)));
    if (n) throw new UserError(`Department ${old.code} has ${n} employee(s), so its code cannot change.`, 400, field);
  },
  async beforeDelete(ctx, old) {
    const [{ n }] = await ctx.tx.select({ n: count() }).from(employees).where(eq(employees.departmentCode, String(old.code)));
    if (n) throw new UserError(`Department ${old.code} has ${n} employee(s). Move them to another department first, or block it.`);
  },
};

const userHooks: TableHooks = {
  computed(row) {
    return { hasPassword: !!row.passwordHash };
  },
  async beforeModify(ctx, old, field, value) {
    const self = old.id === ctx.user.id;
    if (self && field === "blocked" && value) throw new UserError("You cannot block your own account.", 400, field);
    if (self && field === "role" && value !== "admin") throw new UserError("You cannot remove your own administrator role.", 400, field);
    if (field === "employeeNo" && value) {
      const [taken] = await ctx.tx
        .select({ email: users.email })
        .from(users)
        .where(and(eq(users.employeeNo, String(value)), ne(users.id, old.id)));
      if (taken) throw new UserError(`Employee ${value} is already linked to ${taken.email}.`, 400, field);
    }
  },
  async afterModify(ctx, old, _row, field) {
    // A changed role, link or block takes effect at once: the user signs in again.
    if (field === "role" || field === "blocked" || field === "employeeNo" || field === "email") {
      await ctx.tx.delete(sessions).where(eq(sessions.userId, old.id));
    }
  },
  async beforeDelete(ctx, old) {
    if (old.id === ctx.user.id) throw new UserError("You cannot delete your own account.");
  },
};

export const hooks: Record<string, TableHooks> = {
  employees: employeeHooks,
  departments: departmentHooks,
  users: userHooks,
};
