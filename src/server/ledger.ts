import {and,eq,isNotNull,asc} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {deposits,stockSetup,stockEntries,stockJournals,purchaseInvoices,sales,salesReturns} from "../db/schema.ts";
import {safe,total,type Bill,type Entry,type Line} from "../shared/finance.ts";
import type {Payment} from "../shared/purchases.ts";

const cash:Record<string,string>={Bank:"1010",Cash:"1000","Mobile money":"1020",Card:"1030"};
const line=(code:string,amount:number)=>({code,amount});
export const opposite=(lines:Line[])=>lines.map(l=>line(l.code,-l.amount));

// Project from the posted snapshots, including historic documents. The tenant's posting
// lock prevents seeing half a receipt. A linked journal is valued only once.
export async function operationalLedger(db:Db){
  await db.select({id:stockSetup.id}).from(stockSetup).where(and(eq(stockSetup.kind,"Location"),eq(stockSetup.code,"MAIN"))).for("share");
  const entries:Entry[]=[],bills:Bill[]=[];
  const invoiced=await db.select().from(sales).where(isNotNull(sales.invoice));
  const returns=await db.select().from(salesReturns).where(eq(salesReturns.status,"Posted"));
  // Sales and their returns are projected from their own documents below, including sales of services alone.
  const own=new Set([...invoiced.map(s=>s.journalId),...returns.map(r=>r.journalId)].filter((id):id is string=>!!id));
  const received=new Map((await db.select().from(purchaseInvoices)).map(p=>[p.journalId,p]));
  const moves=new Map<string,(typeof stockEntries.$inferSelect)[]>();
  for(const m of await db.select().from(stockEntries).orderBy(asc(stockEntries.entryNo))){
    const group=moves.get(m.journalId)??[];
    group.push(m);
    moves.set(m.journalId,group);
  }
  const add=(entry:Entry)=>{
    if(total(entry.lines)!==0) throw new Error("Out of balance document "+entry.no);
    if(entry.lines.some(l=>l.amount)) entries.push({...entry,lines:entry.lines.filter(l=>l.amount)});
  };
  // Reversals refund each original tender on the return date, preserving prior cash books.
  function settle(original:Entry,payments:Payment[],customer:boolean){
    const refund:Line[]=[];
    payments.forEach((payment,i)=>{
      const amount=customer?payment.amount:-payment.amount;
      // A deposit applied to an invoice moves money out of the deposit account instead of a fund.
      const fund=payment.method==="Deposit"?(customer?"2300":"1400"):cash[payment.method];
      const pair=[line(fund,amount),line(customer?"1100":"2000",-amount)];
      add({...original,no:original.no+"/P"+(i+1),day:payment.date,source:customer?"Collection":"Payment",
        reference:payment.reference,actor:payment.by,lines:pair});
      refund.push(...opposite(pair));
    });
    return refund;
  }

  // Stock sent to or received from a linked organisation is owed between the two on 1480, not lost or found.
  for(const j of await db.select().from(stockJournals)){
    const movements=moves.get(j.id);
    if(!movements?.length||j.kind==="Transfer"||own.has(j.id)) continue;
    const first=movements[0],undo=movements.find(m=>m.kind==="Reversal");
    const value=movements.filter(m=>m.kind!=="Reversal").reduce((n,m)=>safe(n+m.value),0);
    const p=received.get(j.id);
    const href=p?"/p/purchases?view=invoices&id="+p.id:"/p/inventory?view=journals&id="+j.id;
    let source="Inventory",lines:Line[];
    if(j.kind==="Receipt"){
      source=p?"Purchase":"Receipt";
      const credit=j.tax?.totals.credit??0, gross=p?.gross??j.tax?.totals.gross??value;
      const payable=p?.payable??j.tax?.totals.payable??gross;
      lines=[line("1200",value),line("1300",credit),line(p?"2000":"2050",-payable),line("2250",payable-gross)];
    }else lines=[line("1200",value),line(j.kind==="Opening"?"3000":j.kind.startsWith("Linked")?"1480":"5300",-value)];
    const original:Entry={journalId:j.id,no:j.no,description:p?.vendor??j.reason,reference:p?.reference??j.reference,
      source,day:first.postingDate,actor:first.postedBy,href,lines};
    add(original);
    const payments=p?.payments??[];
    if(p) bills.push({no:p.reference,href,party:p.vendor,due:p.due,posted:p.posted,
      voided:undo?.postingDate??"",amount:p.payable,payments,side:"Payables"});
    const refund=settle(original,payments,false);
    if(undo) add({...original,no:j.no+"/R",source:"Reversal",day:undo.postingDate,actor:undo.postedBy,lines:[...opposite(lines),...refund],reverses:j.no});
  }

  for(const s of invoiced){
    const movements=s.journalId?moves.get(s.journalId)??[]:[];
    const undo=movements.find(m=>m.kind==="Reversal");
    const value=movements.filter(m=>m.kind!=="Reversal").reduce((n,m)=>safe(n+m.value),0);
    const href="/p/sales?view=invoices&id="+s.id,no=s.invoice!;
    const vat=s.tax?.totals.vat??0;
    const lines=[line("1100",s.payable),line("1350",s.gross-s.payable),line("4000",vat-s.gross),
      line("2200",-vat),line("5000",s.cost),line("1200",value)];
    const original:Entry={journalId:s.journalId??s.id,no,description:s.customer,reference:s.reference,source:"Sale",
      day:movements[0]?.postingDate??s.posted,actor:movements[0]?.postedBy??s.postedBy,href,lines};
    add(original);
    const credited=s.status==="Credited"?(undo?.postingDate??s.credited):"";
    const mine=returns.filter(r=>r.saleId===s.id);
    // A posted return credits the invoice; what the customer had overpaid is refunded, the rest reduces what they owe.
    const settled=mine.map(r=>({date:r.posted,amount:r.credit-r.refund}));
    bills.push({no,href,party:s.customer,due:s.due,posted:s.posted,voided:credited,amount:s.payable,
      payments:[...s.payments,...settled],side:"Receivables"});
    const refund=settle(original,s.payments,true);
    if(credited) add({...original,no:s.credit??no+"/R",source:"Credit note",day:credited,
      actor:undo?.postedBy??s.postedBy,lines:[...opposite(lines),...refund],reverses:no});
    for(const r of mine){
      const back:Entry={journalId:r.journalId??r.id,no:r.no,description:s.customer+" · "+r.reason,reference:no,source:"Sales return",
        day:r.posted,actor:r.approvedBy,href,lines:[line("4000",r.credit-r.vat),line("2200",r.vat),line("1100",-r.credit),
          line("1200",r.cost),line("5000",-r.cost)]};
      add(back);
      if(r.refund) add({...back,no:r.no+"/R",source:"Refund",reference:r.refundReference||r.no,
        lines:[line("1100",r.refund),line(cash[r.refundMethod],-r.refund)]});
    }
  }
  // Deposits: money received ahead from customers, or advanced to suppliers, held on 2300 and 1400 until applied.
  for(const d of await db.select().from(deposits)){
    const customer=d.side==="Customer",held=customer?"2300":"1400";
    const source=d.kind==="Opening"?"3000":cash[d.method];
    const lines=customer?[line(source,d.amount),line(held,-d.amount)]:[line(held,d.amount),line(source,-d.amount)];
    const base:Entry={journalId:d.id,no:d.no,description:d.party+(d.note?" · "+d.note:""),reference:d.reference,
      source:d.kind==="Opening"?"Opening deposit":"Deposit",day:d.day,actor:d.actor,href:"/p/deposits?id="+d.id,lines};
    add(base);
    d.refunds.forEach((r,i)=>{
      if(r.status!=="Paid") return;
      const pair=customer?[line(held,r.amount),line(cash[r.method],-r.amount)]:[line(cash[r.method],r.amount),line(held,-r.amount)];
      add({...base,no:d.no+"/R"+(i+1),source:"Deposit refund",reference:r.reference||d.no,day:r.day,actor:r.approvedBy,lines:pair});
    });
    if(d.reversed) add({...base,no:d.no+"/X",source:"Reversal",day:d.reversed,actor:d.reversedBy,lines:opposite(lines),reverses:d.no});
  }
  return {entries,bills};
}
