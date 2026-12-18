import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "./client.ts";
import { departments, employees, employmentHistory, noSeries, users } from "./schema.ts";
import { getNextNo } from "../server/noSeries.ts";
import { hashPassword } from "../server/password.ts";

/** Password of the fictional local sign-in accounts. Local embedded database only. */
export const LOCAL_DEMO_PASSWORD = "Lifecare-demo-2026";

async function isEmpty(db: Db, table: PgTable) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return n === 0;
}

// Fictional people for local use. [first, last, job title, department, manager index, user role]
const people: [string, string, string, string, number | null, string | null][] = [
  ["Daniel", "Okumu", "Hospital Administrator", "ADMIN", null, "admin"],
  ["Grace", "Atim", "HR Officer", "ADMIN", 0, "hr"],
  ["Ruth", "Ayikoru", "Nursing Officer In-Charge", "NURSING", 0, "head"],
  ["Joel", "Okello", "Enrolled Nurse", "NURSING", 2, "staff"],
  ["Mercy", "Draru", "Registered Nurse", "NURSING", 2, null],
  ["Brenda", "Adiru", "Midwife", "NURSING", 2, null],
  ["Peter", "Onzima", "Laboratory Manager", "DIAG", 0, null],
  ["Sarah", "Aate", "Laboratory Technologist", "DIAG", 6, null],
  ["Moses", "Ezama", "Pharmacist", "PHARM", 0, null],
  ["Patrick", "Anguyo", "Medical Officer", "OPD", 0, null],
  ["Esther", "Ayaru", "Clinical Officer", "OPD", 9, null],
  ["Simon", "Ondoga", "Maintenance Technician", "MAINT", 0, null],
];

/** Setup data every installation needs, plus optional fictional sample data for local use. Safe to run repeatedly. */
export async function seed(db: Db, opts: { sampleData: boolean }) {
  if (await isEmpty(db, noSeries)) {
    await db.insert(noSeries).values([
      { code: "EMP", description: "Employees", prefix: "EMP-", digits: 4 },
      { code: "LEAVE", description: "Leave requests", prefix: "LV-", digits: 4, yearly: true },
      { code: "PAYROLL", description: "Payroll runs", prefix: "PAY-", digits: 2, yearly: true },
    ]);
  }

  if (!opts.sampleData) {
    // First administrator for a real installation, from the environment.
    const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (email && password && password.length >= 10 && (await isEmpty(db, users))) {
      await db.insert(users).values({ email, fullName: "Administrator", role: "admin", passwordHash: await hashPassword(password) });
    }
    return;
  }

  if (await isEmpty(db, departments)) {
    await db.insert(departments).values([
      { code: "ADMIN", name: "Administration", costCenter: "CC100" },
      { code: "NURSING", name: "Nursing", costCenter: "CC200" },
      { code: "DIAG", name: "Diagnostics", costCenter: "CC300" },
      { code: "PHARM", name: "Pharmacy", costCenter: "CC310" },
      { code: "OPD", name: "Outpatient", costCenter: "CC400" },
      { code: "MAINT", name: "Maintenance", costCenter: "CC500", blocked: true },
    ]);
  }

  if (await isEmpty(db, employees)) {
    const nos: string[] = [];
    for (const [i, [first, last, job, dept, mgr]] of people.entries()) {
      const no = await getNextNo(db, "EMP");
      nos.push(no);
      const hired = `20${String(15 + (i % 10)).padStart(2, "0")}-0${1 + (i % 9)}-01`;
      const fullName = `${first} ${last}`;
      await db.insert(employees).values({
        no,
        firstName: first,
        lastName: last,
        fullName,
        jobTitle: job,
        departmentCode: dept,
        managerNo: mgr === null ? "" : nos[mgr],
        status: dept === "MAINT" ? "suspended" : "active",
        employmentDate: hired,
        workEmail: `${first.toLowerCase()}.${last.toLowerCase()}@example.test`,
        workPhone: `+256 772 ${String(100000 + i * 7919).slice(0, 6)}`,
      });
      await db.insert(employmentHistory).values({
        employeeNo: no,
        employeeName: fullName,
        effectiveDate: hired,
        type: "Hired",
        newValue: `${job}, ${dept}`,
        userName: "Sample data",
      });
    }
  }

  if (await isEmpty(db, users)) {
    const hash = await hashPassword(LOCAL_DEMO_PASSWORD);
    const rows = await db.select({ no: employees.no, firstName: employees.firstName, lastName: employees.lastName }).from(employees);
    for (const [first, last, , , , role] of people) {
      if (!role) continue;
      const e = rows.find((r) => r.firstName === first && r.lastName === last);
      await db.insert(users).values({
        email: `${first.toLowerCase()}@example.test`,
        fullName: `${first} ${last}`,
        role,
        employeeNo: e?.no ?? "",
        passwordHash: hash,
      });
    }
  }
}
