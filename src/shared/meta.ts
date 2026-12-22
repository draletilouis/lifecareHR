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
  /** A lookup whose target table depends on another field, e.g. Party No. points at employees or vendors. */
  /** Worked out by the server (not stored), so it cannot be filtered or sorted on. */
  computed?: boolean;
  relationSwitch?: { field: string; cases: Record<string, { table: string; field: string }> };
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
  /** employee: the field holding the employee no.; employeeWhen: extra conditions for a record to be that employee's (e.g. partyType = employee). */
  scope?: { employee?: string; employeeWhen?: Record<string, string>; department?: string };
  /** Records with blocked = true cannot be picked in lookups. */
  blockedField?: string;
  /** Document locking: fields can only change while `field` has one of the `editableIn` values (like a Released document). */
  lock?: { field: string; editableIn: string[] };
  /** Process actions on a record, e.g. Activate, Renew, Terminate. */
  actions?: ActionDef[];
  /** Files can be attached to records of this table. */
  attachments?: boolean;
}

export interface ActionDef {
  id: string;
  caption: string;
  /** Short explanation shown in the confirmation dialog. */
  description: string;
  /** The action is offered only when these fields have one of these values. */
  when?: Record<string, string[]>;
  /** Values the user enters when running the action. */
  params?: FieldDef[];
  /** "insert" actions create a new record and need insert rights; others need modify rights. */
  needs: "modify" | "insert";
}

export type FactBoxKind = "recordDetails" | "changeLog" | "employmentHistory" | "attachments" | "partyContracts";

export interface ListPageDef {
  kind: "list";
  id: string;
  caption: string;
  table: string;
  columns: string[];
  cardPage?: string;
  factboxes?: FactBoxKind[];
  defaultSort?: { field: string; dir: "asc" | "desc" };
  /** A fixed filter: the list only ever shows these records, and New starts a record with these values. */
  filter?: Record<string, string>;
  /** Caption of the New action in menus, e.g. "New vendor contract"; defaults to "New <table caption>". */
  newCaption?: string;
}

/** Where New on a list page goes: its card page, carrying the list's fixed values (v.<field>=value). */
export function newRecordHref(page: ListPageDef): string {
  const q = new URLSearchParams(Object.entries(page.filter ?? {}).map(([k, v]) => ["v." + k, v])).toString();
  return `/p/${page.cardPage}/new${q ? "?" + q : ""}`;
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

/** How a number series numbers new records: assigned automatically, or typed by the user. */
export const NUMBERING = [
  { value: "automatic", caption: "Automatic" },
  { value: "manual", caption: "Manual" },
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

export const VENDOR_KINDS = [
  { value: "company", caption: "Company" },
  { value: "individual", caption: "Individual" },
];

export const PARTY_TYPES = [
  { value: "employee", caption: "Employee" },
  { value: "vendor", caption: "Vendor" },
];

export const CONTRACT_TYPES = [
  { value: "", caption: "" },
  { value: "permanent", caption: "Permanent" },
  { value: "fixed_term", caption: "Fixed-term" },
  { value: "probation", caption: "Probation" },
  { value: "internship", caption: "Internship" },
  { value: "locum", caption: "Locum" },
  { value: "consultancy", caption: "Consultancy" },
  { value: "service", caption: "Service agreement" },
];

export const CONTRACT_STATUS = [
  { value: "draft", caption: "Draft" },
  { value: "active", caption: "Active" },
  { value: "renewed", caption: "Renewed" },
  { value: "terminated", caption: "Terminated" },
];

export const PAY_BASIS = [
  { value: "", caption: "" },
  { value: "month", caption: "Per month" },
  { value: "day", caption: "Per day" },
  { value: "session", caption: "Per session" },
  { value: "total", caption: "Contract total" },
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
    attachments: true,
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
      { name:"payrollRole",caption:"Payroll access",type:"option",width:165,options:[
        {value:"",caption:"Self only"},{value:"prepare",caption:"Prepare and post"},{value:"approve",caption:"Review and approve"},{value:"pay",caption:"Pay approved batches"}
      ] },
      { name:"financeRole", caption:"Finance access", type:"option", width:155, options:[
        {value:"",caption:"None"},{value:"view",caption:"View books and reports"},{value:"post",caption:"Manage and post"},
      ] },
      { name: "inventoryRole", caption: "Inventory access", type: "option", width: 155, options: [
        {value:"",caption:"None"}, {value:"view",caption:"View stock and costs"}, {value:"operator",caption:"Prepare journals"}, {value:"manager",caption:"Manage and post"},
      ] },
      { name: "role", caption: "Role", type: "option", options: ROLE_OPTIONS, width: 140 },
      { name: "employeeNo", caption: "Employee no.", type: "lookup", relation: { table: "employees", field: "no" }, maxLength: 20, width: 120 },
      { name: "blocked", caption: "Blocked", type: "boolean", width: 90 },
      { name: "hasPassword", caption: "Password set", type: "boolean", editable: false, width: 110 },
      { name: "lastSignInAt", caption: "Last sign-in", type: "datetime", editable: false, width: 160 },
      { name: "lockedUntil", caption: "Locked until", type: "datetime", editable: false },
      ...systemFields,
    ],
  },
  vendors: {
    id: "vendors",
    caption: "Vendor",
    keyField: "no",
    descriptionField: "name",
    noSeries: "VEN",
    blockedField: "blocked",
    attachments: true,
    scope: { department: "departmentCode" },
    fields: [
      { name: "no", caption: "No.", type: "code", maxLength: 20, editable: false, width: 100 },
      { name: "name", caption: "Name", type: "text", maxLength: 120, required: true, width: 240 },
      { name: "kind", caption: "Type", type: "option", options: VENDOR_KINDS, width: 110 },
      { name: "service", caption: "Service provided", type: "text", maxLength: 120, width: 200 },
      { name: "departmentCode", caption: "Department", type: "lookup", relation: { table: "departments", field: "code" }, maxLength: 20, width: 110 },
      { name: "contactName", caption: "Contact person", type: "text", maxLength: 100, width: 160 },
      { name: "phone", caption: "Phone", type: "phone", maxLength: 30, width: 140 },
      { name: "email", caption: "Email", type: "email", maxLength: 120, width: 200 },
      { name: "address", caption: "Address", type: "text", maxLength: 200 },
      { name: "tin", caption: "TIN", type: "code", maxLength: 20, sensitivity: "restricted" },
      { name: "registrationNo", caption: "Registration / licence no.", type: "code", maxLength: 40 },
      { name: "bankName", caption: "Bank", type: "text", maxLength: 100, sensitivity: "restricted" },
      { name: "bankAccountNo", caption: "Bank account no.", type: "code", maxLength: 30, sensitivity: "restricted" },
      { name: "blocked", caption: "Blocked", type: "boolean", width: 90 },
      ...systemFields,
    ],
  },
  contracts: {
    id: "contracts",
    caption: "Contract",
    keyField: "no",
    descriptionField: "partyName",
    noSeries: "CTR",
    attachments: true,
    scope: { employee: "partyNo", employeeWhen: { partyType: "employee" }, department: "departmentCode" },
    lock: { field: "status", editableIn: ["draft"] },
    fields: [
      { name: "no", caption: "No.", type: "code", maxLength: 20, editable: false, width: 120 },
      { name: "partyType", caption: "Contract with", type: "option", options: PARTY_TYPES, required: true, width: 120 },
      {
        name: "partyNo",
        caption: "Party no.",
        type: "lookup",
        maxLength: 20,
        width: 110,
        relationSwitch: {
          field: "partyType",
          cases: { employee: { table: "employees", field: "no" }, vendor: { table: "vendors", field: "no" } },
        },
      },
      { name: "partyName", caption: "Name", type: "text", editable: false, width: 200 },
      { name: "contractType", caption: "Contract type", type: "option", options: CONTRACT_TYPES, width: 150 },
      { name: "title", caption: "Position / service", type: "text", maxLength: 120, width: 200 },
      { name: "departmentCode", caption: "Department", type: "lookup", relation: { table: "departments", field: "code" }, maxLength: 20, width: 110 },
      { name: "status", caption: "Status", type: "option", options: CONTRACT_STATUS, editable: false, width: 110 },
      { name: "startDate", caption: "Start date", type: "date", width: 120 },
      { name: "endDate", caption: "End date", type: "date", width: 120 },
      { name: "noExpiry", caption: "No end date", type: "boolean", width: 100 },
      { name: "expiry", caption: "Expiry", type: "text", editable: false, computed: true, width: 160 },
      { name: "noticePeriodDays", caption: "Notice period (days)", type: "integer", min: 0, max: 365 },
      { name: "amount", caption: "Pay / fee (UGX)", type: "integer", min: 0, max: 1_000_000_000, sensitivity: "restricted" },
      { name: "payBasis", caption: "Paid", type: "option", options: PAY_BASIS, sensitivity: "restricted" },
      { name: "previousContractNo", caption: "Renews contract", type: "code", editable: false, width: 120 },
      { name: "activatedAt", caption: "Activated", type: "datetime", editable: false },
      { name: "terminationDate", caption: "Termination date", type: "date", editable: false },
      { name: "terminationReason", caption: "Termination reason", type: "text", editable: false },
      ...systemFields,
    ],
    actions: [
      {
        id: "activate",
        caption: "Activate",
        description: "The contract becomes active and can no longer be edited. If it renews an earlier contract, that one is marked Renewed.",
        when: { status: ["draft"] },
        needs: "modify",
      },
      {
        id: "renew",
        caption: "Renew",
        description: "A new draft contract is created for the same party, starting the day after this one ends. This contract stays active until the new one is activated.",
        when: { status: ["active"] },
        needs: "insert",
      },
      {
        id: "terminate",
        caption: "Terminate",
        description: "The contract ends early. Record the last day and the reason.",
        when: { status: ["active"] },
        needs: "modify",
        params: [
          { name: "terminationDate", caption: "Last day", type: "date", required: true },
          { name: "terminationReason", caption: "Reason", type: "text", maxLength: 200, required: true },
        ],
      },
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
      { name: "numbering", caption: "Numbering", type: "option", options: NUMBERING, width: 120 },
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
    factboxes: ["partyContracts", "employmentHistory", "attachments", "recordDetails", "changeLog"],
  },
  contracts: {
    kind: "list",
    id: "contracts",
    caption: "Contracts",
    table: "contracts",
    columns: ["no", "partyType", "partyNo", "partyName", "contractType", "title", "status", "startDate", "endDate", "expiry"],
    cardPage: "contract",
    factboxes: ["attachments", "recordDetails"],
    defaultSort: { field: "no", dir: "desc" },
  },
  "employee-contracts": {
    kind: "list",
    id: "employee-contracts",
    caption: "Employee Contracts",
    table: "contracts",
    filter: { partyType: "employee" },
    newCaption: "New employee contract",
    columns: ["no", "partyNo", "partyName", "contractType", "title", "status", "startDate", "endDate", "expiry"],
    cardPage: "contract",
    factboxes: ["attachments", "recordDetails"],
    defaultSort: { field: "no", dir: "desc" },
  },
  "vendor-contracts": {
    kind: "list",
    id: "vendor-contracts",
    caption: "Vendor Contracts",
    table: "contracts",
    filter: { partyType: "vendor" },
    newCaption: "New vendor contract",
    columns: ["no", "partyNo", "partyName", "contractType", "title", "status", "startDate", "endDate", "expiry"],
    cardPage: "contract",
    factboxes: ["attachments", "recordDetails"],
    defaultSort: { field: "no", dir: "desc" },
  },
  contract: {
    kind: "card",
    id: "contract",
    caption: "Contract",
    table: "contracts",
    listPage: "contracts",
    groups: [
      { caption: "General", fields: ["no", "partyType", "partyNo", "partyName", "contractType", "title", "departmentCode", "status"] },
      { caption: "Period", fields: ["startDate", "endDate", "noExpiry", "expiry", "noticePeriodDays"] },
      { caption: "Pay", fields: ["amount", "payBasis"] },
      { caption: "History", fields: ["previousContractNo", "activatedAt", "terminationDate", "terminationReason"] },
    ],
    factboxes: ["attachments", "partyContracts", "recordDetails", "changeLog"],
  },
  vendors: {
    kind: "list",
    id: "vendors",
    caption: "Vendors",
    table: "vendors",
    columns: ["no", "name", "kind", "service", "departmentCode", "contactName", "phone", "blocked"],
    cardPage: "vendor",
    factboxes: ["partyContracts", "recordDetails"],
    defaultSort: { field: "no", dir: "asc" },
  },
  vendor: {
    kind: "card",
    id: "vendor",
    caption: "Vendor Card",
    table: "vendors",
    listPage: "vendors",
    groups: [
      { caption: "General", fields: ["no", "name", "kind", "service", "departmentCode", "blocked"] },
      { caption: "Contact", fields: ["contactName", "phone", "email", "address"] },
      { caption: "Registration and payment", fields: ["registrationNo", "tin", "bankName", "bankAccountNo"] },
    ],
    factboxes: ["partyContracts", "attachments", "recordDetails", "changeLog"],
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
    columns: ["email", "fullName", "role", "inventoryRole", "financeRole", "payrollRole", "employeeNo", "blocked", "hasPassword", "lastSignInAt"],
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
      { caption: "General", fields: ["email", "fullName", "role", "inventoryRole", "financeRole", "payrollRole", "employeeNo", "blocked"] },
      { caption: "Sign-in", fields: ["hasPassword", "lastSignInAt", "lockedUntil"] },
    ],
    factboxes: ["recordDetails", "changeLog"],
  },
  "no-series": {
    kind: "list",
    id: "no-series",
    caption: "No. Series",
    table: "noSeries",
    columns: ["code", "description", "prefix", "digits", "yearly", "numbering", "lastNoUsed", "lastYear"],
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
      { caption: "Numbering", fields: ["prefix", "digits", "yearly", "numbering", "lastNoUsed", "lastYear"] },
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
  modules: string[];
  moduleRevision: number;
  restrictedModules?: string[];
  id: string;
  /** The organisation the user belongs to; every request runs inside it. */
  tenantId: string;
  tenantName: string;
  email: string;
  fullName: string;
  role: RoleId;
  payrollRole?: string;
  financeRole?: string;
  inventoryRole?: string;
  /** Has been given at least one linked organisation. */
  enterprise?: boolean;
  employeeNo: string | null;
  departmentCode: string | null;
}

export interface CueDef {
  caption: string;
  page: string;
  filters?: Record<string, string>;
}

export interface NavItem {
  caption: string;
  page: string;
  /** Extra address parameters, e.g. list filters. */
  query?: Record<string, string>;
}

/**
 * A work area groups daily pages and related actions. Shared Setup and Reports
 * destinations also appear in the role's menu explorer.
 */
export interface AreaDef {
  caption: string;
  items: NavItem[];
  setup?: NavItem[];
  reports?: NavItem[];
}

export function navHref(i: NavItem) {
  const q = i.query ? `?${new URLSearchParams(i.query)}` : "";
  return `/p/${i.page}${q}`;
}

export interface RoleDef {
  id: RoleId;
  caption: string;
  /** Navigation areas, like the menus at the top of a Business Central Role Center. */
  areas: AreaDef[];
  cues: { group: string; items: CueDef[] }[];
  actions: { caption: string; page: string; newRecord?: boolean }[];
}

export const roles: Record<RoleId, RoleDef> = {
  admin: {
    id: "admin",
    caption: "Administrator",
    areas: [
      {
        caption: "People",
        items: [
          { caption: "Employees", page: "employees" },
          { caption: "Employment History", page: "employment-history" },
        ],
        setup: [
          { caption: "Departments", page: "departments" },
          { caption: "No. Series", page: "no-series" },
        ],
        reports: [{ caption: "All changes", page: "change-log" }],
      },
      {
        caption: "Contracts",
        items: [
          { caption: "Employee Contracts", page: "employee-contracts" },
          { caption: "Vendor Contracts", page: "vendor-contracts" },
          { caption: "Vendors", page: "vendors" },
        ],
        reports: [
          { caption: "Expiring in 30 days", page: "contracts", query: { "f.status": "active", "f.endDate": "next30" } },
          { caption: "Expired, not renewed", page: "contracts", query: { "f.status": "active", "f.endDate": "past" } },
          { caption: "Contract changes", page: "change-log", query: { "f.tableId": "contracts" } },
        ],
      },
      {
        caption: "Administration",
        items: [{ caption: "Users", page: "users" }],
        setup: [{ caption: "No. Series", page: "no-series" }],
        reports: [{ caption: "All changes", page: "change-log" }],
      },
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
        group: "Contracts",
        items: [
          { caption: "Expiring in 30 days", page: "contracts", filters: { status: "active", endDate: "next30" } },
          { caption: "Expired, not renewed", page: "contracts", filters: { status: "active", endDate: "past" } },
          { caption: "Drafts", page: "contracts", filters: { status: "draft" } },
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
      { caption: "New contract", page: "contract", newRecord: true },
      { caption: "New user", page: "user", newRecord: true },
      { caption: "Departments", page: "departments" },
    ],
  },
  hr: {
    id: "hr",
    caption: "HR Officer",
    areas: [
      {
        caption: "People",
        items: [
          { caption: "Employees", page: "employees" },
          { caption: "Employment History", page: "employment-history" },
        ],
        setup: [
          { caption: "Departments", page: "departments" },
          { caption: "No. Series", page: "no-series" },
        ],
        reports: [{ caption: "All changes", page: "change-log" }],
      },
      {
        caption: "Contracts",
        items: [
          { caption: "Employee Contracts", page: "employee-contracts" },
          { caption: "Vendor Contracts", page: "vendor-contracts" },
          { caption: "Vendors", page: "vendors" },
        ],
        reports: [
          { caption: "Expiring in 30 days", page: "contracts", query: { "f.status": "active", "f.endDate": "next30" } },
          { caption: "Expired, not renewed", page: "contracts", query: { "f.status": "active", "f.endDate": "past" } },
          { caption: "Contract changes", page: "change-log", query: { "f.tableId": "contracts" } },
        ],
      },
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
        group: "Contracts",
        items: [
          { caption: "Expiring in 30 days", page: "contracts", filters: { status: "active", endDate: "next30" } },
          { caption: "Expired, not renewed", page: "contracts", filters: { status: "active", endDate: "past" } },
          { caption: "Drafts", page: "contracts", filters: { status: "draft" } },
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
      { caption: "New contract", page: "contract", newRecord: true },
      { caption: "New vendor", page: "vendor", newRecord: true },
    ],
  },
  head: {
    id: "head",
    caption: "Department Head",
    areas: [
      { caption: "My team", items: [{ caption: "My team", page: "employees" }] },
      { caption: "Team contracts", items: [{ caption: "Team contracts", page: "contracts" }] },
      { caption: "Vendors", items: [{ caption: "Vendors", page: "vendors" }] },
      { caption: "Departments", items: [{ caption: "Departments", page: "departments" }] },
    ],
    cues: [
      {
        group: "My team",
        items: [
          { caption: "Active staff", page: "employees", filters: { status: "active" } },
          { caption: "Contracts expiring in 30 days", page: "contracts", filters: { status: "active", endDate: "next30" } },
          { caption: "Expired, not renewed", page: "contracts", filters: { status: "active", endDate: "past" } },
        ],
      },
    ],
    actions: [{ caption: "My team", page: "employees" }],
  },
  staff: {
    id: "staff",
    caption: "Staff",
    areas: [
      { caption: "My record", items: [{ caption: "My record", page: "employees" }] },
      { caption: "My contracts", items: [{ caption: "My contracts", page: "contracts" }] },
      { caption: "My history", items: [{ caption: "My history", page: "employment-history" }] },
    ],
    cues: [],
    actions: [
      { caption: "My record", page: "employees" },
      { caption: "My contracts", page: "contracts" },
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
    contracts: { access: "RIMD" },
    vendors: { access: "RIMD" },
    departments: { access: "RIMD" },
    users: { access: "RIMD" },
    noSeries: { access: "RIMD" },
    changeLog: { access: "R" },
  },
  hr: {
    employees: { access: "RIM" },
    employmentHistory: { access: "R" },
    contracts: { access: "RIMD" }, // only drafts can be deleted (see hooks)
    vendors: { access: "RIM" },
    departments: { access: "RIMD" },
    noSeries: { access: "R" },
    changeLog: { access: "R" },
  },
  head: {
    employees: { access: "R", scope: "department", hide: ["personal", "restricted"], selfEdit: ["personal"] },
    contracts: { access: "R", scope: "department", hide: ["restricted"] },
    vendors: { access: "R", scope: "department", hide: ["restricted"] },
    departments: { access: "R" },
  },
  staff: {
    employees: { access: "R", scope: "self", selfEdit: ["personal"] },
    employmentHistory: { access: "R", scope: "self" },
    contracts: { access: "R", scope: "self" },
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

/** Is the record in a state where its fields may change (e.g. a contract still in Draft)? */
export function isUnlocked(table: TableDef, row: Record<string, unknown> | undefined) {
  if (!table.lock || !row) return true;
  return table.lock.editableIn.includes(String(row[table.lock.field] ?? ""));
}

export function actionAvailable(a: ActionDef, row: Record<string, unknown> | undefined) {
  if (!row) return false;
  return Object.entries(a.when ?? {}).every(([k, vals]) => vals.includes(String(row[k] ?? "")));
}

export function canRunAction(role: RoleId, table: TableDef, a: ActionDef) {
  return a.needs === "insert" ? canInsert(role, table) : canWrite(role, table);
}

/** The table and key a lookup points at for this record. */
export function relationFor(f: FieldDef, row: Record<string, unknown> | undefined) {
  if (f.relation) return f.relation;
  if (f.relationSwitch) return f.relationSwitch.cases[String(row?.[f.relationSwitch.field] ?? "")];
  return undefined;
}

/** Attachments of this table are visible to this user on this record. Hidden when the role may not see restricted fields. */
export function attachmentsVisible(role: RoleId, table: TableDef, ownRecord: boolean) {
  const p = permissionFor(role, table.id);
  if (!p || !table.attachments) return false;
  return ownRecord || !p.hide?.includes("restricted");
}

/** May this user change this field on this record? */
export function fieldWritable(role: RoleId, table: TableDef, f: FieldDef, ownRecord: boolean, row?: Record<string, unknown>) {
  if (!isEditable(table, f)) return false;
  if (row && !isUnlocked(table, row)) return false;
  if (canWrite(role, table)) return true;
  const p = permissionFor(role, table.id);
  return ownRecord && !!f.sensitivity && !!p?.selfEdit?.includes(f.sensitivity);
}

export function isOwnRecord(user: Pick<SessionUser, "employeeNo">, table: TableDef, row: Record<string, unknown> | undefined) {
  const field = table.scope?.employee;
  if (!field || !row || !user.employeeNo || row[field] !== user.employeeNo) return false;
  return Object.entries(table.scope?.employeeWhen ?? {}).every(([k, v]) => row[k] === v);
}

export function fieldOf(table: TableDef, name: string): FieldDef {
  const f = table.fields.find((x) => x.name === name);
  if (!f) throw new Error(`Field ${name} not found in ${table.id}`);
  return f;
}

export function isEditable(table: TableDef, f: FieldDef) {
  return !table.readOnly && f.editable !== false;
}

/** The No. of a numbered record is typed on a new record when its series is numbered manually. */
export function isManualKey(table: TableDef, f: FieldDef) {
  return !table.readOnly && !!table.noSeries && f.name === table.keyField;
}
