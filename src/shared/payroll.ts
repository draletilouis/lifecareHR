import type {payProfiles,payRuns} from "../db/schema.ts";
import {cycles,type Cycle} from "./uganda.ts";
import {monthEnd} from "./operations.ts";
export type Run=Omit<typeof payRuns.$inferSelect,"bank">;
export type Profile=typeof payProfiles.$inferSelect;
type Timing=Pick<Run,"month"|"day"|"cycle"|"start">;
export const cycleOf=(p?:Pick<Profile,"policy">):Cycle=>p?.policy?.cycle??"Monthly";
export const unit={Monthly:"month",Twice:"half month",Weekly:"week"} as const;
export function addDays(day:string,n:number){
  return new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
}
/** The days a run pays for. */
export function span(r:Timing){
  if(r.cycle==="Weekly")return {from:r.start,to:addDays(r.start,6)};
  if(r.cycle==="Twice"&&r.start.endsWith("-01"))return {from:r.start,to:r.month+"-15"};
  return {from:r.cycle==="Twice"?r.start:r.month+"-01",to:monthEnd(r.month)};
}
/** Runs of the same cycle still expected in the tax month after this one. Weekly runs fall in the month they are paid. */
export function runsLeft(r:Timing){
  if(r.cycle==="Twice")return r.start.endsWith("-01")?1:0;
  let n=0;
  if(r.cycle==="Weekly")while(addDays(r.day,7*(n+1))<=monthEnd(r.month))n++;
  return n;
}
export function periodName(r:Timing){
  if(r.cycle==="Monthly")return r.month;
  const {from,to}=span(r);
  return from+" to "+to;
}
export const cycleName=(r:{cycle:Cycle})=>cycles[r.cycle];
export type Event={action:string;actor:string;name:string;at:string;note:string};
export const components={extra:"Additional earnings",overtime:"Overtime",paye:"PAYE",social:"Employee NSSF",local:"Local service tax",other:"Other deductions",employer:"Employer NSSF"};
export type Inputs=Record<keyof typeof components,number>;
export const zero:Inputs={extra:0,overtime:0,paye:0,social:0,local:0,other:0,employer:0};
export type PayLine=Inputs&{
  calc?:import("./uganda.ts").Calculation;
  employee:string;no:string;name:string;department:string;profile:string;revision:number;
  base:number;allowance:number;deduction:number;days:number;monthDays:number;note:string;verified:boolean;
};
export function amounts(l:PayLine){
  const gross=l.base+l.allowance+l.extra+l.overtime+(l.calc?.timePay??0)-(l.calc?.unpaid??0);
  const deductions=l.deduction+l.other+l.paye+l.social+l.local+(l.calc?.loan??0);
  return {gross,deductions,net:gross-deductions,cost:gross+l.employer};
}
export function totals(lines:PayLine[]){
  return lines.reduce((s,l)=>{
    const a=amounts(l);
    return {gross:s.gross+a.gross,deductions:s.deductions+a.deductions,net:s.net+a.net,cost:s.cost+a.cost,
      paye:s.paye+l.paye,social:s.social+l.social+l.employer,employer:s.employer+l.employer,local:s.local+l.local,other:s.other+l.other+l.deduction};
  },{gross:0,deductions:0,net:0,cost:0,paye:0,social:0,employer:0,local:0,other:0});
}
export const issue=(l:PayLine)=>!l.profile?"Missing pay profile":amounts(l).net<0?"Negative net pay":!l.verified?"Review inputs":"";
export function journal(lines:PayLine[]){
  const t=totals(lines);
  const values:Record<string,number>={"5500":t.gross,"5510":t.employer,"2400":-t.net,"2410":-t.paye,
    "1450":-lines.reduce((n,l)=>n+(l.calc?.loan??0),0),"2420":-t.social,"2430":-t.other,"2440":-t.local};
  return Object.entries(values).filter(([,n])=>n).map(([code,n])=>({code,amount:n*1000}));
}
