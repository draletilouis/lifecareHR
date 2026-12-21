"use client";
import type { readPurchases } from "@/server/purchases";
import type { Invoice } from "@/shared/purchases";
import { outstanding } from "@/shared/purchases";
import { kampalaToday } from "@/shared/validate";
import { num,type Save } from "../inventory/common";

export type Data=Awaited<ReturnType<typeof readPurchases>>;
export type View="orders"|"vendors"|"invoices";
export type Open=(view:View,id?:string,extra?:Record<string,string>)=>void;
export interface Props {discard:()=>boolean;data:Data;manager:boolean;write:boolean;open:Open;save:Save}
export const amount=(n:number)=>num(n/1000);
export function billing(data:Data,i:Invoice){
  const journal=data.journals.find(j=>j.id===i.journalId)!;
  const reversed=journal.status==="Reversed";
  const balance=reversed?0:outstanding(i);
  const state=reversed?"Reversed":!balance?"Paid":i.due<kampalaToday()?"Overdue":i.payments.length?"Part paid":"Open";
  return {journal,reversed,balance,state};
}
export function Totals({gross,vat,credit,withheld,payable,taxed}:{gross:number;vat:number;credit:number;withheld:number;payable:number;taxed:boolean}){
  return <dl className="iv-totals">
    {taxed && <><div><dt>Net</dt><dd>{amount(gross-vat)}</dd></div>
      <div><dt>VAT</dt><dd>{amount(vat)}</dd></div>
      {credit>0 && <div><dt>Recoverable</dt><dd>{amount(credit)}</dd></div>}</>}
    <div><dt>Total (UGX)</dt><dd>{amount(gross)}</dd></div>
    {withheld>0 && <><div><dt>Withholding</dt><dd>{amount(withheld)}</dd></div>
      <div><dt>Due to vendor</dt><dd>{amount(payable)}</dd></div></>}
  </dl>;
}
