import { boolean, index, integer, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

// Every table has a surrogate id plus a user-facing key (code / no.), like Business Central's SystemId + primary key.
const audit = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const departments = pgTable("departments", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: varchar("code", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 100 }).notNull().default(""),
  costCenter: varchar("cost_center", { length: 20 }).notNull().default(""),
  blocked: boolean("blocked").notNull().default(false),
  ...audit,
});

export const noSeries = pgTable("no_series", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: varchar("code", { length: 20 }).notNull().unique(),
  description: varchar("description", { length: 100 }).notNull().default(""),
  prefix: varchar("prefix", { length: 20 }).notNull().default(""),
  digits: integer("digits").notNull().default(4),
  yearly: boolean("yearly").notNull().default(false),
  lastNoUsed: integer("last_no_used").notNull().default(0),
  lastYear: integer("last_year"),
  ...audit,
});

export const changeLogEntries = pgTable(
  "change_log_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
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
