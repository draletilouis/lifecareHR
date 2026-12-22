import "server-only";
import { and, count, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { applications, vendors, contracts, employees, employmentHistory, lifecycleCases, payProfiles, performanceGoals, performanceReviews, timeEntries, sessions, users, workItems } from "@/db/schema";
import { fieldOf, tables, type SessionUser } from "@/shared/meta";
import { displayValue, kampalaToday, type FieldValue } from "@/shared/validate";
import { settings } from "./modules";
import { getNextNo } from "./noSeries";
import { UserError } from "./errors";
import { addDays, expiryText } from "@/shared/contracts";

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
  /** Process actions (Activate, Renew…). Return openId to send the user to a newly created record. */
  actions?: Record<string, (ctx: HookCtx, row: Row, params: Record<string, FieldValue>) => Promise<{ openId?: string; message?: string }>>;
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
    const [profile]=await ctx.tx.select({id:payProfiles.id}).from(payProfiles).where(eq(payProfiles.employee,old.id)).limit(1);
    if(profile)throw new UserError("This employee has payroll history. Set their status to Terminated instead.");
    for(const [table,column] of [[timeEntries,timeEntries.employee],[performanceGoals,performanceGoals.employee],[performanceReviews,performanceReviews.employee],[lifecycleCases,lifecycleCases.employee],[applications,applications.employee]] as const){
      const [used]=await ctx.tx.select({n:count()}).from(table).where(eq(column,old.id));
      if(used.n)throw new UserError("This employee has HR records. Set their status to Terminated instead.");
    }
    const [{ n: linked }] = await ctx.tx.select({ n: count() }).from(users).where(eq(users.employeeNo, String(old.no)));
    if (linked) throw new UserError(`Employee ${old.no} has a user account. Remove the link on the user first, or set the status to Terminated instead.`);
    const [{ n: reports }] = await ctx.tx.select({ n: count() }).from(employees).where(eq(employees.managerNo, String(old.no)));
    if (reports) throw new UserError(`${reports} employee(s) report to ${old.no}. Change who they report to first.`);
    const [{ n: deals }] = await ctx.tx
      .select({ n: count() })
      .from(contracts)
      .where(and(eq(contracts.partyType, "employee"), eq(contracts.partyNo, String(old.no))));
    if (deals) throw new UserError(`Employee ${old.no} has ${deals} contract(s). Set the status to Terminated instead of deleting.`);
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

/** The organisation's plan can cap active users. One at a time per organisation, so two people cannot both take the last place. */
async function userPlace(ctx: HookCtx) {
  const { userLimit } = await settings(ctx.tx);
  if (!userLimit) return;
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${ctx.user.tenantId}, 1))`);
  const [{ n }] = await ctx.tx.select({ n: count() }).from(users).where(eq(users.blocked, false));
  if (n >= userLimit) throw new UserError(`Your plan allows ${userLimit} active users. Block an account you no longer need, or ask Lefori to change the plan.`, 409);
}

const userHooks: TableHooks = {
  async beforeInsert(ctx, values) {
    if (!values.blocked) await userPlace(ctx);
  },
  computed(row) {
    return { hasPassword: !!row.passwordHash };
  },
  async beforeModify(ctx, old, field, value) {
    if (field === "blocked" && !value && old.blocked) await userPlace(ctx);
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
    if (field === "payrollRole" || field === "financeRole" || field === "inventoryRole" || field === "role" || field === "blocked" || field === "employeeNo" || field === "email") {
      await ctx.tx.delete(sessions).where(eq(sessions.userId, old.id));
    }
  },
  async beforeDelete(ctx, old) {
    if (old.id === ctx.user.id) throw new UserError("You cannot delete your own account.");
    const [linked] = await ctx.tx.select({id:workItems.id}).from(workItems)
      .where(or(eq(workItems.creator,old.id),eq(workItems.assignee,old.id))).limit(1);
    if (linked) throw new UserError("This account has a work history. Block it instead of deleting it.");
  },
};

export const hooks: Record<string, TableHooks> = {
  employees: employeeHooks,
  departments: departmentHooks,
  users: userHooks,
};

// ---------------- Contracts and vendors ----------------

async function lookupParty(tx: Db, partyType: string, partyNo: string) {
  if (partyType === "employee") {
    const [e] = await tx
      .select({ name: employees.fullName, dept: employees.departmentCode, status: employees.status })
      .from(employees)
      .where(eq(employees.no, partyNo));
    return e ? { name: e.name, dept: e.dept, unusable: e.status === "terminated" ? `Employee ${partyNo} is terminated.` : "" } : undefined;
  }
  const [c] = await tx
    .select({ name: vendors.name, dept: vendors.departmentCode, blocked: vendors.blocked })
    .from(vendors)
    .where(eq(vendors.no, partyNo));
  return c ? { name: c.name, dept: c.dept, unusable: c.blocked ? `Vendor ${partyNo} is blocked.` : "" } : undefined;
}

const typeCaption = (v: unknown) => displayValue(fieldOf(tables.contracts, "contractType"), v) || "Contract";

async function contractHistory(ctx: HookCtx, row: Row, type: string, text: string, date?: string | null) {
  if (row.partyType !== "employee" || !row.partyNo) return;
  await ctx.tx.insert(employmentHistory).values({
    employeeNo: String(row.partyNo),
    employeeName: String(row.partyName ?? ""),
    effectiveDate: date || kampalaToday(),
    type,
    newValue: text,
    userName: ctx.user.fullName,
  });
}

const contractHooks: TableHooks = {
  computed(row) {
    return { expiry: expiryText(row) };
  },
  async beforeInsert(ctx, values) {
    values.status = "draft";
    values.partyType ||= "employee";
    if (values.partyNo) {
      const party = await lookupParty(ctx.tx, String(values.partyType), String(values.partyNo));
      if (!party) throw new UserError(`${values.partyNo} does not exist.`, 400, "partyNo");
      if (party.unusable) throw new UserError(party.unusable, 400, "partyNo");
      values.partyName = party.name;
      values.departmentCode ||= party.dept;
    }
  },
  async beforeModify(ctx, old, field, value, patch) {
    if (field === "partyType") {
      patch.partyNo = "";
      patch.partyName = "";
    }
    if (field === "partyNo") {
      patch.partyName = "";
      if (value) {
        const party = await lookupParty(ctx.tx, String(old.partyType), String(value));
        if (!party) throw new UserError(`${value} does not exist.`, 400, field);
        if (party.unusable) throw new UserError(party.unusable, 400, field);
        patch.partyName = party.name;
        if (!old.departmentCode && party.dept) patch.departmentCode = party.dept;
      }
    }
    if (field === "startDate" && value && old.endDate && String(value) > String(old.endDate)) {
      throw new UserError("The start date cannot be after the end date.", 400, field);
    }
    if (field === "endDate" && value) {
      if (old.startDate && String(value) < String(old.startDate)) throw new UserError("The end date cannot be before the start date.", 400, field);
      patch.noExpiry = false;
    }
    if (field === "noExpiry" && value) patch.endDate = null;
  },
  async beforeDelete(_ctx, old) {
    if (old.status !== "draft") {
      throw new UserError(`Contract ${old.no} is ${old.status}. Only draft contracts can be deleted; terminate an active one instead.`);
    }
  },
  actions: {
    async activate(ctx, row) {
      const missing: string[] = [];
      if (!row.partyNo) missing.push("party");
      if (!row.contractType) missing.push("contract type");
      if (!row.startDate) missing.push("start date");
      if (!row.endDate && !row.noExpiry) missing.push("end date (or tick No end date)");
      if (missing.length) throw new UserError(`Fill in the ${missing.join(", ")} before activating.`);
      const party = await lookupParty(ctx.tx, String(row.partyType), String(row.partyNo));
      if (!party) throw new UserError(`${row.partyNo} does not exist.`);
      if (party.unusable) throw new UserError(party.unusable);
      // Two active contracts for the same party must not overlap (the one being renewed is allowed to).
      const others = await ctx.tx
        .select({ no: contracts.no, startDate: contracts.startDate, endDate: contracts.endDate, noExpiry: contracts.noExpiry })
        .from(contracts)
        .where(and(eq(contracts.partyType, String(row.partyType)), eq(contracts.partyNo, String(row.partyNo)), eq(contracts.status, "active"), ne(contracts.id, row.id)));
      const start = String(row.startDate);
      const end = row.noExpiry ? "9999-12-31" : String(row.endDate);
      for (const o of others) {
        if (o.no === row.previousContractNo) continue;
        const oEnd = o.noExpiry || !o.endDate ? "9999-12-31" : o.endDate;
        if (o.startDate && o.startDate <= end && start <= oEnd) {
          throw new UserError(`Active contract ${o.no} already covers part of this period. Renew or terminate it first.`);
        }
      }
      await ctx.tx.update(contracts).set({ status: "active", activatedAt: new Date(), updatedAt: new Date() }).where(eq(contracts.id, row.id));
      if (row.previousContractNo) {
        await ctx.tx
          .update(contracts)
          .set({ status: "renewed", updatedAt: new Date() })
          .where(and(eq(contracts.no, String(row.previousContractNo)), inArray(contracts.status, ["active"])));
      }
      const until = row.noExpiry ? "no end date" : `until ${displayValue(fieldOf(tables.contracts, "endDate"), row.endDate)}`;
      await contractHistory(ctx, row, "Contract", `${typeCaption(row.contractType)} ${row.no}, ${until}`, String(row.startDate));
      return { message: `Contract ${row.no} is active.` };
    },
    async renew(ctx, row) {
      const [existing] = await ctx.tx
        .select({ no: contracts.no })
        .from(contracts)
        .where(and(eq(contracts.previousContractNo, String(row.no)), eq(contracts.status, "draft")));
      if (existing) throw new UserError(`Draft renewal ${existing.no} already exists for this contract.`);
      const no = await getNextNo(ctx.tx, "CTR");
      const [created] = await ctx.tx
        .insert(contracts)
        .values({
          no,
          partyType: String(row.partyType),
          partyNo: String(row.partyNo),
          partyName: String(row.partyName),
          contractType: String(row.contractType),
          title: String(row.title),
          departmentCode: String(row.departmentCode),
          noticePeriodDays: Number(row.noticePeriodDays ?? 30),
          amount: Number(row.amount ?? 0),
          payBasis: String(row.payBasis ?? ""),
          startDate: row.endDate ? addDays(String(row.endDate), 1) : kampalaToday(),
          previousContractNo: String(row.no),
          status: "draft",
        })
        .returning({ id: contracts.id, no: contracts.no });
      return { openId: created.id, message: `Draft renewal ${created.no} created. Set its end date and pay, then activate it.` };
    },
    async terminate(ctx, row, params) {
      const date = String(params.terminationDate);
      if (row.startDate && date < String(row.startDate)) throw new UserError("The last day cannot be before the contract start date.", 400, "terminationDate");
      await ctx.tx
        .update(contracts)
        .set({ status: "terminated", terminationDate: date, terminationReason: String(params.terminationReason), updatedAt: new Date() })
        .where(eq(contracts.id, row.id));
      await contractHistory(ctx, row, "Contract ended", `${row.no}: ${params.terminationReason}`, date);
      return { message: `Contract ${row.no} is terminated.` };
    },
  },
};

const vendorHooks: TableHooks = {
  async beforeInsert(ctx, values) {
    values.kind ||= "company";
  },
  async afterModify(ctx, old, row, field) {
    // Keep the name on draft contracts in step with the vendor.
    if (field === "name") {
      await ctx.tx
        .update(contracts)
        .set({ partyName: String(row.name) })
        .where(and(eq(contracts.partyType, "vendor"), eq(contracts.partyNo, String(old.no)), eq(contracts.status, "draft")));
    }
  },
  async beforeDelete(ctx, old) {
    const [{ n }] = await ctx.tx
      .select({ n: count() })
      .from(contracts)
      .where(and(eq(contracts.partyType, "vendor"), eq(contracts.partyNo, String(old.no))));
    if (n) throw new UserError(`Vendor ${old.no} has ${n} contract(s). Block the vendor instead of deleting it.`);
  },
};

hooks.contracts = contractHooks;
hooks.vendors = vendorHooks;
