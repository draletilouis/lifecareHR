import {and,eq,isNotNull,asc} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {stockSetup,stockEntries,stockJournals,purchaseInvoices,sales} from "../db/schema.ts";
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
  const issued=new Map((await db.select().from(sales).where(isNotNull(sales.invoice))).map(s=>[s.journalId,s]));
  const received=new Map((await db.select().from(purchaseInvoices)).map(p=>[p.journalId,p]));
  const moves=new Map<string,(typeof stockEntries.$inferSelect)[]>();
  for(const m of await db.select().from(stockEntries).orderBy(asc(stockEntries.entryNo))){
    const group=moves.get(m.journalId)??[];
    group.push(m);
    moves.set(m.journalId,group);
  }
  for(const j of await db.select().from(stockJournals)){
    const movements=moves.get(j.id);
    if(!movements?.length||j.kind==="Transfer") continue;
    const first=movements[0],undo=movements.find(m=>m.kind==="Reversal");
    const value=movements.filter(m=>m.kind!=="Reversal").reduce((n,m)=>safe(n+m.value),0);
    const s=issued.get(j.id),p=received.get(j.id);
    const href=s?"/p/sales?view=invoices&id="+s.id:p?"/p/purchases?view=invoices&id="+p.id:"/p/inventory?view=journals&id="+j.id;
    const no=s?.invoice??j.no;
    const description=s?.customer??p?.vendor??j.reason;
    const reference=p?.reference??s?.reference??j.reference;
    let source="Inventory",lines:Line[]=[];
    if(s){
      source="Sale";
      const vat=s.tax?.totals.vat??0;
      lines=[line("1100",s.payable),line("1350",s.gross-s.payable),line("4000",vat-s.gross),
        line("2200",-vat),line("5000",s.cost),line("1200",value)];
    }else if(j.kind==="Receipt"){
      source=p?"Purchase":"Receipt";
      const credit=j.tax?.totals.credit??0, gross=p?.gross??j.tax?.totals.gross??value;
      const payable=p?.payable??j.tax?.totals.payable??gross;
      lines=[line("1200",value),line("1300",credit),line(p?"2000":"2050",-payable),line("2250",payable-gross)];
    }else lines=[line("1200",value),line(j.kind==="Opening"?"3000":"5300",-value)];
    const add=(entry:Entry)=>{
      if(total(entry.lines)!==0) throw new Error("Out of balance document "+no);
      if(entry.lines.some(l=>l.amount)) entries.push({...entry,lines:entry.lines.filter(l=>l.amount)});
    };
    const original:Entry={journalId:j.id,no,description,reference,source,day:first.postingDate,actor:first.postedBy,href,lines};
    add(original);
    const bill=s??p;
    const payments:Payment[]=bill?.payments??[];
    if(bill) bills.push({no:s?no:p!.reference,href,party:description,due:bill.due,posted:bill.posted,
      voided:undo?.postingDate??"",amount:bill.payable,payments,side:s?"Receivables":"Payables"});
    // Reversals refund each original tender on the return date, preserving prior cash books.
    const refund:Line[]=[];
    payments.forEach((payment,i)=>{
      const amount=s?payment.amount:-payment.amount;
      const pair=[line(cash[payment.method],amount),line(s?"1100":"2000",-amount)];
      add({...original,no:no+"/P"+(i+1),day:payment.date,source:s?"Collection":"Payment",
        reference:payment.reference,actor:payment.by,lines:pair});
      refund.push(...opposite(pair));
    });
    if(undo) add({...original,no:s?.credit??no+"/R",source:s?"Credit note":"Reversal",day:undo.postingDate,
      actor:undo.postedBy,lines:[...opposite(lines),...refund],reverses:no});
  }
  return {entries,bills};
}
