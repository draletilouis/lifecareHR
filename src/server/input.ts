import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";

// Checks for values a client sends, shared by the newer modules.
export type Input = Record<string, unknown>;
export const validId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

export function text(v: unknown, max: number, required = true) {
  const s = typeof v === "string" ? v.trim() : "";
  if ((required && !s) || s.length > max) throw new UserError("Check required fields and text lengths.");
  return s;
}
export function oneOf<T extends string>(v: unknown, options: readonly T[], message: string): T {
  if (!options.includes(v as T)) throw new UserError(message);
  return v as T;
}
/** Thousandths of UGX. */
export function money(v: unknown, zero = false) {
  if (!/^\d{1,11}(\.\d{1,3})?$/.test(String(v ?? "")) || (!zero && !Number(v))) throw new UserError("Enter a positive UGX amount with up to three decimal places.");
  return Math.round(Number(v) * 1000);
}
export function whole(v: unknown, min: number, max: number, message: string) {
  if (!/^\d{1,12}$/.test(String(v ?? "")) || Number(v) < min || Number(v) > max) throw new UserError(message);
  return Number(v);
}
export function calendarDay(v: unknown, message = "Choose a valid date.") {
  const d = text(v, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(d) || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d || d < "2000-01-01" || d > "2199-12-31")
    throw new UserError(message);
  return d;
}
export function futureDay(v: unknown, message: string) {
  const d = calendarDay(v, message);
  if (d < kampalaToday()) throw new UserError(message);
  return d;
}
export function monthText(v: unknown) {
  const m = text(v, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new UserError("Choose a month.");
  return m;
}
export function sameRevision(row: { revision: number }, input: Input) {
  if (row.revision !== input.revision) throw new UserError("This record changed. Refresh and try again.", 409);
}
