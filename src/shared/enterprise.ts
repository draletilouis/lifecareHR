// What a member organisation can allow a linked organisation to do. Nothing is included unless it is ticked.
export const areas = [
  { id: "stock", name: "Stock", description: "Quantities, stock value, low stock and expiring lots.", modules: ["inventory"] },
  { id: "finance", name: "Finance", description: "Statements, ledger entries, receivables and payables.", modules: ["finance"] },
  { id: "approvals", name: "Expense approvals", description: "See submitted expense claims, and approve or reject them.", modules: ["expenses"] },
  { id: "activity", name: "Activity", description: "Who changed what in the shared areas. Never staff, pay or user records.", modules: [] },
  { id: "transfers", name: "Linked transfers", description: "Send stock between the two organisations, in both directions.", modules: ["inventory", "transfers"] },
  { id: "shop", name: "Central sales", description: "Sell from this organisation's stock at its own prices, paid in full.", modules: ["inventory", "sales"] },
] as const;
export type Area = (typeof areas)[number]["id"];
export const isArea = (v: unknown): v is Area => areas.some(a => a.id === v);
export const areaName = (id: string) => areas.find(a => a.id === id)?.name ?? id;
export const levels = ["view", "operate"] as const;

/** Quantities and values are thousandths. `received` counts what the other organisation took into its own stock. */
export interface ConsignmentLine {
  itemId: string; no: string; name: string; unit: string; lot: string; expiry: string;
  quantity: number; value: number; received: number; receivedValue: number; returned: number; lost: number;
}
export interface ConsignmentEvent { at: string; action: string; by: string; organisation: string; note: string; journal: string }
export const lineOpen = (l: ConsignmentLine) => l.quantity - l.received - l.returned - l.lost;
/** Part of what is still open, giving the last unit whatever value is left so nothing is lost to rounding. */
export function openValue(l: ConsignmentLine, valueOut: number, quantity: number) {
  const open = lineOpen(l), left = l.value - valueOut;
  return quantity === open ? left : Math.round(left * quantity / open);
}

export interface OrgFigures {
  /** Thousandths of UGX. Null when the area is not shared or its module is off there. */
  stock: { value: number; low: number; expiring: number; items: { no: string; name: string; unit: string; stock: number; available: number; value: number; low: boolean }[];
    lots: { item: string; lot: string; expiry: string; quantity: number }[] } | null;
  finance: { sales: number; profit: number; funds: number; receivable: number; payable: number; overdue: number;
    accounts: { code: string; name: string; kind: string; period: number; balance: number }[];
    bills: { side: string; party: string; no: string; due: string; bucket: string; open: number }[];
    entries: { day: string; no: string; source: string; description: string; amount: number }[] } | null;
  approvals: { id: string; revision: number; no: string; claimant: string; day: string; account: string; amount: number; description: string }[] | null;
  activity: { at: string; who: string; what: string; field: string; to: string }[] | null;
}
export interface OrgColumn { id: string; name: string; own: boolean; level: string; grants: string[]; note: string; figures: OrgFigures | null }

/** Adds a figure across organisations. Organisations that do not share it are left out, not counted as zero. */
export function across(orgs: OrgColumn[], pick: (f: OrgFigures) => number | null | undefined) {
  const found = orgs.map(o => o.figures && pick(o.figures)).filter((n): n is number => typeof n === "number");
  return found.length ? found.reduce((a, b) => a + b, 0) : null;
}
/** One statement across organisations. Accounts meet by number, and 1480 cancels between linked organisations that both share Finance. */
export function consolidated(orgs: OrgColumn[], figure: "period" | "balance", kinds: string[]) {
  const sharing = orgs.filter(o => o.figures?.finance), rows = new Map<string, { code: string; name: string; kind: string; amounts: number[] }>();
  sharing.forEach((o, i) => o.figures!.finance!.accounts.filter(a => kinds.includes(a.kind) && a[figure]).forEach(a => {
    const row = rows.get(a.code + a.kind) ?? { code: a.code, name: a.name, kind: a.kind, amounts: sharing.map(() => 0) };
    row.amounts[i] = a[figure];
    rows.set(a.code + a.kind, row);
  }));
  return { orgs: sharing, rows: [...rows.values()].sort((a, b) => a.code.localeCompare(b.code)).map(r => ({ ...r, total: r.amounts.reduce((a, b) => a + b, 0) })) };
}
/** The same item number or name in several organisations is one line. */
export function sharedStock(orgs: OrgColumn[]) {
  const sharing = orgs.filter(o => o.figures?.stock), rows = new Map<string, { name: string; unit: string; quantities: (number | null)[]; value: number }>();
  sharing.forEach((o, i) => o.figures!.stock!.items.forEach(item => {
    const key = item.name.toLowerCase() + "\u0000" + item.unit.toLowerCase();
    const row = rows.get(key) ?? { name: item.name, unit: item.unit, quantities: sharing.map(() => null), value: 0 };
    row.quantities[i] = (row.quantities[i] ?? 0) + item.stock; row.value += item.value;
    rows.set(key, row);
  }));
  return { orgs: sharing, rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}
