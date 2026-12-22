import { asc, eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { changeLogEntries, employees, employmentHistory } from "../db/schema.ts";
import { isHr, type HrEvent } from "../shared/hr.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { assignNo } from "./noSeries.ts";

/** Who is who for the signed-in person: their own record, and whom they manage. Nobody manages themselves. */
export async function staffOf(db: Db, user: SessionUser) {
  const staff = await db.select({ id: employees.id, no: employees.no, name: employees.fullName, department: employees.departmentCode, managerNo: employees.managerNo,
    status: employees.status, job: employees.jobTitle, start: employees.employmentDate }).from(employees).orderBy(asc(employees.no));
  const me = user.employeeNo ? staff.find(e => e.no === user.employeeNo) : undefined, hr = isHr(user);
  const person = (id: unknown) => {
    const e = staff.find(x => x.id === id);
    if (!e) throw new UserError("Choose an employee.");
    return e;
  };
  const leads = (id: string) => {
    const e = staff.find(x => x.id === id);
    return !!e && e.id !== me?.id && (!!me && e.managerNo === me.no || user.role === "head" && !!user.departmentCode && e.department === user.departmentCode);
  };
  return { staff, me, hr, person, leads, manages: (id: string) => id !== me?.id && (hr || leads(id)) };
}

export const event = (user: { fullName: string }, action: string, note = ""): HrEvent => ({ at: new Date().toISOString(), by: user.fullName, action, note });
/** The change log says what happened to a record, never what was written or scored in it. */
export const logHr = (db: Db, user: { fullName: string }, table: "performance" | "recruitment" | "lifecycle", r: { id: string }, key: string, action: string, from: string, to: string) =>
  db.insert(changeLogEntries).values({ tableId: table, recordId: r.id, recordKey: key, field: action, oldValue: from, newValue: to, type: "Action", userName: user.fullName });

const logEmployee = (db: Db, user: SessionUser, e: { id: string; no: string }, type: "Insert" | "Modify", field: string, from: string, to: string) =>
  db.insert(changeLogEntries).values({ tableId: "employees", recordId: e.id, recordKey: e.no, type, field, oldValue: from, newValue: to, userName: user.fullName });

/** A new employee record from recruitment, with the same history a record typed by HR gets. */
export async function hireEmployee(db: Db, user: SessionUser, p: { name: string; jobTitle: string; departmentCode: string; startsOn: string; email: string; phone: string }) {
  const words = p.name.split(/\s+/), firstName = words[0].slice(0, 50), lastName = (words.length > 1 ? words[words.length - 1] : "").slice(0, 50), middleName = words.slice(1, -1).join(" ").slice(0, 50);
  const no = await assignNo(db, "EMP", "", async no => !!(await db.select({ id: employees.id }).from(employees).where(eq(employees.no, no)))[0]);
  const [e] = await db.insert(employees).values({ no, firstName, middleName, lastName, fullName: [firstName, middleName, lastName].filter(Boolean).join(" "), jobTitle: p.jobTitle, departmentCode: p.departmentCode,
    employmentDate: p.startsOn, personalPhone: p.phone.slice(0, 30), status: "active" }).returning();
  await db.insert(employmentHistory).values({ employeeNo: no, employeeName: e.fullName, effectiveDate: p.startsOn, type: "Hired", newValue: [p.jobTitle, p.departmentCode].filter(Boolean).join(", "), userName: user.fullName });
  await logEmployee(db, user, e, "Insert", "", "", no);
  return e;
}

export async function endEmployment(db: Db, user: SessionUser, id: string, lastDay: string, reason: string) {
  const [e] = await db.select().from(employees).where(eq(employees.id, id)).for("update");
  if (!e) throw new UserError("Employee not found.", 404);
  if (e.status === "terminated") return e;
  if (e.employmentDate && lastDay < e.employmentDate) throw new UserError("The last day cannot be before the employment date.");
  await db.update(employees).set({ status: "terminated", terminationDate: lastDay, updatedAt: new Date() }).where(eq(employees.id, id));
  await db.insert(employmentHistory).values({ employeeNo: e.no, employeeName: e.fullName, effectiveDate: lastDay || kampalaToday(), type: "Status change", oldValue: e.status, newValue: "Terminated · " + reason, userName: user.fullName });
  await logEmployee(db, user, e, "Modify", "status", e.status, "terminated");
  return e;
}
