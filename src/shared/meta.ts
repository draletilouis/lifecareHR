// Metadata that drives every screen, like Business Central's table and page objects.
// Safe to import from both client and server.

export type FieldType =
  | "code"
  | "text"
  | "email"
  | "phone"
  | "integer"
  | "boolean"
  | "date"
  | "datetime"
  | "option"
  | "lookup"
  | "guid";

/**
 * Who may see a field.
 * - personal: home contact details. The employee and HR see them; department heads do not.
 * - restricted: identity and bank details. Only HR and administrators.
 */
export type Sensitivity = "personal" | "restricted";

export interface FieldDef {
  name: string;
  caption: string;
  type: FieldType;
  maxLength?: number;
  required?: boolean;
  /** Defaults to true. System fields (timestamps, counters) set false. */
  editable?: boolean;
  min?: number;
  max?: number;
  width?: number;
  options?: { value: string; caption: string }[];
  /** For lookup fields: the table and its key field the value must exist in. */
  relation?: { table: string; field: string };
  sensitivity?: Sensitivity;
}

export interface TableDef {
  id: string;
  caption: string;
  /** User-facing key shown in titles, e.g. Code or No. */
  keyField: string;
  /** Second field shown in titles, e.g. Name or Description. */
  descriptionField?: string;
  fields: FieldDef[];
  /** System tables cannot be inserted, edited or deleted by users. */
  readOnly?: boolean;
  /** The key is taken from this number series when a record is created. */
  noSeries?: string;
  /** Fields that tie a record to an employee and a department, for "own records" and "my department" access. */
  scope?: { employee?: string; department?: string };
  /** Records with blocked = true cannot be picked in lookups. */
  blockedField?: string;
}

export type FactBoxKind = "recordDetails" | "changeLog" | "employmentHistory";

export interface ListPageDef {
  kind: "list";
  id: string;
  caption: string;
  table: string;
  columns: string[];
  cardPage?: string;
  factboxes?: FactBoxKind[];
  defaultSort?: { field: string; dir: "asc" | "desc" };
}

export interface CardPageDef {
  kind: "card";
  id: string;
  caption: string;
  table: string;
  listPage: string;
  groups: { caption: string; fields: string[] }[];
  factboxes?: FactBoxKind[];
}

export type PageDef = ListPageDef | CardPageDef;

const systemFields: FieldDef[] = [
  { name: "createdAt", caption: "Created", type: "datetime", editable: false },
  { name: "updatedAt", caption: "Last modified", type: "datetime", editable: false },
];

export const EMPLOYEE_STATUS = [
  { value: "active", caption: "Active" },
  { value: "suspended", caption: "Suspended" },
  { value: "terminated", caption: "Terminated" },
];

export const ROLE_OPTIONS = [
  { value: "admin", caption: "Administrator" },
  { value: "hr", caption: "HR Officer" },
  { value: "head", caption: "Department Head" },
  { value: "staff", caption: "Staff" },
];

export const tables: Record<string, TableDef> = {
  departments: {
    id: "departments",
    caption: "Department",
    keyField: "code",
    descriptionField: "name",
    blockedField: "blocked",
    fields: [
      { name: "code", caption: "Code", type: "code", maxLength: 20, required: true, width: 120 },
      { name: "name", caption: "Name", type: "text", maxLength: 100, required: true, width: 240 },
      { name: "costCenter", caption: "Cost centre", type: "code", maxLength: 20, width: 120 },
      { name: "blocked", caption: "Blocked", type: "boolean", width: 90 },
      ...systemFields,
    ],
  },
  employees: {
    id: "employees",
    caption: "Employee",
    keyField: "no",
    descriptionField: "fullName",
    noSeries: "EMP",
    scope: { employee: "no", department: "departmentCode" },
    fields: [
      { name: "no", caption: "No.", type: "code", maxLength: 20, editable: false, width: 100 },
      { name: "firstName", caption: "First name", type: "text", maxLength: 50, required: true },
      { name: "middleName", caption: "Middle name", type: "text", maxLength: 50 },
      { name: "lastName", caption: "Last name", type: "text", maxLength: 50, required: true },
      { name: "fullName", caption: "Full name", type: "text", editable: false, width: 220 },
      { name: "jobTitle", caption: "Job title", type: "text", maxLength: 100, width: 200 },
      { name: "status", caption: "Status", type: "option", options: EMPLOYEE_STATUS, width: 110 },
      {
        name: "departmentCode",
        caption: "Department",
        type: "lookup",
        relation: { table: "departments", field: "code" },
        maxLength: 20,
        width: 120,
      },
      { name: "managerNo", caption: "Reports to", type: "lookup", relation: { table: "employees", field: "no" }, maxLength: 20, width: 110 },
      { name: "employmentDate", caption: "Employment date", type: "date", width: 130 },
      { name: "terminationDate", caption: "Termination date", type: "date", width: 130 },
      { name: "workEmail", caption: "Work email", type: "email", maxLength: 120, width: 220 },
      { name: "workPhone", caption: "Work phone", type: "phone", maxLength: 30, width: 140 },
      { name: "personalPhone", caption: "Personal phone", type: "phone", maxLength: 30, sensitivity: "personal" },
      { name: "homeAddress", caption: "Home address", type: "text", maxLength: 200, sensitivity: "personal" },
      { name: "emergencyContactName", caption: "Emergency contact", type: "text", maxLength: 100, sensitivity: "personal" },
      { name: "emergencyContactPhone", caption: "Emergency contact phone", type: "phone", maxLength: 30, sensitivity: "personal" },
      { name: "birthDate", caption: "Date of birth", type: "date", sensitivity: "restricted" },
      {
        name: "gender",
        caption: "Gender",
        type: "option",
        options: [
          { value: "", caption: "" },
          { value: "female", caption: "Female" },
          { value: "male", caption: "Male" },
        ],
        sensitivity: "restricted",
      },
      { name: "nationalId", caption: "National ID (NIN)", type: "code", maxLength: 20, sensitivity: "restricted" },
      { name: "bankName", caption: "Bank", type: "text", maxLength: 100, sensitivity: "restricted" },
      { name: "bankAccountNo", caption: "Bank account no.", type: "code", maxLength: 30, sensitivity: "restricted" },
      ...systemFields,
    ],
  },
  employmentHistory: {
    id: "employmentHistory",
    caption: "Employment History Entry",
    keyField: "employeeNo",
    readOnly: true,
    scope: { employee: "employeeNo" },
    fields: [
      { name: "effectiveDate", caption: "Date", type: "date", width: 110 },
      { name: "employeeNo", caption: "Employee no.", type: "code", width: 110 },
      { name: "employeeName", caption: "Employee", type: "text", width: 180 },
      { name: "type", caption: "Event", type: "text", width: 130 },
      { name: "oldValue", caption: "From", type: "text", width: 150 },
      { name: "newValue", caption: "To", type: "text", width: 150 },
      { name: "userName", caption: "Recorded by", type: "text", width: 150 },
      { name: "createdAt", caption: "Recorded at", type: "datetime", width: 160 },
    ],
  },
  users: {
    id: "users",
    caption: "User",
    keyField: "email",
    descriptionField: "fullName",
    fields: [
      { name: "email", caption: "Email", type: "email", maxLength: 120, required: true, width: 240 },
      { name: "fullName", caption: "Full name", type: "text", maxLength: 100, required: true, width: 200 },
      { name: "role", caption: "Role", type: "option", options: ROLE_OPTIONS, width: 140 },
      { name: "employeeNo", caption: "Employee no.", type: "lookup", relation: { table: "employees", field: "no" }, maxLength: 20, width: 120 },
      { name: "blocked", caption: "Blocked", type: "boolean", width: 90 },
      { name: "hasPassword", caption: "Password set", type: "boolean", editable: false, width: 110 },
      { name: "lastSignInAt", caption: "Last sign-in", type: "datetime", editable: false, width: 160 },
      { name: "lockedUntil", caption: "Locked until", type: "datetime", editable: false },
      ...systemFields,
    ],
  },
  noSeries: {
    id: "noSeries",
    caption: "No. Series",
    keyField: "code",
    descriptionField: "description",
    fields: [
      { name: "code", caption: "Code", type: "code", maxLength: 20, required: true, width: 110 },
      { name: "description", caption: "Description", type: "text", maxLength: 100, width: 220 },
      { name: "prefix", caption: "Prefix", type: "code", maxLength: 20, width: 90 },
      { name: "digits", caption: "Digits", type: "integer", min: 1, max: 10, width: 80 },
      { name: "yearly", caption: "Restart each year", type: "boolean", width: 140 },
      { name: "lastNoUsed", caption: "Last no. used", type: "integer", editable: false, width: 110 },
      { name: "lastYear", caption: "Last year used", type: "integer", editable: false, width: 110 },
      ...systemFields,
    ],
  },
  changeLog: {
    id: "changeLog",
    caption: "Change Log Entry",
    keyField: "recordKey",
    readOnly: true,
    fields: [
      { name: "createdAt", caption: "Date and time", type: "datetime", width: 170 },
      { name: "userName", caption: "User", type: "text", width: 160 },
      { name: "tableId", caption: "Table", type: "text", width: 120 },
      { name: "recordKey", caption: "Record", type: "text", width: 120 },
      { name: "type", caption: "Type", type: "text", width: 80 },
      { name: "field", caption: "Field", type: "text", width: 120 },
      { name: "oldValue", caption: "Old value", type: "text", width: 160 },
      { name: "newValue", caption: "New value", type: "text", width: 160 },
      { name: "recordId", caption: "Record ID", type: "guid" },
    ],
  },
};

export const pages: Record<string, PageDef> = {
  employees: {
    kind: "list",
    id: "employees",
    caption: "Employees",
    table: "employees",
    columns: ["no", "fullName", "jobTitle", "departmentCode", "status", "workPhone", "workEmail"],
    cardPage: "employee",
    factboxes: ["employmentHistory", "recordDetails"],
    defaultSort: { field: "no", dir: "asc" },
  },
  employee: {
    kind: "card",
    id: "employee",
    caption: "Employee Card",
    table: "employees",
    listPage: "employees",
    groups: [
      { caption: "General", fields: ["no", "firstName", "middleName", "lastName", "jobTitle", "status"] },
      { caption: "Employment", fields: ["departmentCode", "managerNo", "employmentDate", "terminationDate"] },
      { caption: "Communication", fields: ["workEmail", "workPhone"] },
      { caption: "Personal", fields: ["personalPhone", "homeAddress", "emergencyContactName", "emergencyContactPhone"] },
      { caption: "Identity", fields: ["birthDate", "gender", "nationalId"] },
      { caption: "Payments", fields: ["bankName", "bankAccountNo"] },
    ],
    factboxes: ["employmentHistory", "recordDetails", "changeLog"],
  },
  "employment-history": {
    kind: "list",
    id: "employment-history",
    caption: "Employment History",
    table: "employmentHistory",
    columns: ["effectiveDate", "employeeNo", "employeeName", "type", "oldValue", "newValue", "userName"],
    defaultSort: { field: "createdAt", dir: "desc" },
  },
  departments: {
    kind: "list",
    id: "departments",
    caption: "Departments",
    table: "departments",
    columns: ["code", "name", "costCenter", "blocked"],
    cardPage: "department",
    factboxes: ["recordDetails", "changeLog"],
    defaultSort: { field: "code", dir: "asc" },
  },
  department: {
    kind: "card",
    id: "department",
    caption: "Department Card",
    table: "departments",
    listPage: "departments",
    groups: [
      { caption: "General", fields: ["code", "name", "blocked"] },
      { caption: "Dimensions", fields: ["costCenter"] },
    ],
    factboxes: ["recordDetails", "changeLog"],
  },
  users: {
    kind: "list",
    id: "users",
    caption: "Users",
    table: "users",
    columns: ["email", "fullName", "role", "employeeNo", "blocked", "hasPassword", "lastSignInAt"],
    cardPage: "user",
    factboxes: ["recordDetails", "changeLog"],
    defaultSort: { field: "email", dir: "asc" },
  },
  user: {
    kind: "card",
    id: "user",
    caption: "User Card",
    table: "users",
    listPage: "users",
    groups: [
      { caption: "General", fields: ["email", "fullName", "role", "employeeNo", "blocked"] },
      { caption: "Sign-in", fields: ["hasPassword", "lastSignInAt", "lockedUntil"] },
    ],
    factboxes: ["recordDetails", "changeLog"],
  },
  "no-series": {
    kind: "list",
    id: "no-series",
    caption: "No. Series",
    table: "noSeries",
    columns: ["code", "description", "prefix", "digits", "yearly", "lastNoUsed", "lastYear"],
    cardPage: "no-series-card",
    factboxes: ["recordDetails", "changeLog"],
    defaultSort: { field: "code", dir: "asc" },
  },
  "no-series-card": {
    kind: "card",
    id: "no-series-card",
    caption: "No. Series Card",
    table: "noSeries",
    listPage: "no-series",
    groups: [
      { caption: "General", fields: ["code", "description"] },
      { caption: "Numbering", fields: ["prefix", "digits", "yearly", "lastNoUsed", "lastYear"] },
    ],
    factboxes: ["recordDetails", "changeLog"],
  },
  "change-log": {
    kind: "list",
    id: "change-log",
    caption: "Change Log Entries",
    table: "changeLog",
    columns: ["createdAt", "userName", "tableId", "recordKey", "type", "field", "oldValue", "newValue"],
    defaultSort: { field: "createdAt", dir: "desc" },
  },
};

// ---- Users, roles and Role Centers ----

export type RoleId = "admin" | "hr" | "head" | "staff";

/** The signed-in user, as the browser sees it. */
export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: RoleId;
  employeeNo: string | null;
  departmentCode: string | null;
}

export interface CueDef {
  caption: string;
  page: string;
  filters?: Record<string, string>;
}

export interface RoleDef {
  id: RoleId;
  caption: string;
  nav: { caption: string; page: string }[];
  cues: { group: string; items: CueDef[] }[];
  actions: { caption: string; page: string; newRecord?: boolean }[];
}

export const roles: Record<RoleId, RoleDef> = {
  admin: {
    id: "admin",
    caption: "Administrator",
    nav: [
      { caption: "Employees", page: "employees" },
      { caption: "Departments", page: "departments" },
      { caption: "Users", page: "users" },
      { caption: "No. Series", page: "no-series" },
      { caption: "Change Log", page: "change-log" },
    ],
    cues: [
      {
        group: "People",
        items: [
          { caption: "Active employees", page: "employees", filters: { status: "active" } },
          { caption: "Suspended", page: "employees", filters: { status: "suspended" } },
        ],
      },
      {
        group: "Access",
        items: [
          { caption: "Users", page: "users" },
          { caption: "Blocked users", page: "users", filters: { blocked: "true" } },
          { caption: "Changes today", page: "change-log", filters: { createdAt: "today" } },
        ],
      },
    ],
    actions: [
      { caption: "New employee", page: "employee", newRecord: true },
      { caption: "New user", page: "user", newRecord: true },
      { caption: "Departments", page: "departments" },
    ],
  },
  hr: {
    id: "hr",
    caption: "HR Officer",
    nav: [
      { caption: "Employees", page: "employees" },
      { caption: "Employment History", page: "employment-history" },
      { caption: "Departments", page: "departments" },
      { caption: "Change Log", page: "change-log" },
    ],
    cues: [
      {
        group: "People",
        items: [
          { caption: "Active employees", page: "employees", filters: { status: "active" } },
          { caption: "Suspended", page: "employees", filters: { status: "suspended" } },
          { caption: "Terminated", page: "employees", filters: { status: "terminated" } },
        ],
      },
      {
        group: "Activity",
        items: [
          { caption: "Changes today", page: "change-log", filters: { createdAt: "today" } },
          { caption: "Departments", page: "departments", filters: { blocked: "false" } },
        ],
      },
    ],
    actions: [
      { caption: "New employee", page: "employee", newRecord: true },
      { caption: "Employment history", page: "employment-history" },
    ],
  },
  head: {
    id: "head",
    caption: "Department Head",
    nav: [
      { caption: "My team", page: "employees" },
      { caption: "Departments", page: "departments" },
    ],
    cues: [{ group: "My team", items: [{ caption: "Active staff", page: "employees", filters: { status: "active" } }] }],
    actions: [{ caption: "My team", page: "employees" }],
  },
  staff: {
    id: "staff",
    caption: "Staff",
    nav: [
      { caption: "My record", page: "employees" },
      { caption: "My history", page: "employment-history" },
    ],
    cues: [],
    actions: [
      { caption: "My record", page: "employees" },
      { caption: "My employment history", page: "employment-history" },
    ],
  },
};

// ---- Permission sets ----

/** R = read, I = insert, M = modify, D = delete. */
export type Access = "R" | "RM" | "RIM" | "RIMD";

export interface TablePermission {
  access: Access;
  /** all = every record; department = records in the user's department; self = the user's own records. */
  scope?: "all" | "department" | "self";
  /** Field groups this role cannot see at all. */
  hide?: Sensitivity[];
  /** On their own record, the user may change fields of these groups even when access is read-only. */
  selfEdit?: Sensitivity[];
}

export const permissionSets: Record<RoleId, Record<string, TablePermission>> = {
  admin: {
    employees: { access: "RIMD" },
    employmentHistory: { access: "R" },
    departments: { access: "RIMD" },
    users: { access: "RIMD" },
    noSeries: { access: "RIMD" },
    changeLog: { access: "R" },
  },
  hr: {
    employees: { access: "RIM" },
    employmentHistory: { access: "R" },
    departments: { access: "RIMD" },
    noSeries: { access: "R" },
    changeLog: { access: "R" },
  },
  head: {
    employees: { access: "R", scope: "department", hide: ["personal", "restricted"], selfEdit: ["personal"] },
    departments: { access: "R" },
  },
  staff: {
    employees: { access: "R", scope: "self", selfEdit: ["personal"] },
    employmentHistory: { access: "R", scope: "self" },
  },
};

export function permissionFor(role: RoleId, tableId: string): TablePermission | undefined {
  return permissionSets[role][tableId];
}

export function accessTo(role: RoleId, tableId: string): Access | undefined {
  return permissionFor(role, tableId)?.access;
}

export function canInsert(role: RoleId, table: TableDef) {
  return !table.readOnly && (accessTo(role, table.id) ?? "").includes("I");
}

export function canDelete(role: RoleId, table: TableDef) {
  return !table.readOnly && (accessTo(role, table.id) ?? "").includes("D");
}

/** Can this role change records in the table at all (ignoring self-edit)? */
export function canWrite(role: RoleId, table: TableDef) {
  return !table.readOnly && (accessTo(role, table.id) ?? "").includes("M");
}

export function fieldVisible(role: RoleId, table: TableDef, f: FieldDef, ownRecord = false) {
  const p = permissionFor(role, table.id);
  if (!p) return false;
  if (!f.sensitivity) return true;
  if (ownRecord) return true; // everyone may see their own personal and identity details
  return !p.hide?.includes(f.sensitivity);
}

/** May this user change this field on this record? */
export function fieldWritable(role: RoleId, table: TableDef, f: FieldDef, ownRecord: boolean) {
  if (!isEditable(table, f)) return false;
  if (canWrite(role, table)) return true;
  const p = permissionFor(role, table.id);
  return ownRecord && !!f.sensitivity && !!p?.selfEdit?.includes(f.sensitivity);
}

export function isOwnRecord(user: Pick<SessionUser, "employeeNo">, table: TableDef, row: Record<string, unknown> | undefined) {
  const field = table.scope?.employee;
  return !!(field && row && user.employeeNo && row[field] === user.employeeNo);
}

export function fieldOf(table: TableDef, name: string): FieldDef {
  const f = table.fields.find((x) => x.name === name);
  if (!f) throw new Error(`Field ${name} not found in ${table.id}`);
  return f;
}

export function isEditable(table: TableDef, f: FieldDef) {
  return !table.readOnly && f.editable !== false;
}
