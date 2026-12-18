import { fieldOf, tables } from "./meta.ts";
import { displayValue, kampalaToday } from "./validate.ts";

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Plain-language expiry, e.g. "Expires in 12 days" or "Expired 3 days ago". */
export function expiryText(row: Record<string, unknown>, today = kampalaToday()) {
  const status = String(row.status ?? "");
  const end = row.endDate ? String(row.endDate) : "";
  const dateF = fieldOf(tables.contracts, "endDate");
  if (status === "draft") return "Not active yet";
  if (status === "renewed") return "Renewed";
  if (status === "terminated") return `Terminated ${displayValue(dateF, row.terminationDate)}`;
  if (row.noExpiry || !end) return "No end date";
  const days = daysBetween(today, end);
  if (days < 0) return `Expired ${-days} day${days === -1 ? "" : "s"} ago`;
  if (days === 0) return "Expires today";
  if (days <= 30) return `Expires in ${days} day${days === 1 ? "" : "s"}`;
  return `Until ${displayValue(dateF, end)}`;
}
