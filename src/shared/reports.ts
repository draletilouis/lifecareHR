import type { SessionUser } from "./meta.ts";
import { canDeals, canFinance, canSeeStock, canSell, stockAccess } from "./modules.ts";

export type Cell = string | number;
/** Money cells are whole UGX or up to three decimals, already divided from thousandths. */
export interface ReportTable { title: string; period: string; head: string[]; rows: Cell[][]; total?: Cell[] }
export interface ReportDef { id: string; name: string; description: string; sources: string[]; dated: boolean; access: (u: SessionUser) => boolean }

const hr = (u: SessionUser) => u.role === "admin" || u.role === "hr";
// Each report belongs to its source modules. Without them, or without access to them, it cannot be opened, exported or scheduled.
export const reportCatalogue: ReportDef[] = [
  { id: "profit-item", name: "Profit by item", description: "Net sales, cost and margin per item and service.", sources: ["sales"], dated: true, access: u => canSell(u) && stockAccess(u) === "manager" },
  { id: "profit-customer", name: "Profit by customer", description: "Net sales, cost and margin per customer.", sources: ["sales"], dated: true, access: u => canSell(u) && stockAccess(u) === "manager" },
  { id: "profit-loss", name: "Profit & loss", description: "Income and expenses by account.", sources: ["finance"], dated: true, access: u => canFinance(u) },
  { id: "ageing", name: "Receivables & payables ageing", description: "Open invoices by how late they are.", sources: ["finance"], dated: false, access: u => canFinance(u) },
  { id: "stock", name: "Stock value & reorder", description: "What is in store, its value and what to reorder.", sources: ["inventory"], dated: false, access: u => canSeeStock(u) },
  { id: "pipeline", name: "Deals pipeline", description: "Open deals by stage with expected value.", sources: ["deals"], dated: false, access: u => canDeals(u) && stockAccess(u) === "manager" },
  { id: "contracts", name: "Contracts ending", description: "Active contracts expired or ending within 90 days.", sources: ["contracts"], dated: false, access: hr },
  { id: "leave-balances", name: "Leave balances", description: "Days allocated, taken, requested and left this year.", sources: ["people", "leave"], dated: false, access: hr },
  { id: "pending-approvals", name: "Pending approvals", description: "Every request, claim and review waiting on someone, oldest first.", sources: ["people"], dated: false, access: hr },
  { id: "headcount", name: "Headcount by department", description: "Employees by department and status.", sources: ["people"], dated: false, access: hr },
];
export const reportOf = (id: unknown) => reportCatalogue.find(r => r.id === id);
export function mayRead(u: SessionUser, id: unknown) {
  const r = reportOf(id);
  return !!r && u.modules.includes("reports") && r.sources.every(m => u.modules.includes(m)) && r.access(u);
}
export const canReports = (u: SessionUser) => reportCatalogue.some(r => mayRead(u, r.id));

export const frequencies = ["Daily", "Weekly", "Monthly"] as const;
const shift = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
/** The completed period a scheduled run covers: yesterday, the last seven days, or last month. */
export function reportPeriod(frequency: string, day: string) {
  const to = shift(day, -1);
  if (frequency === "Daily") return { from: to, to };
  if (frequency === "Weekly") return { from: shift(day, -7), to };
  const end = shift(day.slice(0, 7) + "-01", -1);
  return { from: end.slice(0, 7) + "-01", to: end };
}
/** The next date after today, keeping the first date's day of the month (or the month's last day). Missed dates are not repeated. */
export function nextRun(frequency: string, start: string, today: string) {
  if (frequency !== "Monthly") {
    const step = frequency === "Weekly" ? 7 : 1;
    const gap = (Date.parse(today) - Date.parse(start)) / 86400000;
    return gap < 0 ? start : shift(start, (Math.floor(gap / step) + 1) * step);
  }
  if (start > today) return start;
  const [y, m] = today.split("-").map(Number), day = Number(start.slice(8));
  for (let i = 0; ; i++) {
    const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate();
    const d = new Date(Date.UTC(y, m - 1 + i, Math.min(day, last))).toISOString().slice(0, 10);
    if (d > today) return d;
  }
}
