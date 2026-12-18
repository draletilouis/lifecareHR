import { sql } from "drizzle-orm";
import { boolean, date, index, integer, pgTable, text, timestamp, unique, uuid, varchar } from "drizzle-orm/pg-core";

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

export const contractors = pgTable(
  "contractors",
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
  (t) => [unique("contractors_tenant_no_unique").on(t.tenantId, t.no)],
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
