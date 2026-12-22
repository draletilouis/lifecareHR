import type { stockItems, stockEntries, stockJournals } from "../db/schema.ts";

export const kinds = ["Opening","Receipt","Issue","Transfer","Count","Positive adjustment","Negative adjustment","Disposal","Return"];
export const inbound = (kind:string) => ["Opening","Receipt","Positive adjustment","Return","Linked receipt"].includes(kind);
export const autoLot = (kind:string) => ["Issue","Transfer"].includes(kind);
export const views = {
  items:"Items", journals:"Item journals", lots:"Availability & lots",
  ledger:"Item ledger", reports:"Replenishment", tax:"Taxes", setup:"Setup",
};
export interface StockLine {
  itemId:string;
  quantity:number;
  unit:string;
  lot:string;
  expiry:string;
  cost:number;
  expected?:number;
  taxCode?:string;
  recoverable?:boolean;
  // An exact value in thousandths of a shilling, for stock coming back at the cost it left with.
  value?:number;
}
export type Item = typeof stockItems.$inferSelect;
export type Entry = typeof stockEntries.$inferSelect;
export type Journal = typeof stockJournals.$inferSelect;
export type Balance = Pick<Entry,"itemId"|"location"|"lot"|"expiry"|"balance"|"valueAfter"|"entryNo">;
export const keyOf = (item:string,location:string,lot:string) => JSON.stringify([item,location,lot]);

// The last entry in each location and lot carries its exact remaining quantity and value.
export function balances(entries: Entry[]) {
  const latest = new Map<string,Balance>();
  for (const e of entries) {
    const key = keyOf(e.itemId,e.location,e.lot);
    if ((latest.get(key)?.entryNo ?? 0) < e.entryNo) latest.set(key,e);
  }
  return [...latest.values()];
}
export const expired = (expiry:string, today:string) => !!expiry && expiry < today;
export const nearExpiry = (expiry:string,today:string,days=30) => !!expiry && !expired(expiry,today) &&
  Date.parse(expiry)-Date.parse(today) <= days * 86400000;
export function summarise(items: Item[], lots: Balance[], today:string) {
  const totals = new Map<string,{stock:number; available:number; value:number}>();
  for (const lot of lots) {
    const row = totals.get(lot.itemId) ?? {stock:0,available:0,value:0};
    row.stock += lot.balance;
    // Stock in transit belongs to the item but cannot be used until it is received.
    if (!expired(lot.expiry,today) && !lot.location.startsWith("TRANSIT/")) row.available += lot.balance;
    row.value += lot.valueAfter;
    totals.set(lot.itemId,row);
  }
  return items.map(item => {
    const {stock, available,value} = totals.get(item.id) ?? {stock:0,available:0,value:0};
    return {...item, stock:stock/1000, available:available/1000, value:value/1000,
      low:!item.blocked && available <= item.reorder,
      suggested:available <= item.reorder ? Math.max(0,item.target-available)/1000 : 0};
  });
}
