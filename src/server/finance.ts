import {bankLines,schedule,taxReturn,type Asset,type Statement,type StatementLine,type RecordData,type Filing} from "../shared/operations.ts";
import {saveTaxSetup} from "./tax.ts";
import {initialTax} from "../shared/tax.ts";
import {provider} from "./filing.ts";
import {financeRecords} from "../db/schema.ts";
import {desc,eq} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {financeAccounts,financeEntries,financePeriods,changeLogEntries} from "../db/schema.ts";
import type {SessionUser} from "../shared/meta.ts";
import {canFinance} from "../shared/modules.ts";
import {chart,controlled,funds,kinds,taxAccounts,total,type Entry,type Line} from "../shared/finance.ts";
import {kampalaToday} from "../shared/validate.ts";
import {settings,guard} from "./modules.ts";
import {getNextNo} from "./noSeries.ts";
import {operationalLedger,opposite} from "./ledger.ts";
import {UserError} from "./errors.ts";

type Input=Record<string,unknown>;
function required(v:unknown,max=150){
  if(typeof v!=="string"||!v.trim()||v.length>max) throw new UserError("Check required fields and text lengths.");
  return v.trim();
}
function dayOf(v:unknown){
  const d=required(v,10);
  if(!/^\d{4}-\d\d-\d\d$/.test(d)||d<"1900-01-01"||d>kampalaToday()||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)
    throw new UserError("Choose a valid posting date up to today.");
  return d;
}
function money(v:unknown){
  if(v===""||v==null) return 0;
  if(!/^\d{1,11}(\.\d{1,3})?$/.test(String(v))) throw new UserError("Enter positive UGX amounts with up to three decimal places.");
  return Math.round(Number(v)*1000);
}
async function access(db:Db,user:SessionUser){
  await guard(db,user,"finance");
  if(!canFinance(user)) throw new UserError("Finance access required.",403);
}
export async function readFinance(db:Db,user:SessionUser){
  await access(db,user);
  const {entries,bills}=await operationalLedger(db);
  const accounts=[...chart,...await db.select().from(financeAccounts)].sort((a,b)=>a.code.localeCompare(b.code));
  const periods=await db.select().from(financePeriods).orderBy(desc(financePeriods.through));
  const journals=await db.select().from(financeEntries).orderBy(desc(financeEntries.createdAt));
  const all:Entry[]=[...journals.map(j=>({...j,manual:true})),...entries];
  const tax=user.modules.includes("tax")?(await settings(db)).taxConfig??initialTax:null;
  const records=(await db.select().from(financeRecords).orderBy(desc(financeRecords.key))).filter(r=>r.kind!=="Filing"||user.modules.includes("tax"));
  return {records,config:user.role==="admin"?tax:null,tin:tax?.tin??"",registered:!!tax?.registered,connected:!!provider(user.tenantId),accounts,periods,bills,entries:all.sort((a,b)=>b.day.localeCompare(a.day))};
}

export async function updateFinance(db:Db,user:SessionUser,input:Input){
  // Serialize period closes and manual postings with the shared operational guard.
  const config=await settings(db,true);
  await access(db,user);
  const admin=user.role==="admin";
  if(!admin&&user.financeRole!=="post") throw new UserError("Finance posting permission required.",403);
  const actor=user.fullName,action=required(input.action,20);
  async function audit(key:string,info:string,id=crypto.randomUUID() as string){
    await db.insert(changeLogEntries).values({tableId:"finance",recordId:id,recordKey:key,field:action,
      type:"Action",oldValue:"",newValue:info,userName:actor});
    return {no:key};
  }
  if(action==="TaxSetup"){
    await saveTaxSetup(db,user,input,config.taxConfig??initialTax);
    return {no:"Tax setup"};
  }
  if(["Bank","Asset","Depreciate","File","Record"].includes(action)){
    const data=await readFinance(db,user);
    const store=async(key:string,payload:RecordData)=>{
      if(data.records.some(r=>r.kind===payload.kind&&r.key===key)) throw new UserError("Already recorded. Refresh to review.",409);
      const [record]=await db.insert(financeRecords).values({key,kind:payload.kind,payload,actor}).returning();
      await audit(key,payload.kind,record.id);
      return record.id;
    };
    if(action==="Bank"){
      const day=dayOf(input.day);
      const history=data.records.flatMap(r=>r.payload.kind==="Bank"?[r.payload]:[]);
      const last=history[0];
      if(last&&day<=last.day) throw new UserError("Choose a date after the last statement.");
      const opening=last?.closing??0;
      const book=bankLines(data.entries,history,day);
      if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>2000) throw new UserError("Enter 1 to 2,000 bank lines.");
      const used=new Set();
      const lines:StatementLine[]=input.lines.map((l:StatementLine)=>{
        const date=dayOf(l?.date),match=required(l.match,220),entry=book.find(b=>b.key===match);
        if(date>day||(last&&date<=last.day)||!entry||entry.amount!==l.amount||used.has(match))
          throw new UserError("Check statement dates, amounts and matches. Each book entry can only be used once.");
        used.add(match);
        return {date,amount:entry.amount,match,reference:l.reference?required(l.reference,150):""};
      });
      const closing=lines.reduce((n,l)=>n+l.amount,opening);
      if(!Number.isSafeInteger(closing)||input.closing!==closing||input.opening!==opening)
        throw new UserError("Statement totals changed or differ from the closing balance.",409);
      const statement:Statement={kind:"Bank",day,opening,closing,lines};
      await store(day,statement);
      return {no:day};
    }
    if(action==="Record"||action==="File"){
      if(!admin||!data.registered||!data.tin||!user.modules.includes("tax")) throw new UserError("Filing requires an administrator and VAT registration.",403);
      const month=required(input.month,7);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month>=kampalaToday().slice(0,7)) throw new UserError("Choose a completed month.");
      const saved=data.records.find(r=>r.kind==="Filing"&&r.key===month);
      if(saved&&saved.payload.kind==="Filing"){
        if(saved.payload.status!=="Pending"||action!=="File") throw new UserError("This period already has a filing.",409);
        return {no:month,delivery:{id:saved.id,report:saved.payload.report}};
      }
      const report=taxReturn(data.entries,month,data.tin);
      if(input.review!==JSON.stringify(report)) throw new UserError("Tax figures changed. Refresh and review again.",409);
      if(action==="File"&&(!data.connected||report.rows.some(r=>r.manual)))
        throw new UserError("Use portal filing for manual tax entries or when a provider is unavailable.");
      const payload:Filing={kind:"Filing",status:action==="File"?"Pending":"Recorded",report,
        receipt:action==="Record"?required(input.receipt,120):""};
      const id=await store(month,payload);
      return action==="File"?{no:month,delivery:{id,report}}:{no:month};
    }
    const code=required(input.code,32).toUpperCase();
    const closed=data.periods[0]?.through??"";
    const post=async(day:string,name:string,amount:number,debit:string,credit:string)=>{
      if(day<=closed) throw new UserError("Books are closed through "+closed+".");
      const no=await getNextNo(db,"GL");
      await db.insert(financeEntries).values({no,day,source:action==="Asset"?"Acquisition":"Depreciation",
        description:name,actor,reference:code,lines:[{code:debit,amount},{code:credit,amount:-amount}]});
      return no;
    };
    if(action==="Asset"){
      const name=required(input.name,100),day=dayOf(input.day),cost=money(input.cost),residual=money(input.residual),life=Number(input.life);
      const funding=required(input.funding);
      if(![...funds,"3000"].includes(funding)||!Number.isInteger(life)||life<1||life>600||cost-residual<life)
        throw new UserError("Choose funding, 1–600 months and a cost above the residual value.");
      const acquisition=await post(day,name,cost,"1500",funding);
      const asset:Asset={kind:"Asset",name,day,code,cost,residual,life,acquisition,postings:[]};
      await store(code,asset);
      return {no:acquisition};
    }
    const row=data.records.find(r=>r.kind==="Asset"&&r.key===code);
    if(!row||row.payload.kind!=="Asset") throw new UserError("Unknown asset.");
    const asset=row.payload,through=dayOf(input.day);
    const due=schedule(asset).filter(p=>!p.no&&p.day<=through);
    if(!due.length||input.count!==due.length||input.previous!==asset.postings.length)
      throw new UserError("Schedule changed. Refresh and review depreciation.",409);
    for(const p of due){
      const no=await post(p.day,asset.name,p.amount,"5400","1510");
      asset.postings.push({no,day:p.day,amount:p.amount});
    }
    await db.update(financeRecords).set({payload:asset,updatedAt:new Date()}).where(eq(financeRecords.id,row.id));
    return audit(code,due.length+" months through "+through,row.id);
  }
  const accounts=[...chart,...await db.select().from(financeAccounts)];
  if(action==="Account"){
    const code=required(input.code,8),name=required(input.name,80),kind=required(input.kind);
    if(!/^\d{4,8}$/.test(code)||!kinds.includes(kind)) throw new UserError("Enter a 4–8 digit account number and select a category.");
    if(accounts.some(a=>a.code===code||a.name.toLowerCase()===name.toLowerCase())) throw new UserError("Account number or name already used.");
    await db.insert(financeAccounts).values({code,name,kind});
    return audit(code,name+" · "+kind);
  }
  const day=dayOf(input.day);
  const [last]=await db.select().from(financePeriods).orderBy(desc(financePeriods.through)).limit(1);
  if(last&&day<=last.through) throw new UserError("Books are closed through "+last.through+".",409);
  if(action==="Close"){
    if(!admin||day>=kampalaToday()) throw new UserError("Only administrators can close completed days.");
    const assets=await db.select().from(financeRecords).where(eq(financeRecords.kind,"Asset"));
    if(assets.some(r=>r.payload.kind==="Asset"&&schedule(r.payload).some(p=>p.day<=day&&!p.no)))
      throw new UserError("Post outstanding depreciation before closing this period.");
    await db.insert(financePeriods).values({through:day,actor});
    return audit(day,"Closed through "+day);
  }
  const description=required(input.description),reference=input.reference?required(input.reference,100):"";
  const id=required(input.id,36);
  if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) throw new UserError("Invalid journal identifier.");
  const posted=await db.select().from(financeEntries);
  if(posted.some(j=>j.id===id)) throw new UserError("Journal already posted. Refresh the ledger.",409);
  let lines:Line[]=[],reverses:string|null=null;
  if(action==="Reverse"){
    const original=posted.find(j=>j.no===input.no);
    if(!original||!["Journal","Expense","Cash receipt","Fund transfer"].includes(original.source)||original.reverses||posted.some(j=>j.reverses===input.no)||day<original.day)
      throw new UserError("Choose an unreversed manual entry and a date on or after its posting date.");
    lines=opposite(original.lines);
    reverses=original.no;
  }else if(action==="Expense"){
    const code=required(input.code),bank=required(input.bank),amount=money(input.amount);
    if(!funds.includes(bank)||!accounts.some(a=>a.code===code&&a.kind==="Expense")||controlled.includes(code)||!amount)
      throw new UserError("Select an expense, payment account and amount.");
    lines=[{code,amount},{code:bank,amount:-amount}];
  }else if(action==="Receipt"||action==="Transfer"){
    // Cashbook: money received into a fund, or moved between two funds.
    await guard(db,user,"cashbook");
    const fund=required(input.bank),amount=money(input.amount),from=required(input.code);
    if(!funds.includes(fund)||!amount) throw new UserError("Select the receiving cash or bank account and an amount.");
    if(action==="Transfer"?!funds.includes(from)||from===fund:!accounts.some(a=>a.code===from&&["Income","Liability","Equity"].includes(a.kind))||controlled.includes(from)||taxAccounts.includes(from))
      throw new UserError(action==="Transfer"?"Choose two different cash or bank accounts.":"Choose what the money is for: an income, liability or equity account.");
    lines=[{code:fund,amount},{code:from,amount:-amount}];
  }else if(action==="Journal"){
    if(!Array.isArray(input.lines)||input.lines.length<2||input.lines.length>50) throw new UserError("Enter 2–50 journal lines.");
    lines=input.lines.map((l:Input)=>{
      const code=required(l?.code),debit=money(l.debit),credit=money(l.credit);
      if(!accounts.some(a=>a.code===code)||controlled.includes(code)||(!user.modules.includes("tax")&&taxAccounts.includes(code)))
        throw new UserError("Select an account available for direct posting.");
      if(!!debit===!!credit) throw new UserError("Enter a debit or credit on each line.");
      return {code,amount:debit-credit};
    });
  }else throw new UserError("Unknown finance action.");
  if(total(lines)!==0||new Set(lines.map(l=>l.code)).size<2) throw new UserError("Balance debits and credits across at least two accounts.");
  const no=await getNextNo(db,"GL");
  await db.insert(financeEntries).values({id,no,day,description,reference,actor,source:action==="Transfer"?"Fund transfer":action==="Receipt"?"Cash receipt":action,reverses,lines});
  return audit(no,day+" · "+description,id);
}

export async function acceptFiling(db:Db,user:SessionUser,id:string,receipt:string){
  const [row]=await db.select().from(financeRecords).where(eq(financeRecords.id,id)).for("update");
  if(!row||row.payload.kind!=="Filing"||row.payload.status!=="Pending") return;
  await db.update(financeRecords).set({updatedAt:new Date(),payload:{...row.payload,status:"Accepted",receipt}})
    .where(eq(financeRecords.id,id));
  await db.insert(changeLogEntries).values({tableId:"finance",recordId:id,recordKey:row.key,field:"Filing",
    type:"Action",oldValue:"Pending",newValue:"Accepted · "+receipt,userName:user.fullName});
}
