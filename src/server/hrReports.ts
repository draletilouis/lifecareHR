import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { employees, expenseClaims, payRuns, requisitions, timeEntries } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canLifecycle, canPerform, canRecruit, payrollAccess } from "../shared/modules.ts";
import { periodName } from "../shared/payroll.ts";
import type { Cell, ReportTable } from "../shared/reports.ts";
import { balance, sections, types } from "../shared/time.ts";
import { kampalaToday } from "../shared/validate.ts";
import { reviewsClaims } from "./expenses.ts";
import { lifecycleQueue, readLifecycle } from "./lifecycle.ts";
import { performanceQueue, readPerformance } from "./performance.ts";
import { readRecruitment, recruitmentQueue } from "./recruitment.ts";

const waiting = (at: Date) => new Date(at.getTime() + 10_800_000).toISOString().slice(0, 10);

/** Allocated, taken, requested and left this year, per person and leave type. Someone who left stays listed only if they have figures. */
export async function leaveBalances(db: Db): Promise<Pick<ReportTable, "head" | "rows">> {
  const year = kampalaToday().slice(0, 4), rows = await db.select().from(timeEntries), list = types(rows, year);
  const people = await db.select().from(employees).orderBy(asc(employees.no));
  return { head: ["No.", "Employee", "Department", "Leave type", "Allocated", "Taken", "Requested", "Left"], rows: people.flatMap(e => list.flatMap((t): Cell[][] => {
    const b = balance(rows, e.id, year, t.label);
    return (e.status === "terminated" || !t.allowance) && !b.granted && !b.used && !b.pending ? [] : [[e.no, e.fullName, e.departmentCode, t.label, b.granted, b.used, b.pending, t.paid ? b.remaining : ""]];
  })) };
}

/** Every decision waiting on someone, from each module the reader may open. The oldest come first. */
export async function pendingApprovals(db: Db, user: SessionUser): Promise<Pick<ReportTable, "head" | "rows">> {
  const has = (m: string) => user.modules.includes(m), rows: Cell[][] = [];
  const people = await db.select({ id: employees.id, name: employees.fullName }).from(employees), name = (id: string | null) => people.find(p => p.id === id)?.name ?? "";
  for (const t of await db.select().from(timeEntries).where(inArray(timeEntries.status, ["Pending", "Department", "HR", "Requested"])))
    if (has(sections[t.kind])) rows.push([waiting(t.updatedAt), sections[t.kind] === "leave" ? "Leave" : t.kind === "Correction" ? "Attendance" : "Roster", t.kind + " " + t.day + (t.details.label ? " · " + t.details.label : ""), name(t.employee), t.status === "Requested" ? "The colleague asked to swap" : t.status === "Department" ? "Head of department" : "HR"]);
  if (has("supplies")) for (const r of await db.select().from(requisitions).where(eq(requisitions.status, "Submitted"))) rows.push([waiting(r.updatedAt), "Department supplies", r.no, r.requestedBy, "Head of department"]);
  if (has("expenses") && reviewsClaims(user)) for (const c of await db.select().from(expenseClaims).where(eq(expenseClaims.status, "Submitted"))) rows.push([waiting(c.updatedAt), "Expense claims", c.no, c.claimantName, "Finance"]);
  if (payrollAccess(user)) for (const r of await db.select().from(payRuns).where(and(eq(payRuns.status, "Pending approval")))) rows.push([waiting(r.updatedAt), "Payroll", r.no, periodName(r), "Payroll reviewer"]);
  if (canPerform(user)) for (const r of (await readPerformance(db, user)).reviews) if (["Manager review", "HR check"].includes(r.status)) rows.push([waiting(r.updatedAt), "Performance", "Review", r.person, r.status === "HR check" ? "HR" : "Manager"]);
  if (canLifecycle(user)) for (const c of (await readLifecycle(db, user)).cases) if (c.status === "Requested") rows.push([waiting(c.updatedAt), "Joining & leaving", c.no, c.person, "HR"]);
  if (canRecruit(user)) {
    const r = await readRecruitment(db, user);
    for (const v of r.vacancies) if (v.status === "Requested") rows.push([waiting(v.updatedAt), "Recruitment", v.no, v.title, "HR"]);
    for (const a of r.applications) if (a.stage === "Offer") rows.push([waiting(a.updatedAt), "Recruitment", a.no, a.name, "A second person in HR"]);
  }
  return { head: ["Waiting since", "Area", "Document", "Person or period", "Waiting for"], rows: rows.sort((a, b) => String(a[0]).localeCompare(String(b[0]))) };
}

/** Counts for Home. */
export async function hrQueue(db: Db, user: SessionUser) {
  const linked = !!user.employeeNo || user.role === "admin" || user.role === "hr";
  return { performance: linked && canPerform(user) ? await performanceQueue(db, user) : 0, recruitment: canRecruit(user) ? await recruitmentQueue(db, user) : 0, lifecycle: linked && canLifecycle(user) ? await lifecycleQueue(db, user) : 0 };
}
