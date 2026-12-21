import {isDeepStrictEqual} from "node:util";
import {defaults,statutory,schedule,inputKeys,outstanding,type Policy,type Source} from "../shared/uganda.ts";
import {paySources} from "../db/schema.ts";
import {asc,desc,eq,sql} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {employees,payProfiles,payRuns,changeLogEntries,financeEntries,financePeriods} from "../db/schema.ts";
import type {SessionUser} from "../shared/meta.ts";
import {payrollAccess,canFinance} from "../shared/modules.ts";
import {amounts,issue,journal,totals,zero,type PayLine,type Inputs,type Event} from "../shared/payroll.ts";
import {safe,total,type Line} from "../shared/finance.ts";
import {monthEnd} from "../shared/operations.ts";
import {kampalaToday} from "../shared/validate.ts";
import {settings,guard} from "./modules.ts";
import {UserError} from "./errors.ts";
import {getNextNo} from "./noSeries.ts";

type Input=Record<string,unknown>;
function text(v:unknown,max=180){
  if(typeof v!=="string"||!v.trim()||v.length>max)throw new UserError("Enter the required details.");
  return v.trim();
}
function money(v:unknown){
  if(!["string","number"].includes(typeof v)||!/^\d{1,9}$/.test(String(v)))throw new UserError("Enter whole UGX amounts from 0 to 999,999,999.");
  return Number(v);
}
function period(v:unknown){
  const month=text(v,7);
  if(!/^20\d\d-(0[1-9]|1[0-2])$/.test(month))throw new UserError("Choose a valid payroll month.");
  return month;
}
async function access(db:Db,u:SessionUser){
  await guard(db,u,"payroll");
  if(!u.modules.includes("people")||!u.modules.includes("payroll"))throw new UserError("Payroll is disabled.",403);
}
export async function readPayroll(db:Db,u:SessionUser){
  await access(db,u);
  if(!["prepare","approve"].includes(payrollAccess(u)))throw new UserError("Payroll access required.",403);
  const staff=await db.select({id:employees.id,no:employees.no,name:employees.fullName,department:employees.departmentCode,
    bankReady:sql<boolean>`trim(${employees.bankName}) <> '' and trim(${employees.bankAccountNo}) <> ''`,
    start:employees.employmentDate,end:employees.terminationDate,status:employees.status}).from(employees).orderBy(asc(employees.no)).for("share");
  const profiles=await db.select().from(payProfiles).orderBy(desc(payProfiles.month));
  const runs=await db.select().from(payRuns).orderBy(desc(payRuns.month),desc(payRuns.createdAt));
  const sources=await db.select().from(paySources).orderBy(desc(paySources.createdAt));
  return {staff,profiles,runs:runs.map(({bank,...r})=>r),sources};
}
export async function payrollQueue(db:Db,u:SessionUser){
  await access(db,u);
  const role=payrollAccess(u);
  if(!["prepare","approve"].includes(role))throw new UserError("Payroll access required.",403);
  const status=role==="approve"?"Pending approval":"Approved";
  const rows=await db.select({id:payRuns.id}).from(payRuns).where(eq(payRuns.status,status));
  return {status,count:rows.length};
}
export async function slips(db:Db,u:SessionUser){
  await access(db,u);
  if(!u.employeeNo)throw new UserError("No linked employee.",403);
  const [employee]=await db.select({id:employees.id}).from(employees).where(eq(employees.no,u.employeeNo));
  if(!employee)throw new UserError("Employee unavailable.",403);
  const runs=await db.select().from(payRuns).where(eq(payRuns.status,"Posted")).orderBy(desc(payRuns.month));
  return runs.flatMap(r=>{
    const line=r.lines.find(l=>l.employee===employee.id);
    if(!line)return [];
    const {note,profile,revision,verified,calc,...personal}=line;
    const pay={...personal,timePay:calc?.timePay??0,unpaid:calc?.unpaid??0,loan:calc?.loan??0};
    return [{no:r.no,month:r.month,day:r.day,pay,amounts:amounts(line)}];
  });
}
export async function batches(db:Db,u:SessionUser){
  await access(db,u);
  if(!canFinance(u))throw new UserError("Finance access required.",403);
  const runs=await db.select().from(payRuns).where(eq(payRuns.status,"Posted")).orderBy(desc(payRuns.month));
  return runs.filter(r=>r.journal).map(r=>{
    const canPay=u.payrollRole==="pay"&&(u.role==="admin"||u.financeRole==="post")&&!r.history.some(e=>e.actor===u.id&&e.action!=="Pay");
    const net=totals(r.lines).net;
    const paid=r.payment?net:r.settlements.reduce((n,p)=>n+p.allocations.reduce((s,l)=>s+l.amount,0),0);
    return {id:r.id,revision:r.revision,no:r.no,day:r.day,journal:r.journal,staff:r.lines.length,net,paid,payment:r.payment,
      history:r.settlements.map(p=>({day:p.day,ref:p.ref,journal:p.journal,amount:p.allocations.reduce((n,a)=>n+a.amount,0)})),
      recipients:canPay?r.lines.map(l=>({no:l.no,name:l.name,remaining:r.payment?0:outstanding(l,amounts(l).net,r.settlements),
        bank:r.bank[l.no]?.bank,ending:r.bank[l.no]?.account.slice(-4)})):null};
  });
}

export async function bankFile(db:Db,u:SessionUser,id:string,revision:number){
  await settings(db,true);
  const batch=(await batches(db,u)).find(b=>b.id===id);
  if(!batch?.recipients)throw new UserError("A separate authorised payment officer is required.",403);
  if(batch.revision!==revision||batch.net===batch.paid)throw new UserError("Refresh the batch and review outstanding balances.",409);
  const [run]=await db.select().from(payRuns).where(eq(payRuns.id,id));
  const rows=batch.recipients.filter(p=>p.remaining).map(p=>{
    const target=run.bank[p.no];
    if(!target?.bank.trim()||!target.account.trim())throw new UserError("No posted bank details for "+p.no+". Review the employee record and payroll before exporting.");
    return [p.no,p.name,target.bank,target.account,String(p.remaining),"UGX",run.no];
  });
  await db.insert(changeLogEntries).values({tableId:"payroll",recordId:id,recordKey:run.no,field:"Bank file",type:"Action",oldValue:"",newValue:rows.length+" recipients",userName:u.fullName});
  return {rows,no:run.no};
}

function calculate(data:Awaited<ReturnType<typeof readPayroll>>,month:string,previous:PayLine[]=[]){
  const last=monthEnd(month),first=month+"-01",monthDays=Number(last.slice(-2));
  return data.staff.flatMap(e=>{
    if(e.status!=="active"&&!(e.status==="terminated"&&e.end&&e.end>=first)||e.start&&e.start>last||e.end&&e.end<first)return [];
    const p=data.profiles.find(p=>p.employee===e.id&&p.month<=month);
    const days=(e.end&&e.end<last?Number(e.end.slice(-2)):monthDays)-(e.start&&e.start>first?Number(e.start.slice(-2)):1)+1;
    if(days<1)throw new UserError("Check employment dates for "+e.no);
    const prorate=(v=0)=>Math.round(v*days/monthDays);
    const row:PayLine={employee:e.id,no:e.no,name:e.name,department:e.department,days,monthDays,
      profile:p?.id??"",revision:p?.revision??0,base:prorate(p?.base),allowance:prorate(p?.allowance),deduction:p?.deduction??0,
      ...zero,note:"",verified:false};
    const old=previous.find(l=>l.employee===e.id);
    if(old){
      for(const k of inputKeys) row[k]=old[k];
      row.note=old.note;
    }
    const sources=data.sources.filter(s=>s.employee===e.id&&s.status==="Approved");
    const time=sources.find(s=>s.kind==="Attendance"&&s.month===month);
    const attendance=time&&"hours" in time.details?time.details:null;
    const hours=attendance?.hours??0,unpaidDays=attendance?.unpaidDays||0;
    if(unpaidDays>days)throw new UserError("Unpaid days exceed service days for "+e.no);
    const unpaid=Math.round(row.base*unpaidDays/days);
    const timePay=Math.round(Math.round(hours*100)*(attendance?.rate??0)/100);
    if(time&&row.overtime)throw new UserError("Clear manual overtime for "+e.no+" before using approved attendance.");
    const posted=data.runs.filter(r=>r.status==="Posted");
    const instalments=sources.flatMap(s=>{
      if(!("principal" in s.details)||s.month>month)return [];
      const paid=posted.filter(r=>r.lines.some(l=>l.calc?.instalments.some(i=>i.id===s.id)));
      if(paid.some(r=>r.month>=month))throw new UserError("A later payroll already recovered this loan. Review "+s.reference+".");
      const due=schedule(s.month,s.details.principal,s.details.months)[paid.length];
      return due&&due.month<=month?[{id:s.id,amount:due.amount}]:[];
    });
    const loan=instalments.reduce((sum,i)=>sum+i.amount,0);
    const policy=p?.policy??defaults;
    const wages=row.base+row.allowance+row.extra+row.overtime+timePay-unpaid;
    const assessments=posted.filter(r=>r.month>=month.slice(0,4)+"-07"&&r.month<=month.slice(0,4)+"-10")
      .flatMap(r=>r.lines.filter(l=>l.employee===e.id&&l.calc).map(l=>({month:r.month,value:l.calc!.assessment})));
    if(month.slice(-2)>="07"&&month.slice(-2)<="10"&&assessments.some(a=>a.month>month))
      throw new UserError("A later payroll has already assessed local service tax for "+e.no+".");
    const prior=assessments.at(-1)?.value;
    const {taxable,assessment,...taxes}=statutory(wages,month,policy,prior);
    Object.assign(row,taxes);
    row.calc={policy,taxable,wages,assessment,loan,timePay,unpaid,hours,unpaidDays,instalments,attendance:time?.reference??"",
      rules:month>="2026-07"?"UG 2026/27":"UG pre-July 2026"};
    if(old&&isDeepStrictEqual({...old,verified:false},row))row.verified=old.verified;
    return [row];
  });
}

export async function updatePayroll(db:Db,u:SessionUser,input:Input){
  await settings(db,true);
  await access(db,u);
  const role=payrollAccess(u),action=text(input.action,22),today=kampalaToday();
  const paying=action==="Pay";
  if(paying?!(role==="pay"&&(u.role==="admin"||u.financeRole==="post")&&canFinance(u)):
    ["Approve","Return","Accept source","Reject source"].includes(action)?role!=="approve":role!=="prepare")throw new UserError("Payroll permission required.",403);
  const event=(note=""):Event=>({action,actor:u.id,name:u.fullName,at:new Date().toISOString(),note});
  async function audit(id:string,key:string){
    await db.insert(changeLogEntries).values({tableId:"payroll",recordId:id,recordKey:key,field:action,type:"Action",
      oldValue:"",newValue:action,userName:u.fullName});
    return {id};
  }
  const data=paying?null:await readPayroll(db,u);
  if(data&&(action==="Loan"||action==="Attendance")){
    const month=period(input.month);
    if(data.runs.some(r=>r.month>=month&&(r.month===month||action==="Loan")&&["Pending approval","Approved","Posted"].includes(r.status)))
      throw new UserError("This period is under review or posted. Use an open period.");
    const rows=action==="Loan"?[input]:input.rows;
    if(!Array.isArray(rows)||!rows.length||rows.length>1000)throw new UserError("Provide up to 1,000 rows.");
    const seen=new Set();
    let sourceId="";
    for(const row of rows){
      const e=data.staff.find(e=>e.no===row?.no);
      const reference=text(row?.reference,64).toUpperCase();
      if(!e||seen.has(e.id))throw new UserError("Check employee numbers and duplicate rows.");
      seen.add(e.id);
      if(data.sources.some(s=>s.status!=="Rejected"&&s.kind===action&&(action==="Loan"?s.reference===reference:s.employee===e.id&&s.month===month)))
        throw new UserError("This loan reference or monthly attendance record already exists.");
      let details:Source;
      if(action==="Loan"){
        const principal=money(row.principal),months=money(row.months);
        if(!months||months>120||principal<months)throw new UserError("Enter a positive balance and a term of 1–120 months.");
        details={principal,months};
      }else{
        if(!/^\d{1,3}(\.\d{1,2})?$/.test(String(row.hours)))throw new UserError("Enter overtime hours with up to two decimal places.");
        const hours=Number(row.hours),rate=money(row.rate),unpaidDays=money(row.unpaidDays);
        if(hours>744||hours&&!rate||hours*rate>999999999||unpaidDays>Number(monthEnd(month).slice(-2)))throw new UserError("Check hours, rate and unpaid days.");
        if(row.register)throw new UserError("Use an independent payroll adjustment.");
        details={hours,rate,unpaidDays};
      }
      const [s]=await db.insert(paySources).values({employee:e.id,month,reference,kind:action,actor:u.id,status:"Pending",details}).returning();
      sourceId=s.id;
      await audit(s.id,reference);
    }
    return {id:sourceId};
  }
  if(data&&(action==="Accept source"||action==="Reject source")){
    const s=data.sources.find(s=>s.id===input.source&&s.status==="Pending");
    if(!s||s.actor===u.id)throw new UserError("An independent reviewer must decide a pending request.");
    if(action==="Accept source"&&data.runs.some(r=>r.month>=s.month&&(s.kind==="Loan"||s.month===r.month)&&["Pending approval","Approved","Posted"].includes(r.status)))
      throw new UserError("Return affected payroll to draft first.");
    await db.update(paySources).set({status:action==="Accept source"?"Approved":"Rejected",reviewer:u.id,updatedAt:new Date()}).where(eq(paySources.id,s.id));
    return audit(s.id,s.reference);
  }
  if(action==="Profile"&&data){
    const employee=data.staff.find(e=>e.id===input.employee);
    if(!employee)throw new UserError("Unknown employee.");
    const month=period(input.month),base=money(input.base);
    if(!base)throw new UserError("Enter monthly base pay.");
    const current=data.profiles.find(p=>p.employee===employee.id&&p.month===month);
    if((current?.revision??null)!==(input.revision??null))throw new UserError("Profile changed. Refresh before editing.",409);
    const policy:Policy={tax:(input.tax??defaults.tax) as Policy["tax"],lst:(input.lst??defaults.lst) as Policy["lst"],nssf:input.nssf!=="Exempt"};
    if(!["Resident","Nonresident","Secondary"].includes(policy.tax)||!["Net","Gross","Exempt"].includes(policy.lst))throw new UserError("Check statutory settings.");
    if(input.assessment){
      const a=money(input.assessment);
      if(a>100000||a%4)throw new UserError("Use an annual assessment up to UGX 100,000 divisible by four.");
      policy.assessment=a;
    }
    const values={employee:employee.id,month,base,policy,allowance:money(input.allowance),deduction:money(input.deduction),actor:u.id};
    const [record]=current?await db.update(payProfiles).set({...values,revision:current.revision+1,updatedAt:new Date()}).where(eq(payProfiles.id,current.id)).returning():
      await db.insert(payProfiles).values(values).returning();
    return audit(record.id,employee.no);
  }
  if(action==="Create"&&data){
    const month=period(input.month),day=text(input.day,10);
    if(!day.startsWith(month+"-")||!/^\d{4}-\d\d-\d\d$/.test(day)||day<month+"-01"||day>monthEnd(month))
      throw new UserError("Choose a pay date within the month.");
    const prior=data.runs.filter(r=>r.month===month);
    if(prior.some(r=>!["Cancelled","Reversed"].includes(r.status)))throw new UserError("This month already has a run.",409);
    const lines=calculate(data,month);
    if(!lines.length)throw new UserError("No eligible employees.");
    const [run]=await db.insert(payRuns).values({month,day,no:"PAY-"+month+(prior.length?"-"+(prior.length+1):""),
      lines,status:"Draft",history:[event()]}).returning();
    return audit(run.id,run.no);
  }
  const r=(await db.select().from(payRuns)).find(r=>r.id===input.id);
  if(!r||r.revision!==input.revision)throw new UserError("Run changed or unavailable. Refresh and review.",409);
  const draft=r.status==="Draft",pending=r.status==="Pending approval";
  let note="";
  const bankSnapshot=async()=>{
    const people=await db.select({id:employees.id,bank:employees.bankName,account:employees.bankAccountNo}).from(employees);
    return Object.fromEntries(r.lines.map(l=>{
      const e=people.find(e=>e.id===l.employee)!;
      return [l.no,{bank:e.bank.trim(),account:e.account.trim()}];
    }));
  };
  const fresh=()=>{
    const next=calculate(data!,r.month,r.lines);
    if(!isDeepStrictEqual(next,r.lines))
      throw new UserError("Employee or pay details changed. Return to draft and recalculate.",409);
  };
  const post=async(day:string,lines:Line[],source:string,reverses:string|null=null)=>{
    const [closed]=await db.select().from(financePeriods).orderBy(desc(financePeriods.through)).limit(1);
    if(closed&&day<=closed.through)throw new UserError("Finance period closed through "+closed.through+".");
    if(total(lines)!==0||!lines.length)throw new UserError("Invalid payroll journal.");
    const no=await getNextNo(db,"GL");
    await db.insert(financeEntries).values({no,day,description:r.no,source,reference:r.no,lines,actor:u.fullName,reverses});
    return no;
  };
  if(action==="Inputs"&&draft){
    if(!Array.isArray(input.rows)||!input.rows.length||input.verified!==true)throw new UserError("Confirm reviewed deductions and contributions.");
    const seen=new Set();
    for(const row of input.rows){
      const line=r.lines.find(l=>l.no===row?.no);
      if(!line||!line.profile||seen.has(line.no))throw new UserError("Check employee numbers, duplicates and missing profiles.");
      seen.add(line.no);
      for(const k of inputKeys)line[k]=money(row[k]);
      if(line.calc?.attendance&&line.overtime)throw new UserError("Approved attendance already supplies overtime for "+line.no+".");
      line.note=row.note?text(row.note):"";
      line.verified=true;
    }
    const revised=calculate(data!,r.month,r.lines);
    for(const l of revised)if(seen.has(l.no)&&l.profile&&r.lines.some(old=>old.no===l.no&&old.profile===l.profile&&old.revision===l.revision))l.verified=true;
    r.lines=revised;
    note=seen.size+" inputs reviewed";
  }else if(action==="Verify"&&draft){
    fresh();
    for(const l of r.lines)if(l.profile)l.verified=true;
  }else if(action==="Recalculate"&&draft){
    r.lines=calculate(data!,r.month,r.lines);
    if(!r.lines.length)throw new UserError("No eligible employees.");
  }else if(action==="Cancel"&&draft){
    note=text(input.note);r.status="Cancelled";
  }else if(action==="Submit"&&draft){
    fresh();
    if(data!.sources.some(s=>s.status==="Pending"&&(s.month===r.month||s.kind==="Loan"&&s.month<r.month)))throw new UserError("Resolve pending attendance and loans before submitting.");
    if(r.lines.some(issue))throw new UserError("Resolve all employee exceptions before submission.");
    safe(totals(r.lines).cost*1000);
    r.bank=await bankSnapshot();
    r.status="Pending approval";
  }else if((action==="Return"||action==="Approve")&&(pending||action==="Return"&&r.status==="Approved")){
    if(r.history.some(e=>e.actor===u.id&&!["Approve","Return"].includes(e.action))||
       data!.sources.some(s=>s.actor===u.id&&s.status==="Approved"&&r.lines.some(l=>l.employee===s.employee&&
         (s.kind==="Attendance"?s.month===r.month:l.calc?.instalments.some(i=>i.id===s.id))))||
       data!.profiles.some(p=>p.actor===u.id&&r.lines.some(l=>l.profile===p.id)))throw new UserError("A different officer must review this payroll.",403);
    if(action==="Return"){note=text(input.note);r.status="Draft";}
    else{
      fresh();
      if(!isDeepStrictEqual(r.bank,await bankSnapshot()))throw new UserError("Bank details changed. Return for review.");
      r.status="Approved";
    }
  }else if(action==="Post"&&r.status==="Approved"){
    fresh();
    if(!isDeepStrictEqual(r.bank,await bankSnapshot()))throw new UserError("Bank details changed. Return for review.");
    if(r.day>today)throw new UserError("Wait until the pay date to post.");
    if(u.modules.includes("finance")){
      r.journal=await post(r.day,journal(r.lines),"Payroll");
      if(!totals(r.lines).net)r.payment="No net payment";
    }
    r.status="Posted";
  }else if(paying&&r.status==="Posted"&&r.journal&&!r.payment){
    note=text(input.reference,100);
    const existing=await db.select({ref:financeEntries.reference}).from(financeEntries).where(eq(financeEntries.source,"Payroll payment"));
    if(existing.some(e=>e.ref.toLowerCase()===note.toLowerCase()))throw new UserError("This payroll bank reference was already recorded.");
    if(r.history.some(e=>e.actor===u.id&&e.action!=="Pay"))throw new UserError("Use a separate payment officer.");
    const dues=r.lines.map(l=>({no:l.no,amount:outstanding(l,amounts(l).net,r.settlements)})).filter(a=>a.amount>0);
    const allocations=input.no?dues.filter(d=>d.no===input.no):dues;
    if(input.no){
      const amount=money(input.amount);
      if(!amount||!allocations.length||amount>allocations[0].amount)throw new UserError("Enter a payment up to the employee balance.");
      allocations[0].amount=amount;
    }else if(input.amount!=null)throw new UserError("Choose the employee for a part payment.");
    const net=safe(allocations.reduce((n,l)=>n+l.amount,0)*1000);
    if(!net)throw new UserError("No outstanding payment.");
    const journal=await post(today,[{code:"2400",amount:net},{code:"1010",amount:-net}],"Payroll payment");
    await db.update(financeEntries).set({reference:note}).where(eq(financeEntries.no,journal));
    r.settlements.push({day:today,ref:note,journal,allocations});
    if(r.lines.every(l=>!outstanding(l,amounts(l).net,r.settlements)))r.payment=journal;
  }else if(action==="Reverse"&&!r.settlements.length&&r.status==="Posted"&&(!r.payment||r.payment==="No net payment")){
    if(data!.runs.some(other=>other.status==="Posted"&&other.month>r.month))throw new UserError("Reverse later posted runs first to preserve loan and tax history.");
    note=text(input.note);
    if(r.journal){
      if(!u.modules.includes("finance"))throw new UserError("Enable Finance before reversing.");
      await post(today,journal(r.lines).map(l=>({...l,amount:-l.amount})),"Payroll reversal",r.journal);
    }
    r.status="Reversed";
  }else throw new UserError("Action unavailable for this payroll status.");
  await db.update(payRuns).set({bank:r.bank,settlements:r.settlements,status:r.status,lines:r.lines,journal:r.journal,payment:r.payment,
    history:[...r.history,event(note)],revision:r.revision+1,updatedAt:new Date()}).where(eq(payRuns.id,r.id));
  return audit(r.id,r.no);
}
