import { stockDemo,purchaseDemo,salesDemo } from "./stockDemo.ts";
import { sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "./client.ts";
import { eq } from "drizzle-orm";
import { payProfiles,vendors, contracts, departments, employees, employmentHistory, noSeries, tenants, users } from "./schema.ts";
import { ensureTenant, inTenant } from "./tenancy.ts";
import { kampalaToday } from "../shared/validate.ts";
import { getNextNo } from "../server/noSeries.ts";
import { stockSetup, platformAdmins } from "./schema.ts";
import { passwordProblem, hashPassword } from "../server/password.ts";

/** Password of the fictional local sign-in accounts. Local embedded database only. */
export const LOCAL_DEMO_PASSWORD = "Lifecare-demo-2026";

async function isEmpty(db: Db, table: PgTable) {
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
  return n === 0;
}

type Person = [string, string, string, string, number | null, string | null];

// Fictional people for local use. [first, last, job title, department, manager index, user role]
const people: Person[] = [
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

// A second fictional tenant, so the local database shows that each organisation sees only its own data.
const nilePeople: Person[] = [
  ["Alice", "Ojok", "Clinic Manager", "ADMIN", null, "admin"],
  ["Ben", "Draga", "Nurse", "NURSING", 0, "staff"],
];

/**
 * Setup data every tenant needs, plus optional fictional sample data for local use. Safe to run repeatedly.
 * Runs as the database owner; each tenant's part runs inside that tenant (see inTenant).
 */
export async function seed(db: Db, opts: { sampleData: boolean }) {
  const platformEmail = opts.sampleData ? "platform@example.test" : process.env.SEED_PLATFORM_EMAIL?.trim().toLowerCase();
  const platformPassword = opts.sampleData ? LOCAL_DEMO_PASSWORD : process.env.SEED_PLATFORM_PASSWORD;
  if (platformEmail && platformPassword && await isEmpty(db, platformAdmins)) {
    if (platformEmail.length > 90 || !/^\S+@\S+\.\S+$/.test(platformEmail) || passwordProblem(platformPassword)) {
      throw new Error("Invalid platform administrator seed email or password.");
    }
    await db.insert(platformAdmins).values({email: platformEmail, passwordHash: await hashPassword(platformPassword)}).onConflictDoNothing();
  }
  if (opts.sampleData) {
    const lifecare = await ensureTenant(db, { slug: "lifecare", name: "Life Care Hospital" });
    const nile = await ensureTenant(db, { slug: "nile", name: "Nile Clinic" });
    await inTenant(db, lifecare.id, (tx) => seedTenant(tx, { sample: people, contracts: true }));
    await inTenant(db, nile.id, (tx) => seedTenant(tx, { sample: nilePeople }));
    return;
  }
  // The first tenant and administrator of a new installation come from the environment.
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const admin = email && password && password.length >= 10 ? { email, password } : undefined;
  const slug = process.env.SEED_TENANT_SLUG?.trim().toLowerCase() || "main";
  if (admin && (await isEmpty(db, tenants))) {
    await ensureTenant(db, { slug, name: process.env.SEED_TENANT_NAME?.trim() || "My organisation" });
  }
  for (const t of await db.select().from(tenants)) {
    await inTenant(db, t.id, (tx) => seedTenant(tx, { admin: t.slug === slug ? admin : undefined }));
  }
}

/** One tenant's setup: its number series, then either its first administrator or fictional sample data. */
export async function seedTenant(db: Db, opts: { admin?: { email: string; password: string }; sample?: Person[]; contracts?: boolean }) {
  // Every number series the modules need; added one by one so new modules extend older installations.
  const series = [
    { code:"CUSTOMER",description:"Customers",prefix:"C-",digits:5 },
    { code:"XTRANSFER",description:"Linked transfers",prefix:"LT-",digits:5,yearly:true },
    { code:"GL",description:"General journals",prefix:"GL-",digits:5,yearly:true },
    { code:"SO",description:"Sales documents",prefix:"SO-",digits:5,yearly:true },
    { code:"SI",description:"Posted sales invoices",prefix:"SI-",digits:5,yearly:true },
    { code:"SC",description:"Sales credit notes",prefix:"SC-",digits:5,yearly:true },
    { code: "VENDOR", description:"Vendors",prefix:"V-",digits:5 },
    { code: "PO", description:"Purchase documents",prefix:"PO-",digits:5,yearly:true },
    { code: "STKITEM", description: "Inventory items", prefix: "ITM-", digits: 5 },
    { code: "STKDOC", description: "Item journals", prefix: "IJ-", digits: 5, yearly:true },
    { code: "WORK", description: "Tasks & Inquiries", prefix: "WK-", digits: 4, yearly: true },
    { code: "TRANSFER", description: "Transfer orders", prefix: "TO-", digits: 5, yearly: true },
    { code: "REQ", description: "Department requisitions", prefix: "RQ-", digits: 5, yearly: true },
    { code: "SERVICE", description: "Services", prefix: "SV-", digits: 4 },
    { code: "SRET", description: "Sales returns", prefix: "SR-", digits: 5, yearly: true },
    { code: "EXPENSE", description: "Expense claims", prefix: "EX-", digits: 5, yearly: true },
    { code: "DEPOSIT", description: "Deposits", prefix: "DP-", digits: 5, yearly: true },
    { code: "DEAL", description: "Deals", prefix: "DL-", digits: 5, yearly: true },
    { code: "VACANCY", description: "Vacancies", prefix: "VAC-", digits: 4, yearly: true },
    { code: "APPLICANT", description: "Job applications", prefix: "APP-", digits: 5, yearly: true },
    { code: "LIFECYCLE", description: "Joining and leaving", prefix: "JL-", digits: 4, yearly: true },
    { code: "CHECK", description: "Restaurant checks", prefix: "CK-", digits: 5, yearly: true },
    { code: "EMP", description: "Employees", prefix: "EMP-", digits: 4 },
    { code: "VEN", description: "Vendors", prefix: "VEN-", digits: 4 },
    { code: "CTR", description: "Contracts", prefix: "CTR-", digits: 4, yearly: true },
    { code: "LEAVE", description: "Leave requests", prefix: "LV-", digits: 4, yearly: true },
    { code: "PAYROLL", description: "Payroll runs", prefix: "PAY-", digits: 2, yearly: true },
  ];
  for (const ser of series) {
    const [found] = await db.select({ id: noSeries.id }).from(noSeries).where(eq(noSeries.code, ser.code));
    if (!found) await db.insert(noSeries).values(ser);
  }

  await db.insert(stockSetup).values([
    ["Location","MAIN","Main store"], ["Category","GENERAL","General supplies"],
    ["Unit","PCS","Pieces"], ["Unit","BOX","Box"], ["Unit","PKT","Packet"], ["Unit","KG","Kilogram"],
    ["Unit","L","Litre"], ["Unit","M","Metre"], ["Unit","PAIR","Pair"],
  ].map(([kind,code,name])=>({kind,code,name}))).onConflictDoNothing();

  const sample = opts.sample;
  if (!sample) {
    if (opts.admin && (await isEmpty(db, users))) {
      await db.insert(users).values({ email: opts.admin.email, fullName: "Administrator", role: "admin", passwordHash: await hashPassword(opts.admin.password) });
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
    for (const [i, [first, last, job, dept, mgr]] of sample.entries()) {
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
        ...(opts.contracts ? {bankName:"Demo Bank",bankAccountNo:"0000"+String(100000+i)} : {}),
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

  if (opts.contracts) await seedContracts(db);

  if (await isEmpty(db, users)) {
    const hash = await hashPassword(LOCAL_DEMO_PASSWORD);
    if(opts.contracts) await db.insert(users).values({
      email:"eva@example.test", fullName:"Eva (Demo payments)", role:"staff",
      payrollRole:"pay", financeRole:"post", passwordHash:hash,
    });
    const rows = await db.select({ no: employees.no, firstName: employees.firstName, lastName: employees.lastName }).from(employees);
    for (const [first, last, , , , role] of sample) {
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
  if(opts.contracts&&await isEmpty(db,payProfiles)){
    const rows=await db.select().from(employees);
    for(const [i,row] of rows.entries()){
      if(!people.some(([first,last])=>row.fullName===first+" "+last)) continue;
      await db.insert(payProfiles).values({employee:row.id,month:"2024-01",base:1000000+i*50000,
        allowance:100000,deduction:0,actor:"Sample data"});
    }
    for(const [email,payrollRole] of [["daniel@example.test","prepare"],["grace@example.test","approve"]])
      await db.update(users).set({payrollRole}).where(eq(users.email,email));
  }
  if (opts.contracts) { await stockDemo(db); await purchaseDemo(db); await salesDemo(db); }
}

function shift(days: number) {
  const d = new Date(`${kampalaToday()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Fictional vendors. [name, kind, service, department, contact, phone]
const sampleVendors: [string, string, string, string, string, string][] = [
  ["Arua Clean Services Ltd", "company", "Cleaning and laundry", "ADMIN", "Betty Avako", "+256 777 210331"],
  ["Dr. Ronald Ejua", "individual", "Locum surgeon", "OPD", "Dr. Ronald Ejua", "+256 782 449120"],
  ["Nile Guard Security Ltd", "company", "Security guarding", "ADMIN", "Charles Adriko", "+256 703 118640"],
  ["West Nile Biomedical Services", "company", "Laboratory equipment maintenance", "DIAG", "Isaac Ocaya", "+256 772 905513"],
];

/**
 * Fictional contracts, dated relative to today so the Role Center always shows some that are expiring or expired.
 * [party type, party no, type, title, start offset, end offset (null = no end), amount, basis, status]
 */
const sampleContracts: [string, string, string, string, number, number | null, number, string, string][] = [
  ["employee", "EMP-0001", "permanent", "Hospital Administrator", -3000, null, 4_200_000, "month", "active"],
  ["employee", "EMP-0002", "permanent", "HR Officer", -2600, null, 2_400_000, "month", "active"],
  ["employee", "EMP-0003", "permanent", "Nursing Officer In-Charge", -2200, null, 2_600_000, "month", "active"],
  ["employee", "EMP-0004", "fixed_term", "Enrolled Nurse", -345, 20, 1_100_000, "month", "active"],
  ["employee", "EMP-0005", "fixed_term", "Registered Nurse", -375, -10, 1_500_000, "month", "active"],
  ["employee", "EMP-0006", "probation", "Midwife", -45, 45, 1_300_000, "month", "active"],
  ["employee", "EMP-0007", "permanent", "Laboratory Manager", -1800, null, 2_300_000, "month", "active"],
  ["employee", "EMP-0008", "fixed_term", "Laboratory Technologist", -165, 200, 1_400_000, "month", "active"],
  ["employee", "EMP-0009", "permanent", "Pharmacist", -1500, null, 2_500_000, "month", "active"],
  ["employee", "EMP-0010", "fixed_term", "Medical Officer", -353, 12, 3_800_000, "month", "active"],
  ["employee", "EMP-0011", "permanent", "Clinical Officer", -900, null, 1_900_000, "month", "active"],
  ["employee", "EMP-0012", "fixed_term", "Maintenance Technician", -275, 90, 900_000, "month", "active"],
  ["vendor", "VEN-0001", "service", "Cleaning and laundry", -300, 65, 4_500_000, "month", "active"],
  ["vendor", "VEN-0002", "locum", "Locum surgeon", -60, 5, 350_000, "session", "active"],
  ["vendor", "VEN-0003", "service", "Security guarding", -368, -3, 3_200_000, "month", "active"],
  ["vendor", "VEN-0004", "service", "Laboratory equipment maintenance", 7, 372, 9_000_000, "total", "draft"],
];

export async function seedContracts(db: Db) {
  if (await isEmpty(db, vendors)) {
    for (const [name, kind, service, dept, contact, phone] of sampleVendors) {
      await db.insert(vendors).values({ no: await getNextNo(db, "VEN"), name, kind, service, departmentCode: dept, contactName: contact, phone });
    }
  }
  if (!(await isEmpty(db, contracts))) return;
  const emps = await db.select({ no: employees.no, name: employees.fullName, dept: employees.departmentCode }).from(employees);
  const vens = await db.select({ no: vendors.no, name: vendors.name, dept: vendors.departmentCode }).from(vendors);
  for (const [partyType, partyNo, type, title, start, end, amount, basis, status] of sampleContracts) {
    const party = (partyType === "employee" ? emps : vens).find((x) => x.no === partyNo);
    if (!party) continue;
    await db.insert(contracts).values({
      no: await getNextNo(db, "CTR"),
      partyType,
      partyNo,
      partyName: party.name,
      contractType: type,
      title,
      departmentCode: party.dept,
      status,
      startDate: shift(start),
      endDate: end === null ? null : shift(end),
      noExpiry: end === null,
      amount,
      payBasis: basis,
      activatedAt: status === "active" ? new Date() : null,
    });
  }
}
