import type {deposits} from "../db/schema.ts";

export interface Application {documentId:string;no:string;amount:number;day:string;by:string}
export interface Refund {amount:number;method:string;reference:string;requester:string;requestedBy:string;
  status:"Requested"|"Paid"|"Rejected";approvedBy:string;day:string;note:string}
export type Deposit=typeof deposits.$inferSelect;
export const sides=["Customer","Supplier"] as const;

// What can still be applied or refunded. Applications to documents later credited or reversed come back.
export function available(d:Deposit,voided:(documentId:string)=>boolean=()=>false){
  if(d.reversed) return 0;
  const applied=d.applications.filter(a=>!voided(a.documentId)).reduce((n,a)=>n+a.amount,0);
  const refunded=d.refunds.filter(r=>r.status!=="Rejected").reduce((n,r)=>n+r.amount,0);
  return d.amount-applied-refunded;
}
