import { sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { UserError } from "./errors.ts";

export function kampalaYear(date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en", { timeZone: "Africa/Kampala", year: "numeric" }).format(date));
}

export function formatNo(s: { prefix: string; digits: number; yearly: boolean }, year: number, n: number) {
  const num = String(n).padStart(s.digits, "0");
  return s.yearly ? `${s.prefix}${year}-${num}` : `${s.prefix}${num}`;
}

/**
 * Takes the next number from a series in one atomic UPDATE, so two users can never receive the same number.
 * Yearly series restart at 1 in a new (Kampala) year.
 */
export async function getNextNo(db: Db, code: string, date = new Date()): Promise<string> {
  const year = kampalaYear(date);
  const res = await db.execute<{ prefix: string; digits: number; yearly: boolean; last_no_used: number }>(sql`
    update no_series
       set last_no_used = case when yearly and last_year is distinct from ${year} then 1 else last_no_used + 1 end,
           last_year = ${year},
           updated_at = now()
     where code = ${code}
     returning prefix, digits, yearly, last_no_used`);
  const rows = (res as unknown as { rows: Array<{ prefix: string; digits: number; yearly: boolean; last_no_used: number }> }).rows;
  const row = rows[0];
  if (!row) throw new Error(`No. Series ${code} does not exist.`);
  return formatNo({ prefix: row.prefix, digits: row.digits, yearly: row.yearly }, year, row.last_no_used);
}

/**
 * The No. of a new record numbered by a series. A series is either automatic (the next free number is assigned,
 * skipping numbers already in use) or manual (the user must type the number; the caller checks it is free).
 */
export async function assignNo(
  db: Db,
  code: string,
  typed: string,
  taken: (no: string) => Promise<boolean>,
  field: { name: string; caption: string } = { name: "no", caption: "No." },
): Promise<string> {
  const res = await db.execute<{ numbering: string }>(sql`select numbering from no_series where code = ${code}`);
  const series = (res as unknown as { rows: Array<{ numbering: string }> }).rows[0];
  if (!series) throw new UserError(`No. Series ${code} does not exist.`, 400, field.name);
  if (series.numbering === "manual") {
    if (!typed) throw new UserError(`${field.caption} must have a value. No. Series ${code} is numbered manually.`, 400, field.name);
    return typed;
  }
  if (typed) {
    throw new UserError(`No. Series ${code} is numbered automatically, so ${field.caption} cannot be typed.`, 400, field.name);
  }
  for (let i = 0; i < 1000; i++) {
    const no = await getNextNo(db, code);
    if (!(await taken(no))) return no;
  }
  throw new UserError(`No. Series ${code} could not find a free number. Raise its last no. used.`, 409, field.name);
}