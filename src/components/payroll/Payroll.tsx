"use client";
import {useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Calculations,Payments,Sources,Statutory} from "./Processing";
import {inputKeys} from "@/shared/uganda";
import Papa from "papaparse";
import {Add20Regular,ArrowLeft20Regular,ArrowClockwise20Regular,ArrowDownload20Regular} from "@fluentui/react-icons";
import {ActionBar} from "../ActionBar";
import {useUser} from "../AppShell";
import {useCardGuard,canLeaveCard} from "../cardGuard";
import {request} from "@/lib/api";
import {Grid,download,formValues,num,badge,search} from "../inventory/common";
import {kampalaToday} from "@/shared/validate";
import {amounts,components,issue,totals,type PayLine,type Run,type Inputs} from "@/shared/payroll";
import type {readPayroll,batches,slips} from "@/server/payroll";
import "../inventory/inventory.css";
import "./payroll.css";

type Data=Awaited<ReturnType<typeof readPayroll>>;
type Body=Record<string,unknown>;
const send=(body:Body)=>request<{id:string}>("/api/payroll",{method:"POST",body:JSON.stringify(body)});
const tabs={runs:"Pay runs",profiles:"Employee pay",inputs:"Inputs",attendance:"Time adjustments",loans:"Loans",reports:"Reports"};
const keys=Object.keys(components) as (keyof Inputs)[];
const status=(r:Run)=>badge(r.status,r.status==="Posted"?"green":r.status==="Pending approval"?"gold":"");
const summary=(r:Run)=>{
  const t=totals(r.lines);
  return <p className="py-summary">Full run · {r.lines.length} staff · Gross {num(t.gross)} · Deductions {num(t.deductions)} · <strong>Net pay UGX {num(t.net)}</strong> · Employer cost {num(t.cost)}</p>;
};
function useBooks(){
  const u=useUser(),client=useQueryClient();
  const key=["payroll",u.tenantId,u.id,u.moduleRevision];
  const mutation=useMutation({mutationFn:send,onSuccess:async()=>{
    await Promise.all([["payroll"],["finance"],["list","changeLog"]].map(queryKey=>client.invalidateQueries({queryKey})));
  }});
  return {u,key,mutation};
}
export function Personal({payment=false}:{payment?:boolean}){
  const {key,u,mutation}=useBooks();
  const mine=useQuery({queryKey:[...key,"mine"],enabled:!payment,gcTime:0,queryFn:()=>request<Awaited<ReturnType<typeof slips>>>("/api/payroll?view=mine")});
  const list=useQuery({queryKey:[...key,"payments"],enabled:payment,gcTime:0,queryFn:()=>request<Awaited<ReturnType<typeof batches>>>("/api/payroll?view=payments")});
  if(!payment)return <div className="iv py"><h1>My payslips</h1><p>{u.fullName} · {u.tenantName} · UGX</p>
    {mine.error?<p role="alert">{mine.error.message}</p>:<Grid name="My payslips" head={["Month","Payslip","Net pay","Gross","Deductions","Pay date"]} empty={mine.isLoading?"Loading…":"Your payslips appear here after posting."}
      rows={(mine.data??[]).map(s=>[s.month,
        <a href={"/api/payroll/slip?no="+encodeURIComponent(s.no)} download>Download PDF</a>,num(s.amounts.net),num(s.amounts.gross),num(s.amounts.deductions),s.day])}/>}</div>;
  return <div inert={mutation.isPending}><h2>Payroll payments</h2>
    <p>Record completed transfers from 1010 Bank. This does not send money.</p>
    {(list.error||mutation.error)&&<p role="alert">{(list.error||mutation.error)?.message}</p>}
    <Payments rows={list.data??[]} pay={body=>mutation.mutate(body)}/>
  </div>;
}

export function Payroll(){
  const {u,key,mutation}=useBooks(),router=useRouter(),params=useSearchParams();
  const {data,error,refetch}=useQuery({queryKey:[...key,"runs"],queryFn:()=>request<Data>("/api/payroll"),gcTime:0,refetchOnWindowFocus:false});
  const tab=params.get("view")||"runs",view=Object.hasOwn(tabs,tab)?tab:"runs";
  const [q,query]=useState(params.get("status")??""),[only,filter]=useState(false),[message,notice]=useState("");
  const [dirty,edit]=useState(false),[selected,choose]=useState(""),[upload,stage]=useState<Body[]>([]);
  useCardGuard(dirty||!!upload.length);
  const today=kampalaToday(),[month,period]=useState(today.slice(0,7));
  if(error)return <p role="alert" className="iv">{error.message}</p>;
  if(!data)return <p className="iv">Loading payroll…</p>;
  const prepare=u.payrollRole==="prepare",id=params.get("id"),creating=id==="new"&&prepare;
  const run=data.runs.find(r=>r.id===id)??(!id&&(view==="reports"||view==="inputs")?data.runs.find(r=>view==="inputs"?r.status==="Draft":r.status==="Posted")??data.runs[0]:undefined);
  const missingBank=run?.lines.filter(l=>amounts(l).net>0&&!data.staff.find(e=>e.id===l.employee)?.bankReady)??[];
  const draft=run?.status==="Draft",pending=run?.status==="Pending approval",approved=run?.status==="Approved";
  const line=run?.lines.find(l=>l.no===selected);
  const employee=data.staff.find(e=>e.id===selected);
  const profile=data.profiles.find(p=>p.employee===selected&&p.month===month);
  const effective=data.profiles.find(p=>p.employee===selected&&p.month<=month);
  const visible=data.staff.filter(e=>search(q,e.no,e.name,e.department));
  const prior=data.runs.find(r=>r.status==="Posted"&&r.month<(run?.month??""));
  const exceptions=run?.lines.filter(issue)??[];
  const lines=run?.lines.filter(l=>search(q,l.name,l.no,l.department)&&(!only||issue(l)))??[];
  const navigation=(next:string,record?:string,force=false)=>{
    if(!force&&(dirty||upload.length)&&!canLeaveCard())return;
    edit(false);choose("");stage([]);query("");filter(false);notice("");mutation.reset();
    router.push("/p/payroll?view="+next+(record?"&id="+record:""));
  };
  async function act(action:string,extra:Body={}){
    const result=await mutation.mutateAsync({action,id:run?.id,revision:run?.revision,...extra}).catch(()=>null);
    if(!result)return;
    edit(false);choose("");stage([]);
    if(action==="Create")navigation("runs",result.id,true);
    notice(({Loan:"Loan sent for review.",Attendance:"Adjustment sent for review.","Accept source":"Approved. Recalculate affected drafts.","Reject source":"Rejected.",Verify:"Payroll inputs verified.",Create:"Draft created.",Inputs:"Monthly inputs saved.",Profile:"Pay profile saved. Recalculate affected drafts.",Submit:"Sent for independent approval.",
      Approve:"Approved for posting.",Post:"Posted. Private payslips published.",Reverse:"Run reversed.",Return:"Returned to draft.",Recalculate:"Draft recalculated.",Cancel:"Draft cancelled."} as Record<string,string>)[action]);
  }
  function reason(action:string){
    const note=window.prompt(action+" "+run?.no+" · Enter a reason");
    if(note)void act(action,{note});
  }
  const template=["no",...inputKeys,"note"];
  const register=()=>download(run!.no,[["Employee","Name","Department","Base","Allowance","Time pay","Unpaid","Loan",...keys,"Recurring deduction","Gross","Deductions","Net pay","Employer cost"],
    ...lines.map(l=>[l.no,l.name,l.department,l.base,l.allowance,l.calc?.timePay??0,l.calc?.unpaid??0,l.calc?.loan??0,...keys.map(k=>l[k]),l.deduction,...Object.values(amounts(l))])]);
  const importError=upload.findIndex((row,i)=>!run?.lines.some(l=>l.no===row.no&&l.profile)||
    upload.slice(0,i).some(v=>v.no===row.no)||inputKeys.some(k=>!/^\d{1,9}$/.test(String(row[k])))||String(row.note??"").length>180);
  const inputFields=(l:PayLine)=><form onSubmit={e=>{
    e.preventDefault();void act("Inputs",{rows:[{...formValues(e.currentTarget),no:l.no}],verified:true});
  }}>
    <div className="iv-bar"><h2>{l.name} · {run?.month}</h2>
      <button type="button" onClick={()=>{if(!dirty||canLeaveCard()){choose("");edit(false);}}}>Cancel</button>
      <button className="iv-primary">Save inputs</button></div>
    <p>Base {num(l.base)} · Allowances {num(l.allowance)} · Recurring deductions {num(l.deduction)} · {l.days} of {l.monthDays} days</p>
    <Calculations lines={[l]}/><fieldset><legend>Adjustments · UGX</legend>
      {inputKeys.map(k=><label key={k}>{components[k]}<input name={k} readOnly={k==="overtime"&&!!l.calc?.attendance} defaultValue={l[k]} required type="number" min="0" max="999999999" placeholder="Enter 0 if none"/></label>)}
      <label>Note<input name="note" defaultValue={l.note} maxLength={180}/></label>
    </fieldset>
    <label className="iv-check"><input type="checkbox" required/>I checked the adjustments. Statutory deductions will recalculate on save.</label>
  </form>;
  return <div className="iv py" inert={mutation.isPending}>
    <header className="iv-header"><h1>Payroll</h1>
      {!selected&&!creating&&<ActionBar label="Payroll actions" groups={[
        [{key:"new",primary:true,caption:"New pay run",icon:<Add20Regular/>,hidden:!prepare||view!=="runs"||!!run,onClick:()=>navigation("runs","new")},
         {key:"back",icon:<ArrowLeft20Regular/>,caption:"Back to pay runs",hidden:!run||view!=="runs",onClick:()=>navigation("runs")}],
        [...Object.entries(tabs).filter(([v])=>v!==view && v!=="reports").map(([v,caption])=>({key:v,caption,menu:"Related" as const,onClick:()=>navigation(v,v==="inputs"?run?.id:undefined)})),
         {key:"export",menu:"Reports",caption:"Export register",icon:<ArrowDownload20Regular/>,hidden:!run||view!=="reports",onClick:register},
         {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,onClick:()=>void refetch()}]
      ]}/>}
    </header>
    <nav aria-label="Payroll pages">{Object.entries(tabs).map(([v,title])=><button key={v} aria-pressed={v===view}
      onClick={()=>navigation(v,v==="inputs"||v==="reports"?run?.id:undefined)}>{title}</button>)}</nav>
    {message&&<div role="status">{message}</div>}
    {mutation.error&&<div role="alert" ref={el=>{el?.scrollIntoView({block:"nearest"});}}>{mutation.error.message}</div>}
    <section className="iv-body" onChangeCapture={e=>{if(e.target instanceof Element&&e.target.closest("form"))edit(true);}}>
      {view==="attendance"||view==="loans"?<Sources reset={()=>edit(false)} key={view+data.sources.map(s=>s.id+s.status).join()} loan={view==="loans"} data={data} prepare={prepare} save={act}/>:creating?<form onSubmit={e=>{e.preventDefault();void act("Create",formValues(e.currentTarget));}}>
        <div className="iv-bar"><h2>New monthly run</h2><button type="button" onClick={()=>navigation("runs")}>Cancel</button><button className="iv-primary">Create draft</button></div>
        <fieldset><legend>General</legend><label>Payroll month<input name="month" type="month" required value={month} onChange={e=>period(e.target.value)}/></label>
          <label>Pay date<input name="day" type="date" required key={month} defaultValue={month===today.slice(0,7)?today:month+"-01"}/></label></fieldset>
        <p>Base pay and allowances use calendar days for partial months. Recurring deductions apply in full. Suspended staff are excluded.</p>
        <p>PAYE, NSSF and local service tax are automatic. Check statutory settings and adjustments before submitting.</p>
      </form>:view==="profiles"?employee?<form onSubmit={e=>{e.preventDefault();void act("Profile",{...formValues(e.currentTarget),employee:selected,revision:profile?.revision});}}>
        <div className="iv-bar"><h2>{employee.name} · {employee.no}</h2><button type="button" onClick={()=>navigation("profiles")}>Back to employees</button>
          {prepare&&<button className="iv-primary">Save profile</button>}</div>
        <label>Effective month<input type="month" required name="month" value={month} onChange={e=>period(e.target.value)}/></label>
        <fieldset key={month} disabled={!prepare}><legend>Monthly pay · UGX</legend>
          <label>Base pay<input name="base" type="number" required min="1" defaultValue={effective?.base}/></label>
          <label>Allowances<input name="allowance" type="number" required min="0" defaultValue={effective?.allowance??0}/></label>
          <label>Recurring deductions<input name="deduction" type="number" required min="0" defaultValue={effective?.deduction??0}/></label>
        </fieldset>
        <Statutory key={"policy"+month} profile={effective} prepare={prepare}/>
        <Grid name="Pay history" head={["Effective","Base pay","Allowances","Deductions"]} rows={data.profiles.filter(p=>p.employee===selected).map(p=>[
          <button type="button" className="iv-link" onClick={()=>period(p.month)}>{p.month}</button>,num(p.base),num(p.allowance),num(p.deduction)])}/>
      </form>:<>
        <div className="iv-bar"><input placeholder="Search employees…" value={q} onChange={e=>query(e.target.value)}/><label>As of<input type="month" value={month} onChange={e=>period(e.target.value)}/></label></div>
        <Grid name="Employee pay" head={["No.","Employee","Department","Status","Effective","Base pay","Allowances","Deductions"]} rows={visible.map(e=>{
          const p=data.profiles.find(p=>p.employee===e.id&&p.month<=month);
          return [<button className="iv-link" onClick={()=>{choose(e.id);notice("");}}>{e.no}</button>,e.name,e.department,e.status,p?.month??"Not set",p?num(p.base):"",p?num(p.allowance):"",p?num(p.deduction):""];
        })}/>
      </>:!run?<><div className="iv-bar"><input type="search" placeholder="Search pay runs…" value={q} onChange={e=>query(e.target.value)}/>
          {q&&<button onClick={()=>query("")}>Clear filter</button>}</div>
        {!data.runs.length&&<p>{prepare?"Check Employee pay, then choose New pay run. You can enter monthly inputs individually or import a CSV.":"Submitted pay runs will appear here for independent review."}</p>}
        <Grid name="Pay runs" head={["Run no.","Pay date","Status","Staff","Gross","Net pay","Next step"]} empty={data.runs.length?"No matching runs.":"No pay runs yet."}
          rows={data.runs.filter(r=>search(q,r.no,r.status,r.day)).map(r=>[<button className="iv-link" onClick={()=>navigation("runs",r.id)}>{r.no}</button>,r.day,status(r),r.lines.length,
            num(totals(r.lines).gross),num(totals(r.lines).net),r.status==="Draft"?"Review inputs":r.status==="Pending approval"?"Second officer":r.status==="Approved"?"Post payroll":r.payment?"Paid":r.settlements.length?"Part paid":r.journal&&r.status==="Posted"?"Finance payment":"—"])}/>
      </>:line&&draft&&prepare?inputFields(line):<>
        <div className="iv-bar">
          {view==="runs"?<h2>{run.no} {status(run)}</h2>:<label>Pay run<select value={run.id} onChange={e=>navigation(view,e.target.value)}>{data.runs.map(r=><option value={r.id} key={r.id}>{r.no} · {r.status}</option>)}</select></label>}
          {view==="runs"&&prepare&&draft&&<>
            <button onClick={()=>reason("Cancel")}>Cancel run</button>
            <button onClick={()=>void act("Recalculate")}>Recalculate</button>
            {!!exceptions.length&&<button onClick={()=>{if(confirm("Confirm pay settings, statutory coverage and inputs for all "+run.lines.length+" staff?"))void act("Verify");}}>Verify all lines</button>}
            <button className="iv-primary" disabled={!!exceptions.length} onClick={()=>void act("Submit")}>Submit for approval</button></>}
          {view==="runs"&&!prepare&&(pending||approved)&&<button onClick={()=>reason("Return")}>Return to draft</button>}
          {view==="runs"&&!prepare&&pending&&<button className="iv-primary" onClick={()=>void act("Approve")}>Approve payroll</button>}
          {view==="runs"&&prepare&&approved&&<button className="iv-primary" onClick={()=>{if(confirm("Post "+run.no+" and publish payslips?"))void act("Post");}}>Post payroll</button>}
          {view==="runs"&&prepare&&run.status==="Posted"&&!run.settlements.length&&(!run.payment||run.payment==="No net payment")&&<button onClick={()=>reason("Reverse")}>Reverse run</button>}
        </div>
        {run.history.at(-1)?.action==="Return"&&<div className="iv-confirm">Returned for correction · {run.history.at(-1)?.note}</div>}
        <p>Pay date {run.day} · {run.journal?"Journal "+run.journal:u.modules.includes("finance")&&run.status!=="Posted"?"Summary journal on posting":"Payroll ledger only"} {run.payment?" · Payment "+run.payment:run.settlements.length?" · Part paid":""}</p>
        {view==="runs"&&(draft||approved||pending)&&!!missingBank.length&&<p className="iv-confirm">Bank CSV needs bank and account details on the Employee Card before submission for {missingBank.map(l=>l.no).join(", ")}.</p>}
        {view==="inputs"&&draft&&prepare&&<>
          <p>PAYE, NSSF, LST and loan deductions are automatic. Import adjustments only. Leave overtime at zero when using approved time adjustments.</p>
          <div className="iv-bar"><button onClick={()=>navigation("runs",run.id)}>Review pay run</button>
          <button onClick={()=>download("payroll-inputs",[template,...run.lines.map(l=>[l.no,...inputKeys.map(k=>l[k]),l.note])])}>Download template</button>
            <label>Import CSV<input type="file" accept=".csv" onChange={async e=>{
              const f=e.target.files?.[0];e.target.value="";if(!f)return;
              stage([]);
              if(f.size>1000000){notice("Select a CSV under 1 MB.");return;}
              const csv=Papa.parse<Record<string,string>>(await f.text(),{header:true,skipEmptyLines:"greedy"});
              if(csv.errors.length||csv.meta.fields?.join()!==template.join()||!csv.data.length){notice("Use the payroll inputs template.");return;}
              if(csv.data.length>run.lines.length){notice("More input rows than employees. Check the file.");return;}
              stage(csv.data);notice("");
            }}/></label>
            {!!upload.length&&<button onClick={()=>stage([])}>Discard import</button>}
            {!!upload.length&&<button disabled={importError>=0} className="iv-primary" onClick={()=>{if(confirm("Apply the adjustments and recalculate deductions for "+upload.length+" employees?"))void act("Inputs",{rows:upload,verified:true});}}>Apply {upload.length} rows</button>}
          </div>
          {importError>=0&&<p role="alert">Check CSV row {importError+2}. Use unique employee numbers with profiles, whole UGX amounts in every amount column and notes up to 180 characters.</p>}
          {!!upload.length&&<><h3>Import preview</h3><Grid name="Import preview" head={["No.",...inputKeys.map(k=>components[k]),"Note"]} rows={upload.map(row=>template.map(k=>String(row[k]??"")))}/></>}
        </>}
        {draft&&<p>{exceptions.length} of {run.lines.length} lines need review. {prepare&&<button className="iv-link" onClick={()=>navigation("inputs",run.id)}>Open inputs</button>}</p>}
        <div className="iv-bar"><input type="search" placeholder="Name or department…" value={q} onChange={e=>query(e.target.value)}/>
          {draft&&<label className="iv-check"><input type="checkbox" checked={only} onChange={e=>filter(e.target.checked)}/>Exceptions only</label>}</div>
        <Grid name="Payroll lines" head={["Employee","Name","Review","Department","Base pay","Allowances","Gross","Deductions","Net pay","Net change"]} rows={lines.map(l=>{
          const before=prior?.lines.find(p=>p.employee===l.employee),a=amounts(l);
          return [prepare&&draft&&!upload.length?<button className="iv-link" onClick={()=>{notice("");if(!l.profile){navigation("profiles");period(run.month);choose(l.employee);}else choose(l.no);}}>{l.no}</button>:l.no,l.name,
            issue(l)||"Checked",l.department,num(l.base),num(l.allowance+l.extra+l.overtime+(l.calc?.timePay??0)),num(a.gross),num(a.deductions),num(a.net),before?num(a.net-amounts(before).net):"New"];
        })}/>
        {summary(run)}
        <Calculations lines={lines}/>
        <details open={view==="reports"}><summary>Pay components and employer costs</summary>
          <Grid name="Pay components" head={["Employee","Recurring deductions","Loans",...Object.values(components),"Employer cost","Note"]} rows={lines.map(l=>[l.name,num(l.deduction),num(l.calc?.loan??0),...keys.map(k=>num(l[k])),num(amounts(l).cost),l.note])}/>
        </details>
        <details><summary>Approval history</summary>
          <Grid name="Approval history" head={["Date","Action","Officer","Note"]} rows={run.history.map(h=>[h.at.slice(0,16).replace("T"," ")+" UTC",h.action,h.name,h.note])}/>
        </details>
      </>}
    </section>
  </div>;
}
