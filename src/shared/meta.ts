// Metadata that drives every screen, like Business Central's table and page objects.
// Safe to import from both client and server.

export type FieldType = "code" | "text" | "integer" | "boolean" | "datetime" | "guid";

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
}

export type FactBoxKind = "recordDetails" | "changeLog";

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

export const tables: Record<string, TableDef> = {
  departments: {
    id: "departments",
    caption: "Department",
    keyField: "code",
    descriptionField: "name",
    fields: [
      { name: "code", caption: "Code", type: "code", maxLength: 20, required: true, width: 120 },
      { name: "name", caption: "Name", type: "text", maxLength: 100, required: true, width: 240 },
      { name: "costCenter", caption: "Cost centre", type: "code", maxLength: 20, width: 120 },
      { name: "blocked", caption: "Blocked", type: "boolean", width: 90 },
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

// ---- Roles and Role Centers ----

export type RoleId = "admin" | "hr" | "head" | "staff";

export interface CueDef {
  caption: string;
  page: string;
  filters?: Record<string, string>;
}

export interface RoleDef {
  id: RoleId;
  caption: string;
  userName: string;
  nav: { caption: string; page: string }[];
  cues: { group: string; items: CueDef[] }[];
  actions: { caption: string; page: string; newRecord?: boolean }[];
}

const setupNav = [
  { caption: "Departments", page: "departments" },
  { caption: "No. Series", page: "no-series" },
  { caption: "Change Log", page: "change-log" },
];

export const roles: Record<RoleId, RoleDef> = {
  admin: {
    id: "admin",
    caption: "Administrator",
    userName: "Daniel Okumu",
    nav: setupNav,
    cues: [
      {
        group: "Organisation",
        items: [
          { caption: "Departments", page: "departments" },
          { caption: "Blocked departments", page: "departments", filters: { blocked: "true" } },
        ],
      },
      {
        group: "System",
        items: [
          { caption: "No. series", page: "no-series" },
          { caption: "Changes today", page: "change-log", filters: { createdAt: "today" } },
        ],
      },
    ],
    actions: [
      { caption: "New department", page: "department", newRecord: true },
      { caption: "No. series", page: "no-series" },
    ],
  },
  hr: {
    id: "hr",
    caption: "HR Officer",
    userName: "Grace Atim",
    nav: setupNav,
    cues: [
      {
        group: "Organisation",
        items: [
          { caption: "Departments", page: "departments" },
          { caption: "Blocked departments", page: "departments", filters: { blocked: "true" } },
        ],
      },
      { group: "Activity", items: [{ caption: "Changes today", page: "change-log", filters: { createdAt: "today" } }] },
    ],
    actions: [{ caption: "New department", page: "department", newRecord: true }],
  },
  head: {
    id: "head",
    caption: "Department Head",
    userName: "Ruth Ayikoru",
    nav: [{ caption: "Departments", page: "departments" }],
    cues: [{ group: "Organisation", items: [{ caption: "Departments", page: "departments", filters: { blocked: "false" } }] }],
    actions: [],
  },
  staff: {
    id: "staff",
    caption: "Staff",
    userName: "Joel Okello",
    nav: [{ caption: "Departments", page: "departments" }],
    cues: [{ group: "Organisation", items: [{ caption: "Departments", page: "departments", filters: { blocked: "false" } }] }],
    actions: [],
  },
};

// ---- Permission sets: R = read, RIMD = read, insert, modify, delete ----

export type Access = "R" | "RIMD";

export const permissionSets: Record<RoleId, Record<string, Access>> = {
  admin: { departments: "RIMD", noSeries: "RIMD", changeLog: "R" },
  hr: { departments: "RIMD", noSeries: "R", changeLog: "R" },
  head: { departments: "R" },
  staff: { departments: "R" },
};

export function accessTo(role: RoleId, tableId: string): Access | undefined {
  return permissionSets[role][tableId];
}

export function canWrite(role: RoleId, table: TableDef) {
  return !table.readOnly && accessTo(role, table.id) === "RIMD";
}

export function fieldOf(table: TableDef, name: string): FieldDef {
  const f = table.fields.find((x) => x.name === name);
  if (!f) throw new Error(`Field ${name} not found in ${table.id}`);
  return f;
}

export function isEditable(table: TableDef, f: FieldDef) {
  return !table.readOnly && f.editable !== false;
}
