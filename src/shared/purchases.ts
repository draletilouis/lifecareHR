import type { purchaseVendors as vendors,purchaseOrders,purchaseInvoices } from "../db/schema.ts";
import type { Journal,Item,StockLine } from "./inventory.ts";
import { splitVat,taxTotals,type TaxConfig } from "./tax.ts";

export type Vendor=typeof vendors.$inferSelect;
export type Order=typeof purchaseOrders.$inferSelect;
export type Invoice=typeof purchaseInvoices.$inferSelect;
export interface Payment {date:string;amount:number;method:string;reference:string;by:string}
export const methods=["Bank","Cash","Mobile money","Card"];
export const outstanding=(i:Invoice)=>i.payable-i.payments.reduce((s,p)=>s+p.amount,0);

export function dueDate(date:string,terms:number){
  const d=new Date(date+"T00:00:00Z");
  d.setUTCDate(d.getUTCDate()+terms);
  return d.toISOString().slice(0,10);
}

// Order lines are unique by item. Partial deliveries always use the original order unit.
export function remaining(order:Order,invoices:Invoice[],journals:Journal[]){
  const ids=new Set(invoices.filter(i=>i.orderId===order.id).map(i=>i.journalId));
  const received=new Map<string,number>();
  for(const j of journals) if(ids.has(j.id)&&j.status==="Posted"){
    for(const line of j.lines) received.set(line.itemId,(received.get(line.itemId)??0)+Math.round(line.quantity*1000));
  }
  return order.lines.map(line=>({...line,quantity:(Math.round(line.quantity*1000)-(received.get(line.itemId)??0))/1000}));
}

export function onOrder(orders:Order[],invoices:Invoice[],journals:Journal[],items:Item[]){
  const quantities=new Map<string,number>();
  const byId=new Map(items.map(i=>[i.id,i]));
  for(const order of orders){
    if(!["Released","Partial"].includes(order.status)) continue;
    for(const line of remaining(order,invoices,journals)){
      const item=byId.get(line.itemId)!;
      const base=Math.round(line.quantity*1000)*(line.unit===item.unit?1:item.factor);
      quantities.set(item.id,(quantities.get(item.id)??0)+base);
    }
  }
  return quantities;
}

export function purchaseAmounts(lines:StockLine[],items:Item[],tax:TaxConfig|null,inclusive:boolean,rate=0){
  const values=lines.map(l=>{
    const item=items.find(i=>i.id===l.itemId);
    if(!item) throw new Error("Missing item");
    const amount=Math.round(l.quantity*1000)*(l.unit===item.unit?1:item.factor)*l.cost;
    return splitVat(amount,tax?l.taxCode||item.taxCode||tax.defaultCode:"VAT-NONE",tax?.rate??0,inclusive,
      !!tax?.registered && (l.recoverable??tax.recoverable));
  });
  return {lines:values,totals:taxTotals(values,rate)};
}
