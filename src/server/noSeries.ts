import { sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";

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
