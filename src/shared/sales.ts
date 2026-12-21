import type {customers,sales,salesReturns,services} from "../db/schema.ts";
import {splitVat,taxTotals,type TaxConfig} from "./tax.ts";

export interface SaleLine {
  itemId:string;no:string;name:string;unit:string;factor:number;quantity:number;
  price:number;discount:number;lot:string;taxCode?:string;gross?:number;
  // A service line: itemId names a service, nothing moves in stock.
  service?:boolean;
}
export type Customer=typeof customers.$inferSelect;
export type Sale=typeof sales.$inferSelect;
export type Service=typeof services.$inferSelect;
export type SaleReturn=typeof salesReturns.$inferSelect;
export type SaleTax=ReturnType<typeof saleAmounts> & {
  revision:number;inclusive:boolean;tin:string;customerTin:string;withholdingRate:number;certificate:string;
};
// Quantities are in the line's own unit. restock: whether returned goods go back into stock.
export interface ReturnLine {index:number;quantity:number;restock:boolean}

// Discount limits as a percentage of the unit price. Up to the cap anyone who may sell can give it.
// Above the cap a manager must record a reason. Above the ceiling nobody can.
export interface SalesConfig {discountCap:number;overrideCap:number}
export const defaultSalesConfig:SalesConfig={discountCap:10,overrideCap:30};
export const discountPercent=(l:Pick<SaleLine,"price"|"discount">)=>l.price?l.discount*100/l.price:0;
export function discountCheck(lines:SaleLine[],config:SalesConfig){
  const worst=Math.max(0,...lines.map(discountPercent));
  return {worst,excessive:worst>config.overrideCap,needsOverride:worst>config.discountCap};
}

export function saleAmounts(lines:SaleLine[],tax:TaxConfig|null,inclusive:boolean,rate=0){
  const values=lines.map(l=>{
    if(l.discount<0||l.discount>l.price) throw new RangeError("Invalid discount");
    const base=Math.round(l.quantity*1000)*l.factor*(l.price-l.discount);
    return splitVat(base,tax?.registered?l.taxCode||tax.defaultCode:"VAT-NONE",tax?.rate??0,inclusive,false);
  });
  return {lines:values,totals:taxTotals(values,rate)};
}
// What the customer still owes: the invoice, less payments and returns credited, plus refunds paid back.
export function balance(s:Sale){
  return s.status==="Posted"?s.payable-s.payments.reduce((n,p)=>n+p.amount,0)-s.returned+s.refunded:0;
}
export function saleStatus(s:Sale,today:string){
  if(s.status!=="Posted") return s.status;
  return !balance(s)?"Paid":s.due<today?"Overdue":s.payments.length?"Part paid":"Open";
}

// Quantities already returned or awaiting approval, per sale line.
export function returnedQuantities(returns:SaleReturn[]){
  const out=new Map<number,number>();
  for(const r of returns) if(r.status==="Requested"||r.status==="Posted")
    for(const l of r.lines) out.set(l.index,(out.get(l.index)??0)+Math.round(l.quantity*1000));
  return out;
}

// The credit for returned quantities: each line's share of its own gross and VAT, so returning everything credits exactly the invoice.
export function returnCredit(sale:Sale,lines:ReturnLine[],previous:SaleReturn[]){
  const amounts=sale.tax?.lines??saleAmounts(sale.lines,null,true).lines;
  const before=returnedQuantities(previous.filter(r=>r.status==="Posted"));
  let credit=0,vat=0;
  for(const l of lines){
    const sold=Math.round(sale.lines[l.index].quantity*1000),done=before.get(l.index)??0,now=Math.round(l.quantity*1000);
    const share=(total:number)=>{
      // Cumulative rounding: the last unit returned carries any remainder.
      const after=Math.round(total*(done+now)/sold),prior=Math.round(total*done/sold);
      return after-prior;
    };
    credit+=share(amounts[l.index].gross);
    vat+=share(amounts[l.index].vat);
  }
  return {credit,vat};
}
