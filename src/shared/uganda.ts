import type {PayLine} from "./payroll.ts";

export const cycles={Monthly:"Monthly",Twice:"Twice a month",Weekly:"Weekly"} as const;
export type Cycle=keyof typeof cycles;
export type Policy={tax:"Resident"|"Nonresident"|"Secondary";nssf:boolean;lst:"Net"|"Gross"|"Exempt";assessment?:number;cycle?:Cycle};
export const defaults:Policy={tax:"Resident",nssf:true,lst:"Net"};
export type Source={hours:number;rate:number;unpaidDays:number}|{principal:number;months:number};
export type Settlement={day:string;ref:string;journal:string;allocations:{no:string;amount:number}[]};
export type Calculation={policy:Policy;rules:string;taxable:number;wages:number;assessment:number;loan:number;
  instalments:{id:string;amount:number}[];timePay:number;unpaid:number;attendance:string;hours:number;unpaidDays:number};
export const inputKeys=["extra","overtime","other"] as const;
export function addMonths(month:string,n:number){
  const [y,m]=month.split("-").map(Number);
  return new Date(Date.UTC(y,m-1+n,1)).toISOString().slice(0,7);
}
export function schedule(month:string,principal:number,months:number){
  const regular=Math.floor(principal/months);
  return Array.from({length:months},(_,i)=>({month:addMonths(month,i),amount:i===months-1?principal-regular*i:regular}));
}
// All calculations use whole UGX. Apply the marginal schedule before rounding.
export function paye(n:number,month:string,kind:Policy["tax"]="Resident"){
  const band=(floor:number,rate:number)=>Math.max(0,n-floor)*rate;
  let cents:number;
  if(kind==="Secondary")cents=n*30;
  else if(kind==="Nonresident")cents=n*10+band(335000,10)+band(410000,10)+band(10000000,10);
  else if(month>="2026-07")cents=band(335000,20)+band(410000,5)+band(485000,5)+band(10000000,10);
  else cents=band(235000,10)+band(335000,10)+band(410000,10)+band(10000000,10);
  return Math.round(cents/100);
}
export function annualLST(n:number){
  return [0,5000,10000,20000,30000,40000,60000,70000,80000,90000,100000][Math.min(10,Math.max(0,Math.ceil(n/100000)-1))];
}
export function statutory(wages:number,month:string,p:Policy,prior?:number){
  const m=Number(month.slice(-2));
  const base=p.lst==="Gross"?wages:wages-paye(wages,month,p.tax);
  const assessment=p.lst==="Exempt"?0:prior??p.assessment??annualLST(base);
  const local=m>=7&&m<=10?assessment/4:0;
  const taxable=Math.max(0,wages-local);
  return {taxable,assessment,local,paye:paye(taxable,month,p.tax),social:p.nssf?Math.round(wages*5/100):0,employer:p.nssf?Math.round(wages*10/100):0};
}
export type Paid={runs:number;wages:number;paye:number;social:number;local:number;employer:number};
/** Tax for one pay run when a month may hold several. Each run brings the month's deductions up to date, spread over
 *  the runs still expected, so the last run of the month always lands on the exact monthly amounts. */
export function spread(wages:number,month:string,p:Policy,paid:Paid,left:number,prior?:number){
  const k=paid.runs+1,n=k+left,sum=paid.wages+wages;
  const full=statutory(Math.round(sum*n/k),month,p,prior);
  const local=Math.max(0,Math.round(full.local*k/n)-paid.local);
  return {taxable:Math.max(0,wages-local),assessment:full.assessment,local,paye:Math.round(full.paye*k/n)-paid.paye,
    social:p.nssf?Math.round(sum*5/100)-paid.social:0,employer:p.nssf?Math.round(sum*10/100)-paid.employer:0};
}
export function outstanding(line:PayLine,net:number,payments:Settlement[]){
  return net-payments.reduce((n,p)=>n+(p.allocations.find(a=>a.no===line.no)?.amount??0),0);
}
