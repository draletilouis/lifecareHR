"use client";
import {useState} from "react";
import Papa from "papaparse";
import {useMutation} from "@tanstack/react-query";
import {request} from "@/lib/api";
import {schedule,addMonths,cycles,defaults,type Cycle} from "@/shared/uganda";
import {type Profile,type PayLine,type Run,addDays,amounts,cycleOf,span,unit} from "@/shared/payroll";
import {kampalaToday} from "@/shared/validate";
import type {readPayroll,batches} from "@/server/payroll";
import {Grid,formValues,download,num,badge} from "../inventory/common";


type Body=Record<string,unknown>;
type Data=Awaited<ReturnType<typeof readPayroll>>;
type Batch=Awaited<ReturnType<typeof batches>>[number];

/** The amounts are for one pay period, so changing the cycle clears them rather than paying a month's amount every week. */
export function PayTerms({profile,prepare}:{profile?:Profile;prepare:boolean}){
  const saved=cycleOf(profile),[cycle,choose]=useState<Cycle>(saved),same=cycle===saved;
  return <fieldset disabled={!prepare}><legend>Pay for each {unit[cycle]} · UGX</legend>
    <label>Pay cycle<select name="cycle" value={cycle} onChange={e=>choose(e.target.value as Cycle)}>
      {Object.entries(cycles).map(([v,caption])=><option key={v} value={v}>{caption}</option>)}</select></label>
    <label>Base pay each {unit[cycle]}<input key={"base"+cycle} name="base" type="number" required min="1" defaultValue={same?profile?.base:undefined}/></label>
    <label>Allowances each {unit[cycle]}<input key={"allowance"+cycle} name="allowance" type="number" required min="0" defaultValue={same?profile?.allowance??0:undefined}/></label>
    <label>Recurring deductions each {unit[cycle]}<input key={"deduction"+cycle} name="deduction" type="number" required min="0" defaultValue={same?profile?.deduction??0:undefined}/></label>
    {!same&&<p role="status">Enter the amounts for one {unit[cycle]}. The earlier amounts were cleared.</p>}
  </fieldset>;
}

export function NewRun({runs,today,cancel,create}:{runs:Data["runs"];today:string;cancel:()=>void;create:(b:Body)=>void}){
  const month=today.slice(0,7),live=(c:Cycle)=>runs.filter((r:Run)=>r.cycle===c&&!["Cancelled","Reversed"].includes(r.status));
  const monday=addDays(today,-(new Date(today+"T00:00:00Z").getUTCDay()+6)%7);
  const last=live("Weekly").map(r=>span(r).to).sort().at(-1);
  const [cycle,choose]=useState<Cycle>("Monthly"),[period,setPeriod]=useState(month);
  const [half,setHalf]=useState(Number(today.slice(-2))>15?"2":"1"),[start,setStart]=useState(last?addDays(last,1):monday);
  const first=cycle==="Weekly"?start:period+(cycle==="Twice"&&half==="2"?"-16":"-01");
  const {from,to}=span({cycle,month:period,start:first,day:""});
  const day=cycle==="Monthly"?period===month?today:first:to;
  return <form onSubmit={e=>{e.preventDefault();create(formValues(e.currentTarget));}}>
    <div className="iv-bar"><h2>New pay run</h2><button type="button" onClick={cancel}>Cancel</button><button className="iv-primary">Create draft</button></div>
    <fieldset><legend>General</legend>
      <label>Pay cycle<select name="cycle" value={cycle} onChange={e=>choose(e.target.value as Cycle)}>
        {Object.entries(cycles).map(([v,caption])=><option key={v} value={v}>{caption}</option>)}</select></label>
      {cycle==="Weekly"?<label>First day of the week<input name="start" type="date" required value={start} onChange={e=>{if(e.target.value)setStart(e.target.value);}}/></label>:
        <label>Payroll month<input name="month" type="month" required value={period} onChange={e=>{if(e.target.value)setPeriod(e.target.value);}}/></label>}
      {cycle==="Twice"&&<label>Half<select name="half" value={half} onChange={e=>setHalf(e.target.value)}>
        <option value="1">First half · 1st to 15th</option><option value="2">Second half · 16th to month end</option></select></label>}
      <label>Pay date<input name="day" type="date" required key={cycle+first} defaultValue={day}/></label></fieldset>
    <p>Pays for {from} to {to}. Only staff on this pay cycle are included. Suspended staff are excluded.</p>
    <p>Base pay and allowances use calendar days for part periods. Recurring deductions apply in full.</p>
    <p>PAYE, NSSF and local service tax are automatic{cycle==="Monthly"?"":". They are worked out on the whole month’s pay and spread over the runs paid in that month"}. Check statutory settings and adjustments before submitting.</p>
  </form>;
}

export function Statutory({profile,prepare}:{profile?:Profile;prepare:boolean}){
  const policy=profile?.policy??defaults;
  return <fieldset disabled={!prepare}><legend>Uganda statutory settings</legend>
    <label>PAYE basis<select name="tax" defaultValue={policy.tax}><option>Resident</option>
      <option value="Nonresident">Non-resident</option><option value="Secondary">Multiple employment · 30%</option></select></label>
    <label>NSSF coverage<select name="nssf" defaultValue={policy.nssf?"Covered":"Exempt"}>
      <option value="Covered">Covered · 5% + 10%</option><option>Exempt</option></select></label>
    <label>Local service tax basis<select name="lst" defaultValue={policy.lst}>
      <option value="Net">After PAYE</option><option value="Gross">Gross</option><option>Exempt</option></select></label>
    <label>Annual LST assessment (optional)<input type="number" name="assessment" min="0" max="100000" step="4" placeholder="Automatic" defaultValue={policy.assessment}/></label>
    <p>Confirm NSSF coverage and your council’s assessment. The first posted July–October assessment sets the annual amount for that collection period.</p>
  </fieldset>;
}

export function Calculations({lines}:{lines:PayLine[]}){
  return <details><summary>Uganda deductions and adjustments</summary>
    <p>PAYE uses the pay month and taxable wages after LST. NSSF uses gross wages. LST is collected in four instalments from July to October. When staff are paid more than once a month, each run brings the month’s deductions up to date, so PAYE can be lower or negative in a later run. Check each employee’s coverage and any council assessment in Employee pay.</p>
    <Grid name="Calculation details" head={["Employee","PAYE basis","Schedule","Unpaid days","Unpaid amount","OT hours","Attendance pay","Gross","Annual LST","LST","Taxable","PAYE","Employee NSSF","Employer NSSF","Loans","Net pay"]}
      rows={lines.map(l=>{const c=l.calc;return [l.name,c?.policy.tax??"Manual",c?.rules??"Legacy",c?.unpaidDays??0,num(c?.unpaid??0),c?.hours??0,
        num(c?.timePay??0),num(amounts(l).gross),num(c?.assessment??0),num(l.local),c?num(c.taxable):"—",num(l.paye),num(l.social),num(l.employer),num(c?.loan??0),num(amounts(l).net)];})}/>
  </details>;
}

export function Sources({data,loan,prepare,save,reset}:{reset:()=>void;data:Data;loan:boolean;prepare:boolean;save:(a:string,b:Body)=>Promise<void>}){
  const [month,setMonth]=useState(kampalaToday().slice(0,7)),[editing,edit]=useState(false),[code,choose]=useState("");
  const [upload,setFile]=useState<Record<string,string>[]>([]),[error,warn]=useState("");

  const type=loan?"Loan":"Attendance",header=["no","reference","hours","rate","unpaidDays"];
  const sources=data.sources.filter(s=>s.kind===type);
  const picked=sources.find(s=>s.id===code);
  const name=(id:string)=>data.staff.find(e=>e.id===id)?.name??"";
  const posted=(id:string)=>data.runs.filter(r=>r.status==="Posted"&&r.lines.some(l=>l.calc?.instalments.some(i=>i.id===id))).reverse();
  const decision=(s:typeof sources[number])=>s.status!=="Pending"||prepare?badge(s.status):
    <><button className="iv-link" onClick={()=>void save("Accept source",{source:s.id})}>Approve</button> · <button className="iv-link" onClick={()=>void save("Reject source",{source:s.id})}>Reject</button></>;
  if(picked&&"principal" in picked.details){
    const {principal,months}=picked.details,paid=[...new Map(posted(picked.id).map(r=>[r.month,[] as string[]]))];
    for(const [month,nos] of paid)nos.push(...posted(picked.id).filter(r=>r.month===month).map(r=>r.no));
    let balance=principal;
    return <><button className="iv-link" onClick={()=>choose("")}>Back to loans</button>
      <h2>{name(picked.employee)} · {picked.reference}</h2>
      <p>Principal UGX {num(principal)} · {months} months · {picked.status}</p>
      <Grid name="Loan schedule" head={["Due","Instalment","Scheduled balance","Recovered in"]} rows={schedule(picked.month,principal,months).map((p,i)=>{
        balance-=p.amount;return [p.month,num(p.amount),num(balance),paid[i]?.[1].join(", ")??"—"];
      })}/></>;
  }
  return <>
    <div className="iv-bar"><h2>{loan?"Employee loans":"Monthly pay adjustments"}</h2>
      {prepare&&<button className="iv-primary" onClick={()=>{reset();edit(!editing);setFile([]);warn("");}}>{editing?"Cancel":loan?"New loan":"Add adjustment"}</button>}
      {prepare&&!loan&&<button onClick={()=>download("attendance",[header,...data.staff.filter(e=>e.status==="active").map(e=>[e.no,"",0,0,0])])}>CSV template</button>}
    </div>
    <p>{loan?"Schedule principal repayments for existing loans recorded in account 1450. Only posted payroll reduces the balance.":"Enter payroll adjustments separately for each employee and month. Staff paid more than once a month can have one waiting at a time, and it goes in their next run. Approved hours replace manual overtime. Unpaid days reduce base pay at the calendar-day rate."} Recalculate open drafts after approval.</p>
    {editing&&<form onSubmit={async e=>{
      e.preventDefault();const f=formValues(e.currentTarget);
      await save(type,loan?{...f,month}:{month,rows:upload.length?upload:[f]});
    }}>
      <fieldset><legend>{loan?"Loan terms":"Time register"}</legend>
        <label>{loan?"First deduction":"Month"}<input type="month" required value={month} onChange={e=>setMonth(e.target.value)}/></label>
        {!loan&&<label>Import adjustments CSV<input type="file" accept=".csv" onChange={async e=>{
          const file=e.target.files?.[0];setFile([]);warn("");if(!file)return;
          if(file.size>1000000){warn("Select a CSV under 1 MB.");return;}
          const csv=Papa.parse<Record<string,string>>(await file.text(),{header:true,skipEmptyLines:"greedy"});
          if(csv.errors.length||csv.meta.fields?.join()!==header.join()||!csv.data.length)warn("Use the attendance CSV template.");
          else setFile(csv.data);
        }}/></label>}
        {!upload.length&&<>
          <label>Employee<select name="no" required defaultValue=""><option value="">Select employee</option>{data.staff.map(e=><option key={e.id} value={e.no}>{e.no} · {e.name}</option>)}</select></label>
          <label>Reference<input name="reference" maxLength={64} required/></label>
          {loan?<><label>Principal (UGX)<input type="number" name="principal" min="1" required/></label>
            <label>Months<input type="number" name="months" min="1" max="120" defaultValue="12" required/></label></>:
            <><label>Overtime hours<input type="number" name="hours" min="0" step=".01" defaultValue="0" required/></label>
              <label>Hourly rate (UGX)<input type="number" name="rate" min="0" defaultValue="0" required/></label>
              <label>Unpaid days<input type="number" name="unpaidDays" min="0" max="31" defaultValue="0" required/></label></>}
        </>}
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      {!!upload.length&&<Grid name="Attendance preview" head={header} rows={upload.map(r=>header.map(k=>r[k]))}/>}
      <button className="iv-primary" disabled={!!error}>Send for approval</button>
    </form>}
    <Grid name={type+" register"} head={loan?["Reference","Employee","First month","Last scheduled","Principal","Balance","Review"]:["Month","Employee","Reference","OT hours","Rate","Unpaid days","Review"]}
      rows={sources.map(s=>{
        const d=s.details;
        if("principal" in d){
          const recovered=posted(s.id).reduce((n,r)=>n+(r.lines.flatMap(l=>l.calc?.instalments??[]).find(i=>i.id===s.id)?.amount??0),0);
          return [<button className="iv-link" onClick={()=>choose(s.id)}>{s.reference}</button>,name(s.employee),s.month,addMonths(s.month,d.months-1),num(d.principal),num(d.principal-recovered),decision(s)];
        }
        return [s.month,name(s.employee),s.reference,d.hours,num(d.rate),d.unpaidDays,decision(s)];
      })}/>
  </>;
}

export function Payments({rows,pay}:{rows:Batch[];pay:(body:Body)=>void}){
  const [id,open]=useState(""),[employee,choose]=useState("");
  const r=rows.find(b=>b.id===id);
  const file=useMutation({mutationFn:(body:Body)=>request<{no:string;rows:string[][]}>("/api/payroll/bank",{method:"POST",body:JSON.stringify(body)}),
    gcTime:0,onSuccess:data=>download(data.no+"-bank",[["Employee","Name","Bank","Account","Amount","Currency","Reference"],...data.rows])});
  if(!r)return <Grid name="Payroll payments" head={["Run","Pay date","Staff","Net pay","Paid","Outstanding","Status"]} empty="No payroll batches posted to Finance."
    rows={rows.map(b=>[<button className="iv-link" onClick={()=>{open(b.id);choose("");file.reset();}}>{b.no}</button>,b.day,b.staff,num(b.net),num(b.paid),num(b.net-b.paid),b.net===b.paid?"Paid":b.paid?"Part paid":"Unpaid"])}/>;
  const due=r.recipients?.filter(l=>l.remaining>0)??[],person=due.find(l=>l.no===employee);
  return <>
    <div className="iv-bar"><button className="iv-link" onClick={()=>open("")}>Back to batches</button><h2>{r.no} · UGX {num(r.net-r.paid)} outstanding</h2>
      {!!due.length&&<button disabled={file.isPending} onClick={()=>file.mutate({id,revision:r.revision})}>Download bank CSV</button>}</div>
    {file.error&&<p role="alert">{file.error.message}</p>}
    {!!due.length&&<>
      <p>CSV includes all outstanding balances. Import account numbers as text. Confirm bank format and recipient details before uploading.</p>
      <form className="iv-bar" key={r.revision} onSubmit={e=>{
        e.preventDefault();const f=formValues(e.currentTarget);
        if(confirm("Record this completed bank transfer?"))pay({action:"Pay",id,revision:r.revision,reference:f.reference,...person?{no:person.no,amount:f.amount}:{}});
      }}>
        <label>Payee<select value={person?.no??""} onChange={e=>choose(e.target.value)}><option value="">All remaining balances</option>{due.map(p=>
          <option key={p.no} value={p.no}>{p.no} · {p.name}</option>)}</select></label>
        <label>Amount (UGX)<input key={person?.no} type="number" name="amount" required min="1" max={person?.remaining} readOnly={!person} defaultValue={person?.remaining??r.net-r.paid}/></label>
        <label>Bank reference<input required name="reference" maxLength={100}/></label>
        <button className="iv-primary">Record payment</button>
      </form>
      <Grid name="Outstanding payees" head={["No.","Employee","Bank","Account","Outstanding"]} rows={due.map(p=>[p.no,p.name,p.bank,p.ending?"•••• "+p.ending:"Missing",num(p.remaining)])}/>
    </>}
    <h3>Payment history</h3>
    <Grid name="Payment history" head={["Date","Reference","Journal","Amount"]} rows={r.history.map(p=>[p.day,p.ref,p.journal,num(p.amount)])} empty={r.payment||"No payments recorded."}/>
  </>;
}
