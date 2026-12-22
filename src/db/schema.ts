import { defaultModules } from "../shared/modules.ts";
import { sql } from "drizzle-orm";
import { bigint, jsonb, serial, boolean, date, index, integer, pgSchema, pgTable, primaryKey, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";

// Every table has a surrogate id plus a user-facing key (code / no.), like Business Central's SystemId + primary key.
const audit = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/**
 * A customer organisation (Business Central's tenant). Every other table belongs to exactly one tenant, and
 * Postgres row-level security keeps each tenant's rows out of reach of the others (see drizzle/0004_tenants.sql).
 */
export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Short name used in the web address: <slug>.<PLATFORM_DOMAIN>. */
  slug: varchar("slug", { length: 40 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull().default(""),
  /** The tenant's own web address, such as hr.example.org, if it has one. */
  domain: varchar("domain", { length: 120 }).unique(),
  status: varchar("status", { length: 20 }).notNull().default("active"), // active | suspended
  ...audit,
});

/**
 * The tenant a row belongs to. Filled in by the database from the transaction's tenant (app.tenant_id), never
 * from what a client sends; row-level security refuses a row for any other tenant.
 */
const tenantId = () =>
  uuid("tenant_id")
    .notNull()
    .default(sql`nullif(current_setting('app.tenant_id', true), '')::uuid`)
    .references(() => tenants.id);

export const departments = pgTable(
  "departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    code: varchar("code", { length: 20 }).notNull(),
    name: varchar("name", { length: 100 }).notNull().default(""),
    costCenter: varchar("cost_center", { length: 20 }).notNull().default(""),
    blocked: boolean("blocked").notNull().default(false),
    ...audit,
  },
  (t) => [unique("departments_tenant_code_unique").on(t.tenantId, t.code)],
);

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    no: varchar("no", { length: 20 }).notNull(),
    firstName: varchar("first_name", { length: 50 }).notNull().default(""),
    middleName: varchar("middle_name", { length: 50 }).notNull().default(""),
    lastName: varchar("last_name", { length: 50 }).notNull().default(""),
    fullName: varchar("full_name", { length: 160 }).notNull().default(""),
    jobTitle: varchar("job_title", { length: 100 }).notNull().default(""),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    departmentCode: varchar("department_code", { length: 20 }).notNull().default(""),
    managerNo: varchar("manager_no", { length: 20 }).notNull().default(""),
    employmentDate: date("employment_date", { mode: "string" }),
    terminationDate: date("termination_date", { mode: "string" }),
    workEmail: varchar("work_email", { length: 120 }).notNull().default(""),
    workPhone: varchar("work_phone", { length: 30 }).notNull().default(""),
    personalPhone: varchar("personal_phone", { length: 30 }).notNull().default(""),
    homeAddress: varchar("home_address", { length: 200 }).notNull().default(""),
    emergencyContactName: varchar("emergency_contact_name", { length: 100 }).notNull().default(""),
    emergencyContactPhone: varchar("emergency_contact_phone", { length: 30 }).notNull().default(""),
    birthDate: date("birth_date", { mode: "string" }),
    gender: varchar("gender", { length: 10 }).notNull().default(""),
    nationalId: varchar("national_id", { length: 20 }).notNull().default(""),
    bankName: varchar("bank_name", { length: 100 }).notNull().default(""),
    bankAccountNo: varchar("bank_account_no", { length: 30 }).notNull().default(""),
    ...audit,
  },
  (t) => [
    unique("employees_tenant_no_unique").on(t.tenantId, t.no),
    index("employees_department_idx").on(t.departmentCode),
    index("employees_full_name_idx").on(t.fullName),
  ],
);

/** Dated, HR-meaningful history of an employee: hire, transfers, job and status changes. Never edited. */
export const employmentHistory = pgTable(
  "employment_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    employeeNo: varchar("employee_no", { length: 20 }).notNull(),
    employeeName: varchar("employee_name", { length: 160 }).notNull().default(""),
    effectiveDate: date("effective_date", { mode: "string" }).notNull(),
    type: varchar("type", { length: 30 }).notNull(),
    oldValue: text("old_value").notNull().default(""),
    newValue: text("new_value").notNull().default(""),
    userName: varchar("user_name", { length: 100 }).notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("employment_history_employee_idx").on(t.employeeNo)],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    email: varchar("email", { length: 120 }).notNull(),
    fullName: varchar("full_name", { length: 100 }).notNull().default(""),
    payrollRole: varchar("payroll_role",{length:12}).notNull().default(""),
    financeRole: varchar("finance_role",{length:12}).notNull().default(""),
    inventoryRole: varchar("inventory_role", {length:12}).notNull().default(""),
    role: varchar("role", { length: 10 }).notNull().default("staff"),
    employeeNo: varchar("employee_no", { length: 20 }).notNull().default(""),
    blocked: boolean("blocked").notNull().default(false),
    passwordHash: text("password_hash").notNull().default(""),
    failedAttempts: integer("failed_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
    ...audit,
  },
  (t) => [unique("users_tenant_email_unique").on(t.tenantId, t.email)],
);

/** Signed-in browsers. Only a hash of the session token is stored. */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const vendors = pgTable(
  "vendors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    no: varchar("no", { length: 20 }).notNull(),
    name: varchar("name", { length: 120 }).notNull().default(""),
    kind: varchar("kind", { length: 20 }).notNull().default("company"),
    service: varchar("service", { length: 120 }).notNull().default(""),
    departmentCode: varchar("department_code", { length: 20 }).notNull().default(""),
    contactName: varchar("contact_name", { length: 100 }).notNull().default(""),
    phone: varchar("phone", { length: 30 }).notNull().default(""),
    email: varchar("email", { length: 120 }).notNull().default(""),
    address: varchar("address", { length: 200 }).notNull().default(""),
    tin: varchar("tin", { length: 20 }).notNull().default(""),
    registrationNo: varchar("registration_no", { length: 40 }).notNull().default(""),
    bankName: varchar("bank_name", { length: 100 }).notNull().default(""),
    bankAccountNo: varchar("bank_account_no", { length: 30 }).notNull().default(""),
    blocked: boolean("blocked").notNull().default(false),
    ...audit,
  },
  (t) => [unique("vendors_tenant_no_unique").on(t.tenantId, t.no)],
);

export const contracts = pgTable(
  "contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    no: varchar("no", { length: 20 }).notNull(),
    partyType: varchar("party_type", { length: 20 }).notNull().default("employee"),
    partyNo: varchar("party_no", { length: 20 }).notNull().default(""),
    partyName: varchar("party_name", { length: 160 }).notNull().default(""),
    contractType: varchar("contract_type", { length: 20 }).notNull().default(""),
    title: varchar("title", { length: 120 }).notNull().default(""),
    departmentCode: varchar("department_code", { length: 20 }).notNull().default(""),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    noExpiry: boolean("no_expiry").notNull().default(false),
    noticePeriodDays: integer("notice_period_days").notNull().default(30),
    amount: integer("amount").notNull().default(0),
    payBasis: varchar("pay_basis", { length: 20 }).notNull().default(""),
    previousContractNo: varchar("previous_contract_no", { length: 20 }).notNull().default(""),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    terminationDate: date("termination_date", { mode: "string" }),
    terminationReason: varchar("termination_reason", { length: 200 }).notNull().default(""),
    ...audit,
  },
  (t) => [
    unique("contracts_tenant_no_unique").on(t.tenantId, t.no),
    index("contracts_party_idx").on(t.partyType, t.partyNo),
    index("contracts_department_idx").on(t.departmentCode),
    index("contracts_end_idx").on(t.status, t.endDate),
  ],
);

/**
 * Files attached to any record. The file itself lives in private storage under storageKey; never in a public folder.
 * New files are stored in a folder per tenant ("<tenant id>/<random id>"); older ones directly under their random id.
 */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    tableId: varchar("table_id", { length: 50 }).notNull(),
    recordId: uuid("record_id").notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    size: integer("size").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    storageKey: varchar("storage_key", { length: 100 }).notNull().unique(),
    uploadedBy: varchar("uploaded_by", { length: 100 }).notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attachments_record_idx").on(t.tableId, t.recordId)],
);

export const noSeries = pgTable(
  "no_series",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    code: varchar("code", { length: 20 }).notNull(),
    description: varchar("description", { length: 100 }).notNull().default(""),
    prefix: varchar("prefix", { length: 20 }).notNull().default(""),
    digits: integer("digits").notNull().default(4),
    yearly: boolean("yearly").notNull().default(false),
    /** automatic: the next number is assigned and cannot be typed; manual: the user must type the number. */
    numbering: varchar("numbering", { length: 10 }).notNull().default("automatic"),
    lastNoUsed: integer("last_no_used").notNull().default(0),
    lastYear: integer("last_year"),
    ...audit,
  },
  (t) => [unique("no_series_tenant_code_unique").on(t.tenantId, t.code)],
);

export const changeLogEntries = pgTable(
  "change_log_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantId: tenantId(),
    tableId: varchar("table_id", { length: 50 }).notNull(),
    recordId: uuid("record_id").notNull(),
    recordKey: varchar("record_key", { length: 100 }).notNull().default(""),
    type: varchar("type", { length: 10 }).notNull(), // Insert | Modify | Delete
    field: varchar("field", { length: 50 }).notNull().default(""),
    oldValue: text("old_value").notNull().default(""),
    newValue: text("new_value").notNull().default(""),
    userName: varchar("user_name", { length: 100 }).notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("change_log_record_idx").on(t.tableId, t.recordId)],
);

export const moduleSettings = pgTable("module_settings", {
  taxConfig:jsonb("tax_config").$type<import("../shared/tax.ts").TaxConfig>(),
  // Discount limits for sales, as percentages of the unit price. See shared/sales.ts.
  salesConfig:jsonb("sales_config").$type<import("../shared/sales.ts").SalesConfig>(),
  // External sharing: public links and email, both off until an administrator turns them on.
  commConfig:jsonb("comm_config").$type<import("../shared/communications.ts").CommConfig>(),
  // Most active users the organisation's plan allows. Set by the platform; empty means no limit.
  userLimit: integer("user_limit"),
  tenantId: tenantId().primaryKey(),
  restricted: text("restricted").array().notNull().default(sql`ARRAY[]::text[]`),
  enabled: text("enabled").array().notNull().default(defaultModules),
  revision: integer("revision").notNull().default(0),
});

export const workItems = pgTable("work_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantId(),
  no: varchar("no", { length: 50 }).notNull(),
  kind: text("kind").notNull(),
  subject: text("subject").notNull(),
  description: text("description").notNull(),
  priority: text("priority").notNull(),
  dueDate: date("due_date"),
  creator: uuid("creator").notNull().references(() => users.id),
  assignee: uuid("assignee").notNull().references(() => users.id),
  status: text("status").notNull().default("Open"),
  revision: integer("revision").notNull().default(0),
  // The response clock starts at creation and restarts on Return or Reopen. Escalation only ever moves up a level.
  slaStartedAt: timestamp("sla_started_at", { withTimezone: true }).notNull().defaultNow(),
  escalationLevel: integer("escalation_level").notNull().default(0),
  escalatedAt: timestamp("escalated_at", { withTimezone: true }),
  ...audit,
}, t => [
  unique().on(t.tenantId, t.no),
  index("work_assignee").on(t.tenantId, t.assignee, t.status),
  index("work_creator").on(t.tenantId, t.creator, t.status),
]);

// One activity stream for workflow history and in-app notifications.
export const activities = pgTable("activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: tenantId(),
  source: text("source").notNull(),
  recordId: uuid("record_id").notNull(),
  actor: uuid("actor").notNull(),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  note: text("note").notNull(),
  recipient: uuid("recipient").notNull(),
  seen: boolean("seen").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  index("activity_inbox").on(t.tenantId, t.recipient, t.seen),
  index("activity_record").on(t.tenantId, t.source, t.recordId),
]);

// The tenant role has no usage grant on the platform schema.
const platform = pgSchema("platform");
export const platformAdmins = platform.table("admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: varchar("email", {length: 90}).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  failed: integer("failed").notNull().default(0),
  lockedUntil: timestamp("locked_until", {withTimezone: true}),
  // An owner manages everything. A monitor reads the console and changes nothing.
  role: text("role").notNull().default("owner"),
  disabled: boolean("disabled").notNull().default(false),
});

export const platformSessions = platform.table("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id, {onDelete:"cascade"}),
  expiresAt: timestamp("expires_at", {withTimezone:true}).notNull(),
  lastSeenAt: timestamp("last_seen_at", {withTimezone:true}).notNull().defaultNow(),
});

const amount = (name:string) => bigint(name,{mode:"number"}).notNull().default(0);

export const stockSetup = pgTable("stock_setup",{
  id:uuid("id").primaryKey().defaultRandom(), tenantId:tenantId(),
  kind:text("kind").notNull(), code:text("code").notNull(), name:text("name").notNull(),
},t=>[unique().on(t.tenantId,t.kind,t.code)]);

export const stockItems = pgTable("stock_items",{
  taxCode:text("tax_code").notNull().default(""),
  id:uuid("id").primaryKey().defaultRandom(), tenantId:tenantId(),
  no:text("no").notNull(), name:text("name").notNull(), category:text("category").notNull(),
  barcode:text("barcode"), supplier:text("supplier").notNull(), unit:text("unit").notNull(),
  pack:text("pack").notNull(), factor:integer("factor").notNull(), tracked:boolean("tracked").notNull(),
  blocked:boolean("blocked").notNull().default(false), notes:text("notes").notNull(),
  reorder:amount("reorder"), target:amount("target"), cost:amount("cost"), price:amount("price"), wholesale:amount("wholesale"),
  revision:integer("revision").notNull().default(0), ...audit,
},t=>[unique().on(t.tenantId,t.no),unique().on(t.tenantId,t.barcode)]);

export const stockJournals = pgTable("stock_journals",{
  tax:jsonb("tax").$type<import("../shared/tax.ts").ReceiptTax>(),
  id:uuid("id").primaryKey().defaultRandom(), tenantId:tenantId(),
  no:text("no").notNull(), kind:text("kind").notNull(), status:text("status").notNull().default("Draft"),
  location:text("location").notNull(), destination:text("destination").notNull(),
  reference:text("reference").notNull(), reason:text("reason").notNull(),
  lines:jsonb("lines").$type<import("../shared/inventory.ts").StockLine[]>().notNull(),
  creator:uuid("creator").notNull(), createdBy:text("created_by").notNull(),
  processedBy:text("processed_by").notNull().default(""), comment:text("comment").notNull().default(""),
  revision:integer("revision").notNull().default(0), ...audit,
},t=>[unique().on(t.tenantId,t.no)]);

// Quantities are thousandths of a base unit. Values are thousandths of a shilling.
export const stockEntries = pgTable("stock_entries",{
  entryNo:serial("entry_no").primaryKey(), tenantId:tenantId(),
  journalId:uuid("journal_id").notNull().references(()=>stockJournals.id),
  itemId:uuid("item_id").notNull().references(()=>stockItems.id),
  document:text("document").notNull(), kind:text("kind").notNull(),
  location:text("location").notNull(), lot:text("lot").notNull(), expiry:text("expiry").notNull(),
  quantity:amount("quantity"), value:amount("value"), balance:amount("balance"), valueAfter:amount("value_after"),
  postingDate:date("posting_date").notNull(), postedBy:text("posted_by").notNull(),
  createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("stock_history").on(t.tenantId,t.itemId,t.entryNo),index("stock_document").on(t.tenantId,t.journalId)]);

// Stock moves between two locations through its own transit location, so what is still on the road is visible.
export const transferOrders = pgTable("transfer_orders",{
  id:uuid("id").primaryKey().defaultRandom(), tenantId:tenantId(), no:text("no").notNull(),
  fromLocation:text("from_location").notNull(), toLocation:text("to_location").notNull(),
  status:text("status").notNull().default("Draft"), reason:text("reason").notNull(),
  lines:jsonb("lines").$type<import("../shared/supplies.ts").SupplyLine[]>().notNull(),
  legs:jsonb("legs").$type<import("../shared/supplies.ts").Leg[]>().notNull().default(sql`'[]'::jsonb`),
  creator:uuid("creator").notNull(), createdBy:text("created_by").notNull(),
  dispatcher:uuid("dispatcher"), revision:integer("revision").notNull().default(0), ...audit,
},t=>[unique().on(t.tenantId,t.no)]);

// A department asks the store for supplies. Its head approves, the store issues and takes back returns.
export const requisitions = pgTable("requisitions",{
  id:uuid("id").primaryKey().defaultRandom(), tenantId:tenantId(), no:text("no").notNull(),
  department:text("department").notNull(), location:text("location").notNull(),
  status:text("status").notNull().default("Draft"), reason:text("reason").notNull(),
  lines:jsonb("lines").$type<import("../shared/supplies.ts").SupplyLine[]>().notNull(),
  legs:jsonb("legs").$type<import("../shared/supplies.ts").Leg[]>().notNull().default(sql`'[]'::jsonb`),
  requester:uuid("requester").notNull(), requestedBy:text("requested_by").notNull(),
  approver:uuid("approver"), approvedBy:text("approved_by").notNull().default(""),
  decisionNote:text("decision_note").notNull().default(""),
  revision:integer("revision").notNull().default(0), ...audit,
},t=>[unique().on(t.tenantId,t.no),index("requisition_department").on(t.tenantId,t.department,t.status)]);

export const purchaseVendors = pgTable("purchase_vendors",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  name:text("name").notNull(),contact:text("contact").notNull(),phone:text("phone").notNull(),
  email:text("email").notNull(),address:text("address").notNull(),tin:text("tin").notNull(),
  terms:integer("terms").notNull(),blocked:boolean("blocked").notNull().default(false),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no)]);

export const purchaseOrders=pgTable("purchase_orders",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  vendorId:uuid("vendor_id").notNull().references(()=>purchaseVendors.id),vendor:text("vendor").notNull(),
  location:text("location").notNull(),expected:text("expected").notNull(),reference:text("reference").notNull(),
  notes:text("notes").notNull(),status:text("status").notNull(),createdBy:text("created_by").notNull(),
  lines:jsonb("lines").$type<import("../shared/inventory.ts").StockLine[]>().notNull(),
  tax:jsonb("tax").$type<import("../shared/tax.ts").ReceiptTax>(),
  gross:amount("gross"),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no)]);

export const purchaseInvoices=pgTable("purchase_invoices",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),
  orderId:uuid("order_id").notNull().references(()=>purchaseOrders.id),
  journalId:uuid("journal_id").notNull().unique().references(()=>stockJournals.id),
  vendorId:uuid("vendor_id").notNull().references(()=>purchaseVendors.id),
  vendor:text("vendor").notNull(),reference:text("reference").notNull(),
  posted:text("posted").notNull(),due:text("due").notNull(),gross:amount("gross"),payable:amount("payable"),
  payments:jsonb("payments").$type<import("../shared/purchases.ts").Payment[]>().notNull(),
  revision:integer("revision").notNull().default(0),...audit,
});

export const financeAccounts=pgTable("finance_accounts",{
  tenantId:tenantId(),code:text("code").notNull(),name:text("name").notNull(),kind:text("kind").notNull(),
},t=>[unique().on(t.tenantId,t.code)]);
export const financeEntries=pgTable("finance_entries",{
  tenantId:tenantId(),id:uuid("id").primaryKey().defaultRandom(),no:text("no").notNull(),
  day:date("day").notNull(),description:text("description").notNull(),source:text("source").notNull(),
  reference:text("reference").notNull(),actor:text("actor").notNull(),reverses:text("reverses"),
  lines:jsonb("lines").$type<{code:string;amount:number}[]>().notNull(),...audit,
},t=>[unique().on(t.tenantId,t.no),unique().on(t.tenantId,t.reverses)]);
export const timeEntries=pgTable("time_entries",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),
  employee:uuid("employee").references(()=>employees.id),day:date("day").notNull(),
  kind:text("kind").notNull(),status:text("status").notNull(),
  actor:text("actor").notNull(),revision:integer("revision").notNull().default(0),
  details:jsonb("details").$type<import("../shared/time.ts").Details>().notNull(),...audit,
});
export const paySources=pgTable("pay_sources",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),employee:uuid("employee").notNull().references(()=>employees.id),
  month:text("month").notNull(),reference:text("reference").notNull(),actor:text("actor").notNull(),
  kind:text("kind").notNull(),status:text("status").notNull(),reviewer:text("reviewer").notNull().default(""),
  details:jsonb("details").$type<import("../shared/uganda.ts").Source>().notNull(),...audit,
});
export const payProfiles=pgTable("pay_profiles",{
  policy:jsonb("policy").$type<import("../shared/uganda.ts").Policy>(),
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),
  employee:uuid("employee").notNull().references(()=>employees.id),month:text("month").notNull(),
  base:integer("base").notNull(),allowance:integer("allowance").notNull(),deduction:integer("deduction").notNull(),
  actor:text("actor").notNull(),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.employee,t.month)]);
export const payRuns=pgTable("pay_runs",{
  settlements:jsonb("settlements").$type<import("../shared/uganda.ts").Settlement[]>().notNull().default([]),
  bank:jsonb("bank").$type<Record<string,{bank:string;account:string}>>().notNull().default({}),
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),month:text("month").notNull(),no:text("no").notNull(),
  day:date("day").notNull(),status:text("status").notNull(),revision:integer("revision").notNull().default(0),
  lines:jsonb("lines").$type<import("../shared/payroll.ts").PayLine[]>().notNull(),
  history:jsonb("history").$type<import("../shared/payroll.ts").Event[]>().notNull(),
  journal:text("journal").notNull().default(""),payment:text("payment").notNull().default(""),
  // First day paid for. Empty for a monthly run, which covers its whole month.
  cycle:text("cycle").$type<import("../shared/uganda.ts").Cycle>().notNull().default("Monthly"),start:text("start").notNull().default(""),...audit,
},t=>[unique().on(t.tenantId,t.no)]);
export const financeRecords=pgTable("finance_records",{
  tenantId:tenantId(),id:uuid("id").primaryKey().defaultRandom(),kind:text("kind").notNull(),key:text("key").notNull(),
  actor:text("actor").notNull(),payload:jsonb("payload").$type<import("../shared/operations.ts").RecordData>().notNull(),...audit,
},t=>[unique().on(t.tenantId,t.kind,t.key)]);
export const financePeriods=pgTable("finance_periods",{
  tenantId:tenantId(),through:date("through").notNull(),actor:text("actor").notNull(),...audit,
},t=>[unique().on(t.tenantId,t.through)]);

export const customers=pgTable("sales_customers",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  name:text("name").notNull(),phone:text("phone").notNull(),email:text("email").notNull(),
  address:text("address").notNull(),tin:text("tin").notNull(),terms:integer("terms").notNull(),
  creditLimit:amount("credit_limit"),wholesale:boolean("wholesale").notNull(),blocked:boolean("blocked").notNull(),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no)]);

export const sales=pgTable("sales_documents",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  customerId:uuid("customer_id").references(()=>customers.id),customer:text("customer").notNull(),
  location:text("location").notNull(),reference:text("reference").notNull(),notes:text("notes").notNull(),
  status:text("status").notNull(),createdBy:text("created_by").notNull(),
  lines:jsonb("lines").$type<import("../shared/sales.ts").SaleLine[]>().notNull(),
  tax:jsonb("tax").$type<import("../shared/sales.ts").SaleTax>(),
  gross:amount("gross"),payable:amount("payable"),cost:amount("cost"),
  journalId:uuid("journal_id").unique().references(()=>stockJournals.id),invoice:text("invoice"),
  posted:text("posted").notNull().default(""),due:text("due").notNull().default(""),
  postedBy:text("posted_by").notNull().default(""),
  payments:jsonb("payments").$type<import("../shared/purchases.ts").Payment[]>().notNull(),
  credit:text("credit"),credited:text("credited").notNull().default(""),reason:text("reason").notNull().default(""),
  // Posted partial returns: what was credited and what of it was paid back to the customer.
  returned:amount("returned"),refunded:amount("refunded"),
  // A manager's reason for discounts above the cap, recorded with the document.
  override:text("override").notNull().default(""),overrideBy:text("override_by").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),unique().on(t.tenantId,t.invoice),unique().on(t.tenantId,t.credit)]);

// Priced work sold without stock.
export const services=pgTable("sales_services",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  name:text("name").notNull(),category:text("category").notNull(),price:amount("price"),
  taxCode:text("tax_code").notNull().default(""),blocked:boolean("blocked").notNull().default(false),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no)]);

// A partial return of a posted sale. Someone other than the requester approves and posts it.
export const salesReturns=pgTable("sales_returns",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  saleId:uuid("sale_id").notNull().references(()=>sales.id),
  lines:jsonb("lines").$type<import("../shared/sales.ts").ReturnLine[]>().notNull(),
  reason:text("reason").notNull(),status:text("status").notNull().default("Requested"),
  requester:uuid("requester").notNull(),requestedBy:text("requested_by").notNull(),
  approvedBy:text("approved_by").notNull().default(""),decisionNote:text("decision_note").notNull().default(""),
  credit:amount("credit"),vat:amount("vat"),cost:amount("cost"),refund:amount("refund"),
  refundMethod:text("refund_method").notNull().default(""),refundReference:text("refund_reference").notNull().default(""),
  journalId:uuid("journal_id").references(()=>stockJournals.id),posted:text("posted").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("sales_return_sale").on(t.tenantId,t.saleId)]);

// Staff claims for money spent on the organisation's behalf, with evidence, approval and reimbursement.
export const expenseClaims=pgTable("expense_claims",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  claimant:uuid("claimant").notNull(),claimantName:text("claimant_name").notNull(),
  day:date("day").notNull(),account:text("account").notNull(),amount:amount("amount"),
  description:text("description").notNull(),status:text("status").notNull().default("Draft"),
  approver:uuid("approver"),approvedBy:text("approved_by").notNull().default(""),
  decisionNote:text("decision_note").notNull().default(""),
  paidFrom:text("paid_from").notNull().default(""),paidBy:text("paid_by").notNull().default(""),
  entryNo:text("entry_no").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("expense_claimant").on(t.tenantId,t.claimant,t.status)]);

// Money a customer paid ahead, or an advance paid to a supplier. Applied to invoices, refunded with a second person's approval.
export const deposits=pgTable("deposits",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  side:text("side").notNull(),partyId:uuid("party_id").notNull(),party:text("party").notNull(),
  kind:text("kind").notNull(),day:date("day").notNull(),amount:amount("amount"),
  method:text("method").notNull().default(""),reference:text("reference").notNull().default(""),note:text("note").notNull().default(""),
  applications:jsonb("applications").$type<import("../shared/deposits.ts").Application[]>().notNull().default([]),
  refunds:jsonb("refunds").$type<import("../shared/deposits.ts").Refund[]>().notNull().default([]),
  reversed:text("reversed").notNull().default(""),reversedBy:text("reversed_by").notNull().default(""),
  actor:text("actor").notNull(),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("deposit_party").on(t.tenantId,t.side,t.partyId)]);

// Monthly budget per income or expense account, in thousandths of UGX.
export const budgets=pgTable("finance_budgets",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),
  code:text("code").notNull(),month:text("month").notNull(),amount:amount("amount"),
  actor:text("actor").notNull(),...audit,
},t=>[unique().on(t.tenantId,t.code,t.month)]);

// ---------- Deals ----------
export const deals=pgTable("deals",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),
  title:text("title").notNull(),customerId:uuid("customer_id").notNull().references(()=>customers.id),customer:text("customer").notNull(),
  kind:text("kind").notNull(),stage:text("stage").notNull(),status:text("status").notNull().default("Open"),
  owner:uuid("owner").notNull(),ownerName:text("owner_name").notNull(),
  value:amount("value"),probability:integer("probability").notNull(),closeOn:date("close_on").notNull(),
  tender:jsonb("tender").$type<import("../shared/deals.ts").Tender>(),
  activities:jsonb("activities").$type<import("../shared/deals.ts").DealActivity[]>().notNull().default([]),
  costs:jsonb("costs").$type<import("../shared/deals.ts").DealCost[]>().notNull().default([]),
  saleId:uuid("sale_id").references(()=>sales.id),closedOn:text("closed_on").notNull().default(""),reason:text("reason").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("deal_owner").on(t.tenantId,t.owner,t.status)]);
export const dealTargets=pgTable("deal_targets",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),owner:uuid("owner").notNull(),ownerName:text("owner_name").notNull(),
  month:text("month").notNull(),amount:amount("amount"),actor:text("actor").notNull(),...audit,
},t=>[unique().on(t.tenantId,t.owner,t.month)]);

// ---------- Restaurant ----------
// A dish is a service and a counter item is a stock item, so settling a check is an ordinary sale.
export const menuItems=pgTable("menu_items",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),name:text("name").notNull(),category:text("category").notNull(),
  station:text("station").notNull(),kind:text("kind").notNull(),refId:uuid("ref_id").notNull(),price:amount("price"),
  blocked:boolean("blocked").notNull().default(false),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.refId)]);
export const restaurantChecks=pgTable("restaurant_checks",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),kind:text("kind").notNull(),
  label:text("label").notNull(),location:text("location").notNull(),status:text("status").notNull().default("Open"),
  customerId:uuid("customer_id").references(()=>customers.id),customer:text("customer").notNull().default(""),dueOn:text("due_on").notNull().default(""),
  lines:jsonb("lines").$type<import("../shared/restaurant.ts").CheckLine[]>().notNull().default([]),
  saleId:uuid("sale_id").references(()=>sales.id),waiter:text("waiter").notNull(),closedBy:text("closed_by").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("check_status").on(t.tenantId,t.status)]);

// ---------- Signatures ----------
export const signers=pgTable("signers",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),userId:uuid("user_id").notNull(),name:text("name").notNull(),
  title:text("title").notNull(),stamp:text("stamp").notNull().default(""),active:boolean("active").notNull().default(true),...audit,
},t=>[unique().on(t.tenantId,t.userId)]);
// The signed snapshot never changes. A signature is revoked, not deleted.
export const documentSignatures=pgTable("document_signatures",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),source:text("source").notNull(),recordId:uuid("record_id").notNull(),
  no:text("no").notNull(),version:integer("version").notNull(),hash:text("hash").notNull(),
  snapshot:jsonb("snapshot").$type<import("../shared/documents.ts").DocumentSnapshot>().notNull(),
  signer:uuid("signer").notNull(),signerName:text("signer_name").notNull(),title:text("title").notNull(),stamp:text("stamp").notNull(),
  note:text("note").notNull().default(""),code:text("code").notNull(),signedAt:timestamp("signed_at",{withTimezone:true}).notNull().defaultNow(),
  revoked:text("revoked").notNull().default(""),revokedBy:text("revoked_by").notNull().default(""),
},t=>[unique().on(t.tenantId,t.code),index("signature_record").on(t.tenantId,t.source,t.recordId)]);

// ---------- Advanced reports ----------
export const reportSchedules=pgTable("report_schedules",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),report:text("report").notNull(),name:text("name").notNull(),
  frequency:text("frequency").notNull(),startOn:date("start_on").notNull(),nextOn:date("next_on").notNull(),
  status:text("status").notNull().default("Active"),reason:text("reason").notNull().default(""),
  owner:uuid("owner").notNull(),ownerName:text("owner_name").notNull(),recipients:uuid("recipients").array().notNull(),
  email:boolean("email").notNull().default(false),revision:integer("revision").notNull().default(0),...audit,
},t=>[index("report_due").on(t.tenantId,t.status,t.nextOn)]);
export const reportRuns=pgTable("report_runs",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),scheduleId:uuid("schedule_id").notNull().references(()=>reportSchedules.id),
  report:text("report").notNull(),name:text("name").notNull(),day:date("day").notNull(),recipients:uuid("recipients").array().notNull(),
  content:jsonb("content").$type<import("../shared/reports.ts").ReportTable>().notNull(),
  createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[unique().on(t.tenantId,t.scheduleId,t.day)]);

// ---------- External sharing ----------
// Only a hash of the link's secret is kept. The link shows the snapshot taken when it was made.
export const publicLinks=pgTable("public_links",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),tokenHash:text("token_hash").notNull().unique(),
  source:text("source").notNull(),recordId:uuid("record_id").notNull(),no:text("no").notNull(),hash:text("hash").notNull(),
  snapshot:jsonb("snapshot").$type<import("../shared/documents.ts").DocumentSnapshot>().notNull(),
  expiresOn:date("expires_on").notNull(),views:integer("views").notNull().default(0),lastViewed:timestamp("last_viewed",{withTimezone:true}),
  createdBy:text("created_by").notNull(),revoked:text("revoked").notNull().default(""),revokedBy:text("revoked_by").notNull().default(""),...audit,
},t=>[index("public_link_record").on(t.tenantId,t.source,t.recordId)]);
export const messages=pgTable("messages",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),recipient:text("recipient").notNull(),subject:text("subject").notNull(),
  body:text("body").notNull(),linkId:uuid("link_id").references(()=>publicLinks.id),status:text("status").notNull().default("Queued"),
  attempts:integer("attempts").notNull().default(0),nextAt:timestamp("next_at",{withTimezone:true}).notNull().defaultNow(),
  error:text("error").notNull().default(""),sentAt:timestamp("sent_at",{withTimezone:true}),createdBy:text("created_by").notNull(),...audit,
},t=>[index("message_queue").on(t.tenantId,t.status,t.nextAt)]);

// ---------- Linked organisations ----------
// Who in this organisation may open a linked one. Row security keeps it inside the organisation that holds the link.
export const enterpriseAccess=pgTable("enterprise_access",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),userId:uuid("user_id").notNull(),linkId:uuid("link_id").notNull(),
  level:text("level").notNull(),grantedBy:text("granted_by").notNull(),...audit,
},t=>[unique().on(t.tenantId,t.userId,t.linkId)]);
// Rows platform support prepared. Nothing is created until the organisation's own administrator accepts them.
export const supportImports=pgTable("support_imports",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),kind:text("kind").notNull(),note:text("note").notNull(),
  rows:jsonb("rows").$type<Record<string,string>[]>().notNull(),status:text("status").notNull().default("Waiting"),
  preparedBy:text("prepared_by").notNull(),decidedBy:text("decided_by").notNull().default(""),...audit,
});

// Everything below lives in the platform schema, which the role tenant work runs as cannot open at all.
// A link is an agreement: the member offers its data, the holder accepts with a one-time code, either side ends it.
export const orgLinks=platform.table("org_links",{
  id:uuid("id").primaryKey().defaultRandom(),member:uuid("member").notNull().references(()=>tenants.id),holder:uuid("holder").references(()=>tenants.id),
  codeHash:text("code_hash").notNull().unique(),status:text("status").notNull().default("Offered"),grants:text("grants").array().notNull(),
  expiresOn:date("expires_on").notNull(),offeredBy:text("offered_by").notNull(),acceptedBy:text("accepted_by").notNull().default(""),
  acceptedAt:timestamp("accepted_at",{withTimezone:true}),endedBy:text("ended_by").notNull().default(""),reason:text("reason").notNull().default(""),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[index("org_link_member").on(t.member,t.status),index("org_link_holder").on(t.holder,t.status)]);
export const consignments=platform.table("consignments",{
  id:uuid("id").primaryKey().defaultRandom(),no:text("no").notNull(),linkId:uuid("link_id").notNull().references(()=>orgLinks.id),
  sender:uuid("sender").notNull().references(()=>tenants.id),receiver:uuid("receiver").notNull().references(()=>tenants.id),
  location:text("location").notNull(),reason:text("reason").notNull(),status:text("status").notNull().default("In transit"),
  journalId:uuid("journal_id").notNull(),lines:jsonb("lines").$type<import("../shared/enterprise.ts").ConsignmentLine[]>().notNull(),
  history:jsonb("history").$type<import("../shared/enterprise.ts").ConsignmentEvent[]>().notNull(),
  revision:integer("revision").notNull().default(0),...audit,
},t=>[index("consignment_sender").on(t.sender,t.status),index("consignment_receiver").on(t.receiver,t.status)]);

// ---------- Platform operations ----------
export const platformState=platform.table("state",{key:text("key").primaryKey(),value:jsonb("value").$type<unknown>().notNull(),updatedAt:timestamp("updated_at",{withTimezone:true}).notNull().defaultNow()});
export const platformAudit=platform.table("audit",{
  id:uuid("id").primaryKey().defaultRandom(),actor:text("actor").notNull(),action:text("action").notNull(),subject:text("subject").notNull(),
  detail:text("detail").notNull().default(""),createdAt:timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},t=>[index("platform_audit_at").on(t.createdAt)]);
// Faults grouped by kind and place. Never the message, which can carry personal data.
export const platformErrors=platform.table("errors",{
  id:text("id").primaryKey(),name:text("name").notNull(),place:text("place").notNull(),times:integer("times").notNull().default(1),
  firstAt:timestamp("first_at",{withTimezone:true}).notNull().defaultNow(),lastAt:timestamp("last_at",{withTimezone:true}).notNull().defaultNow(),
});
export const agents=platform.table("agents",{
  id:uuid("id").primaryKey().defaultRandom(),name:text("name").notNull(),contact:text("contact").notNull(),code:text("code").notNull().unique(),
  rate:integer("rate").notNull(),reward:amount("reward"),active:boolean("active").notNull().default(true),...audit,
});
export const registrations=platform.table("registrations",{
  id:uuid("id").primaryKey().defaultRandom(),name:text("name").notNull(),slug:text("slug").notNull(),contact:text("contact").notNull(),email:text("email").notNull(),
  phone:text("phone").notNull(),note:text("note").notNull(),agentId:uuid("agent_id").references(()=>agents.id),status:text("status").notNull().default("Pending"),
  evidence:text("evidence").notNull().default(""),decidedBy:text("decided_by").notNull().default(""),tenantId:uuid("tenant_id").references(()=>tenants.id),
  verifiedAt:timestamp("verified_at",{withTimezone:true}),provisionedAt:timestamp("provisioned_at",{withTimezone:true}),revision:integer("revision").notNull().default(0),...audit,
},t=>[index("registration_status").on(t.status,t.createdAt)]);
export const plans=platform.table("plans",{
  id:uuid("id").primaryKey().defaultRandom(),name:text("name").notNull().unique(),price:amount("price"),userLimit:integer("user_limit"),active:boolean("active").notNull().default(true),...audit,
});
export const subscriptions=platform.table("subscriptions",{
  tenantId:uuid("tenant_id").primaryKey().references(()=>tenants.id),planId:uuid("plan_id").notNull().references(()=>plans.id),status:text("status").notNull(),
  renewsOn:date("renews_on").notNull(),agentId:uuid("agent_id").references(()=>agents.id),revision:integer("revision").notNull().default(0),...audit,
});
export const platformPayments=platform.table("payments",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:uuid("tenant_id").notNull().references(()=>tenants.id),amount:amount("amount"),months:integer("months").notNull(),
  method:text("method").notNull(),reference:text("reference").notNull().unique(),day:date("day").notNull(),recordedBy:text("recorded_by").notNull(),...audit,
});
// Every verified provider message is kept, applied or not, and its id stops it being applied twice.
export const billingEvents=platform.table("billing_events",{
  id:text("id").primaryKey(),payload:jsonb("payload").$type<Record<string,unknown>>().notNull(),status:text("status").notNull(),reason:text("reason").notNull().default(""),
  receivedAt:timestamp("received_at",{withTimezone:true}).notNull().defaultNow(),decidedBy:text("decided_by").notNull().default(""),
});
export const commissions=platform.table("commissions",{
  id:uuid("id").primaryKey().defaultRandom(),agentId:uuid("agent_id").notNull().references(()=>agents.id),tenantId:uuid("tenant_id").notNull().references(()=>tenants.id),
  paymentId:uuid("payment_id").notNull().references(()=>platformPayments.id),kind:text("kind").notNull(),amount:amount("amount"),status:text("status").notNull().default("Pending"),
  reference:text("reference").notNull().default(""),decidedBy:text("decided_by").notNull().default(""),...audit,
},t=>[unique().on(t.paymentId,t.kind)]);

// ---------- Performance, recruitment, joining and leaving ----------

export const performanceCycles=pgTable("performance_cycles",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),name:text("name").notNull(),starts:date("starts").notNull(),ends:date("ends").notNull(),
  status:text("status").notNull().default("Open"),goalShare:integer("goal_share").notNull(),
  criteria:jsonb("criteria").$type<import("../shared/hr.ts").Criterion[]>().notNull(),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.name)]);
export const performanceGoals=pgTable("performance_goals",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),cycleId:uuid("cycle_id").notNull().references(()=>performanceCycles.id),
  employee:uuid("employee").notNull().references(()=>employees.id),kind:text("kind").notNull(),title:text("title").notNull(),detail:text("detail").notNull().default(""),
  weight:integer("weight").notNull(),due:date("due").notNull(),status:text("status").notNull(),progress:integer("progress").notNull().default(0),
  measures:jsonb("measures").$type<import("../shared/hr.ts").Measure[]>().notNull().default([]),
  history:jsonb("history").$type<import("../shared/hr.ts").HrEvent[]>().notNull().default([]),revision:integer("revision").notNull().default(0),...audit,
},t=>[index("performance_goal_person").on(t.tenantId,t.cycleId,t.employee)]);
export const performanceReviews=pgTable("performance_reviews",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),cycleId:uuid("cycle_id").notNull().references(()=>performanceCycles.id),
  employee:uuid("employee").notNull().references(()=>employees.id),status:text("status").notNull(),
  self:jsonb("self").$type<import("../shared/hr.ts").Assessment>(),manager:jsonb("manager").$type<import("../shared/hr.ts").Assessment>(),
  reviewerId:uuid("reviewer_id"),result:jsonb("result").$type<import("../shared/hr.ts").ReviewResult>(),response:text("response").notNull().default(""),
  history:jsonb("history").$type<import("../shared/hr.ts").HrEvent[]>().notNull().default([]),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.cycleId,t.employee)]);
export const vacancies=pgTable("vacancies",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),title:text("title").notNull(),departmentCode:text("department_code").notNull().default(""),
  employment:text("employment").notNull(),places:integer("places").notNull(),description:text("description").notNull(),requirements:text("requirements").notNull().default(""),
  closesOn:date("closes_on").notNull(),status:text("status").notNull(),isPublic:boolean("is_public").notNull().default(false),requestedBy:uuid("requested_by").notNull(),
  history:jsonb("history").$type<import("../shared/hr.ts").HrEvent[]>().notNull().default([]),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no)]);
export const applications=pgTable("applications",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),vacancyId:uuid("vacancy_id").notNull().references(()=>vacancies.id),
  name:text("name").notNull(),email:text("email").notNull(),phone:text("phone").notNull(),letter:text("letter").notNull().default(""),source:text("source").notNull(),
  stage:text("stage").notNull().default("New"),interviews:jsonb("interviews").$type<import("../shared/hr.ts").Interview[]>().notNull().default([]),
  offer:jsonb("offer").$type<import("../shared/hr.ts").Offer>(),employee:uuid("employee").references(()=>employees.id),
  history:jsonb("history").$type<import("../shared/hr.ts").HrEvent[]>().notNull().default([]),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("application_vacancy").on(t.tenantId,t.vacancyId)]);
export const lifecycleCases=pgTable("lifecycle_cases",{
  id:uuid("id").primaryKey().defaultRandom(),tenantId:tenantId(),no:text("no").notNull(),employee:uuid("employee").notNull().references(()=>employees.id),
  kind:text("kind").notNull(),reason:text("reason").notNull().default(""),letter:text("letter").notNull().default(""),day:date("day").notNull(),status:text("status").notNull(),
  steps:jsonb("steps").$type<import("../shared/hr.ts").Step[]>().notNull().default([]),interview:jsonb("interview").$type<import("../shared/hr.ts").ExitInterview>(),
  history:jsonb("history").$type<import("../shared/hr.ts").HrEvent[]>().notNull().default([]),revision:integer("revision").notNull().default(0),...audit,
},t=>[unique().on(t.tenantId,t.no),index("lifecycle_person").on(t.tenantId,t.employee)]);
export const lifecycleTemplates=pgTable("lifecycle_templates",{
  tenantId:tenantId(),kind:text("kind").notNull(),steps:jsonb("steps").$type<import("../shared/hr.ts").TemplateStep[]>().notNull(),...audit,
},t=>[primaryKey({columns:[t.tenantId,t.kind]})]);
