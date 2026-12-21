import type {customers,sales} from "../db/schema.ts";
import {splitVat,taxTotals,type TaxConfig} from "./tax.ts";

export interface SaleLine {
  itemId:string;no:string;name:string;unit:string;factor:number;quantity:number;
  price:number;discount:number;lot:string;taxCode?:string;gross?:number;
}
export type Customer=typeof customers.$inferSelect;
export type Sale=typeof sales.$inferSelect;
export type SaleTax=ReturnType<typeof saleAmounts> & {
  revision:number;inclusive:boolean;tin:string;customerTin:string;withholdingRate:number;certificate:string;
};
export function saleAmounts(lines:SaleLine[],tax:TaxConfig|null,inclusive:boolean,rate=0){
  const values=lines.map(l=>{
    if(l.discount<0||l.discount>l.price) throw new RangeError("Invalid discount");
    const base=Math.round(l.quantity*1000)*l.factor*(l.price-l.discount);
    return splitVat(base,tax?.registered?l.taxCode||tax.defaultCode:"VAT-NONE",tax?.rate??0,inclusive,false);
  });
  return {lines:values,totals:taxTotals(values,rate)};
}
export function balance(s:Sale){
  return s.status==="Posted"?s.payable-s.payments.reduce((n,p)=>n+p.amount,0):0;
}
export function saleStatus(s:Sale,today:string){
  if(s.status!=="Posted") return s.status;
  return !balance(s)?"Paid":s.due<today?"Overdue":s.payments.length?"Part paid":"Open";
}
