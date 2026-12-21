import {aged,balances,funds,type Account,type Bill,type Entry} from "./finance.ts";

export interface Budget {code:string;month:string;amount:number}
export const monthOf=(day:string)=>day.slice(0,7);
export function addMonths(month:string,n:number){
  const d=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-1+n,1));
  return d.toISOString().slice(0,7);
}
// Income and expense in their natural sign: income positive when earned, expense positive when spent.
const natural=(a:Account,amount:number)=>a.kind==="Income"?-amount:amount;

// Budget against actual for one month, per account that has either.
export function budgetReport(entries:Entry[],accounts:Account[],budgets:Budget[],month:string){
  const posted=balances(entries.filter(e=>monthOf(e.day)===month));
  return accounts.filter(a=>["Income","Expense"].includes(a.kind)).flatMap(a=>{
    const budget=budgets.find(b=>b.code===a.code&&b.month===month)?.amount??0,actual=natural(a,posted(a.code));
    return budget||actual?[{code:a.code,name:a.name,kind:a.kind,budget,actual,variance:a.kind==="Income"?actual-budget:budget-actual}]:[];
  });
}

// Month by month from today's funds: open receivables and payables by due date (overdue counted in the first month),
// plus what is still budgeted and not yet posted.
export function forecast(entries:Entry[],accounts:Account[],bills:Bill[],budgets:Budget[],today:string,months=6){
  const net=balances(entries);
  let funds0=funds.reduce((n,c)=>n+net(c),0);
  const open=aged(bills,today),first=monthOf(today);
  const due=(b:{due:string})=>monthOf(b.due)<first?first:monthOf(b.due);
  const rows=[];
  for(let i=0;i<months;i++){
    const month=addMonths(first,i);
    const receipts=open.filter(b=>b.side==="Receivables"&&due(b)===month).reduce((n,b)=>n+b.open,0);
    const payments=open.filter(b=>b.side==="Payables"&&due(b)===month).reduce((n,b)=>n+b.open,0);
    const report=budgetReport(entries,accounts,budgets,month);
    const remaining=(kind:string)=>report.filter(r=>r.kind===kind).reduce((n,r)=>n+Math.max(0,r.budget-r.actual),0);
    const income=remaining("Income"),spending=remaining("Expense");
    const opening=funds0;
    funds0=opening+receipts+income-payments-spending;
    rows.push({month,opening,receipts,income,payments,spending,closing:funds0});
  }
  return rows;
}
