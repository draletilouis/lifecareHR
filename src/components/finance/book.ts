import {aged,balances,funds,safe,taxAccounts,type Account,type Entry,type Bill} from "@/shared/finance";
import {num} from "../inventory/common";

export type Books=import("@/shared/operations").Operations & {entries:Entry[];accounts:Account[];bills:Bill[];periods:{through:string;actor:string}[]};
export const amount=(n:number)=>num(n===0?0:n/1000);
export type Row={cells:(string|number)[];code?:string;entry?:Entry;href?:string};
export const reports=["Trial balance","Profit & loss","Balance sheet","Cash flow"];
export function book(data:Books,view:string,from:string,to:string,filter:string,q:string){
  let head:string[]=[],summary="";
  const rows:Row[]=[];
  const {entries,accounts}=data;
  const match=(...fields:string[])=>fields.join(" ").toLowerCase().includes(q.trim().toLowerCase());
  const selected=entries.filter(e=>e.day>=from&&e.day<=to);
  const end=balances(entries,"",to),change=balances(selected);
  const names=new Map(accounts.map(a=>[a.code,a.name]));
  const sides=(value:number)=>[Math.max(value,0)/1000,Math.max(-value,0)/1000];
  const sum=(list:number[])=>list.reduce((n,x)=>safe(n+x),0);
  if(view==="accounts"||view==="tax"){
    head=["No.","Name","Category","Opening","Movement","Closing"];
    for(const a of accounts){
      if(view==="tax"?!taxAccounts.includes(a.code):!match(a.code,a.name,a.kind)||filter&&filter!==a.kind) continue;
      const balance=end(a.code),delta=change(a.code);
      rows.push({code:a.code,cells:[a.code,a.name,a.kind,(balance-delta)/1000,delta/1000,balance/1000]});
    }
    summary=view==="accounts"?"Balances are in UGX. Positive amounts are debits and negative amounts are credits. Select an account for its entries.":
      "Net VAT liability "+amount(-end("2200")-end("1300"))+" · Withholding payable "+amount(-end("2250"))+" · Withholding credits "+amount(end("1350"));
  }else if(view==="ledger"||view==="cash"){
    head=["Document","Date","Source","Account","Description","Debit","Credit","Reference","Posted by"];
    let dr=0,cr=0;
    for(const entry of selected){
      if(!match(entry.no,entry.reference,entry.actor,entry.description,entry.source,...entry.lines.map(l=>l.code+" "+names.get(l.code)))) continue;
      for(const l of entry.lines){
        if((filter&&filter!==l.code)||(view==="cash"&&!funds.includes(l.code))) continue;
        dr=safe(dr+Math.max(l.amount,0));cr=safe(cr+Math.max(-l.amount,0));
        rows.push({entry,cells:[entry.no,entry.day,entry.source,l.code+" · "+names.get(l.code),entry.description,...sides(l.amount),entry.reference,entry.actor]});
      }
    }
    summary="Debit "+amount(dr)+" · Credit "+amount(cr)+" · Net movement "+amount(dr-cr);
  }else if(view==="aging"){
    head=["Invoice","Party","Due date","Days overdue","Outstanding"];
    const bills=aged(data.bills,to).filter(b=>b.side===filter&&match(b.no,b.party));
    for(const b of bills) rows.push({href:b.href,cells:[b.no,b.party,b.due,b.bucket,b.open/1000]});
    summary=filter+" · Outstanding UGX "+amount(sum(bills.map(b=>b.open)))+" · Overdue "+amount(sum(bills.filter(b=>b.due<to).map(b=>b.open)));
  }else if(view==="periods"){
    head=["Closed through","Closed by"];
    for(const p of data.periods) rows.push({cells:[p.through,p.actor]});
    summary=data.periods.length?"Posting allowed after "+data.periods[0].through:"All periods are open.";
  }else if(filter===reports[0]){
    head=["No.","Account","Debit","Credit"];
    const net=accounts.map(a=>end(a.code));
    accounts.forEach((a,i)=>{if(net[i]) rows.push({code:a.code,cells:[a.code,a.name,...sides(net[i])]});});
    summary="Debits "+amount(sum(net.filter(v=>v>0)))+" · Credits "+amount(-sum(net.filter(v=>v<0)))+" · Difference "+amount(sum(net));
  }else if(filter===reports[3]){
    head=["No.","Account","Opening","Movement","Closing"];
    for(const a of accounts.filter(a=>funds.includes(a.code))) rows.push({code:a.code,cells:[a.code,a.name,(end(a.code)-change(a.code))/1000,change(a.code)/1000,end(a.code)/1000]});
    summary="Net cash movement "+amount(sum(funds.map(change)))+" · Closing funds "+amount(sum(funds.map(end)));
  }else{
    const profit=filter===reports[1],get=profit?change:end;
    head=["No.","Account","Category","Amount"];
    for(const a of accounts.filter(a=>["Income","Expense"].includes(a.kind)===profit)){
      const value=get(a.code);
      if(value) rows.push({code:a.code,cells:[a.code,a.name,a.kind,(["Asset","Expense"].includes(a.kind)?value:-value)/1000]});
    }
    const group=(kind:string)=>sum(accounts.filter(a=>a.kind===kind).map(a=>get(a.code)));
    const income=-group("Income"),expense=group("Expense"),earnings=income-expense;
    if(!profit) rows.push({cells:["","Accumulated profit / loss","Equity",(earnings||0)/1000]});
    summary=profit?"Income "+amount(income)+" · Expenses "+amount(expense)+" · Net profit "+amount(earnings):
      "Assets "+amount(group("Asset"))+" · Liabilities "+amount(-group("Liability"))+" · Equity "+amount(earnings-group("Equity"));
  }
  return {head,rows,summary};
}
