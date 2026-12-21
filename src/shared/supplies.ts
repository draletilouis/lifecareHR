import type { Entry } from "./inventory.ts";

// Quantities on transfer and requisition lines are in the item's base unit, up to three decimals.
export interface SupplyLine { itemId: string; quantity: number; approved?: number }
// Each stock journal posted for a transfer or requisition, in order.
export type LegRole = "Dispatch" | "Receipt" | "Rejection" | "Write-off" | "Issue" | "Return";
export interface Leg { journalId: string; no: string; role: LegRole; by: string; day: string; note: string }

export const transitOf = (no: string) => "TRANSIT/" + no;
export const transferStatuses = ["Draft", "In transit", "Completed", "Cancelled"];
export const requisitionStatuses = ["Draft", "Submitted", "Approved", "Issued", "Closed", "Rejected", "Cancelled"];

type Totals = Record<LegRole, number>;
const zero = (): Totals => ({ Dispatch: 0, Receipt: 0, Rejection: 0, "Write-off": 0, Issue: 0, Return: 0 });
const key = (item: string, lot: string) => item + "\u0000" + lot;

// What each leg moved, per item and lot, read back from the stock ledger. Quantities and values are thousandths.
export function legTotals(legs: Leg[], entries: Entry[], at: (role: LegRole) => (e: Entry) => boolean) {
  const rows = new Map<string, { itemId: string; lot: string; expiry: string; quantity: Totals; value: Totals }>();
  for (const leg of legs) for (const e of entries) {
    if (e.journalId !== leg.journalId || !at(leg.role)(e)) continue;
    const k = key(e.itemId, e.lot);
    const row = rows.get(k) ?? { itemId: e.itemId, lot: e.lot, expiry: e.expiry, quantity: zero(), value: zero() };
    row.quantity[leg.role] += Math.abs(e.quantity);
    row.value[leg.role] += Math.abs(e.value);
    rows.set(k, row);
  }
  return [...rows.values()];
}

// For a transfer every leg is read at its transit location, so the four columns must close to the transit balance.
export function transferPosition(no: string, legs: Leg[], entries: Entry[]) {
  const transit = transitOf(no);
  return legTotals(legs, entries, () => e => e.location === transit).map(r => ({
    itemId: r.itemId, lot: r.lot, expiry: r.expiry,
    dispatched: r.quantity.Dispatch, received: r.quantity.Receipt, rejected: r.quantity.Rejection, writtenOff: r.quantity["Write-off"],
    inTransit: r.quantity.Dispatch - r.quantity.Receipt - r.quantity.Rejection - r.quantity["Write-off"],
    value: r.value.Dispatch - r.value.Receipt - r.value.Rejection - r.value["Write-off"],
  }));
}

// For a requisition, issues leave the store and returns come back into it.
export function requisitionPosition(location: string, legs: Leg[], entries: Entry[]) {
  return legTotals(legs, entries, () => e => e.location === location).map(r => ({
    itemId: r.itemId, lot: r.lot, expiry: r.expiry,
    issued: r.quantity.Issue, returned: r.quantity.Return,
    value: r.value.Issue - r.value.Return,
  }));
}

export function byItem<T extends { itemId: string }>(rows: T[], field: keyof T) {
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.itemId, (out.get(r.itemId) ?? 0) + (r[field] as number));
  return out;
}

export const thousandths = (quantity: number) => Math.round(quantity * 1000);
