import { sql } from "drizzle-orm";
import type { Db } from "./client.ts";
import { departments, noSeries } from "./schema.ts";

/** Setup data every installation needs, plus optional fictional sample data for local use. */
export async function seed(db: Db, opts: { sampleData: boolean }) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(noSeries);
  if (n === 0) {
    await db.insert(noSeries).values([
      { code: "EMP", description: "Employees", prefix: "EMP-", digits: 4 },
      { code: "LEAVE", description: "Leave requests", prefix: "LV-", digits: 4, yearly: true },
      { code: "PAYROLL", description: "Payroll runs", prefix: "PAY-", digits: 2, yearly: true },
    ]);
  }
  if (!opts.sampleData) return;
  const [{ d }] = await db.select({ d: sql<number>`count(*)::int` }).from(departments);
  if (d === 0) {
    await db.insert(departments).values([
      { code: "ADMIN", name: "Administration", costCenter: "CC100" },
      { code: "NURSING", name: "Nursing", costCenter: "CC200" },
      { code: "DIAG", name: "Diagnostics", costCenter: "CC300" },
      { code: "PHARM", name: "Pharmacy", costCenter: "CC310" },
      { code: "OPD", name: "Outpatient", costCenter: "CC400" },
      { code: "MAINT", name: "Maintenance", costCenter: "CC500", blocked: true },
    ]);
  }
}
