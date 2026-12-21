"use client";
import {useState} from "react";
import {useSearchParams} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import Papa from "papaparse";
import {Add20Regular,ArrowClockwise20Regular,ArrowLeft20Regular,ArrowUpload20Regular,ArrowDownload20Regular,Clock20Regular,Print20Regular} from "@fluentui/react-icons";
import {ActionBar} from "./ActionBar";
import {useUser} from "./AppShell";
import {useCardGuard,canLeaveCard} from "./cardGuard";
import {request} from "@/lib/api";
import {Grid,download,formValues,badge} from "./inventory/common";
import {approvedLeave,balance,register,leaveDays,types,hours,range,type Entry} from "@/shared/time";
import type {readTime} from "@/server/time";
import "./inventory/inventory.css";
import "./time.css";

type Data=Awaited<ReturnType<typeof readTime>>;
type Body=Record<string,unknown>;
const title:Record<string,string>={attendance:"Attendance",leave:"Leave",roster:"Duty roster"};
const columns=["no","day","startTime","finish"];
const span=(r?:Entry)=>r?r.day+" · "+r.details.startTime+"–"+r.details.finish:"—";
const active=["Pending","HR","Department","Requested"];
const plus=(d:string,n:number)=>new Date(Date.parse(d)+86400000*n).toISOString().slice(0,10);
export function Time({page}:{page:string}){
  const u=useUser(),params=useSearchParams(),mine=params.get("scope")==="me"||u.role==="staff";
  const result=useQuery({queryKey:["time",u.tenantId,u.id,u.moduleRevision],queryFn:()=>request<Data>("/api/time"),gcTime:0,refetchOnWindowFocus:false});
  if(result.error)return <p className="iv" role="alert">{result.error.message}</p>;
  return result.data?<Book key={page+mine+params.get("review")} data={result.data} mine={mine} page={page}/>:<p className="iv">Loading…</p>;
}
function Book({data,page,mine}:{data:Data;page:string;mine:boolean}){
  const user=useUser();
  const {rows,team,me,today,now}=data,hr=data.hr&&!mine,manager=(hr||data.head)&&!mine;
  const client=useQueryClient();
  const leave=page==="leave",roster=page==="roster",attendance=page==="attendance";
  const tabs=leave?["Requests","Balances","Ledger","Calendar",...hr?["Policies","Holidays"]:[]]:roster?["Shifts","Swaps","Schedule"]:["Daily register","Corrections","Timesheets"];
  const review=useSearchParams().get("review")??"";
  const [tab,set]=useState(tabs.includes(review)?review:tabs[0]),[form,show]=useState(""),[selected,pick]=useState("");
  const [day,date]=useState(today),[end,until]=useState(today),[year,annual]=useState(today.slice(0,4));
  const [employee,choose]=useState(me?.id??""),[label,type]=useState("Annual"),[q,search]=useState(""),[filter,limit]=useState(!!review);
  const [notice,tell]=useState(""),[upload,file]=useState<Body[]>([]),[dirty,mark]=useState(false);
  useCardGuard(dirty);
  const refresh=()=>Promise.all(["time","list"].map(k=>client.invalidateQueries({queryKey:[k]})));
  const post=useMutation({mutationFn:(body:Body)=>request("/api/time",{method:"POST",body:JSON.stringify(body)}),
    onSuccess:async(_,b)=>{await refresh();reset();if(b.action==="Import")set("Corrections");tell(b.action==="Import"?"Punches sent for independent review.":String(b.action)+" saved.");}});
  function reset(){
    mark(false);show("");pick("");file([]);tell("");post.reset();
  }
  function open(f="",id=""){
    if(dirty&&!canLeaveCard())return;
    reset();show(f);pick(id);until(day);choose(me?.id??team[0]?.id??"");type("Annual");
  }
  const person=(id?:string|null)=>team.find(e=>e.id===id);
  const name=(id?:string|null)=>person(id)?.name??"—";
  const matches=(id:string|null)=>!!id&&(!mine||id===me?.id)&&[name(id),person(id)?.department,person(id)?.no].join(" ").toLowerCase().includes(q.toLowerCase());
  const staff=team.filter(e=>matches(e.id)&&e.status==="active");
  const kind=leave?"Leave":roster?tab==="Swaps"?"Swap":"Shift":"Correction";
  const entries=rows.filter(r=>r.kind===kind&&(matches(r.employee)||kind==="Swap"&&r.details.cover===me?.id)&&(!filter||active.includes(r.status)));
  const record=rows.find(r=>r.id===selected);
  const first=rows.find(r=>r.kind==="Punch"&&r.employee===me?.id&&!r.details.finish);
  const clock=first?"Clock out":"Clock in";
  const list=types(rows,form==="Leave"?day.slice(0,4):year),policy=list.find(p=>p.label===label);
  const days=leaveDays(rows,employee,day,end,policy?.basis??"Weekdays");
  const years=<label>Year<input type="number" min="2000" max="2099" value={year} onChange={e=>annual(e.target.value)}/></label>;
  const dateField=<label>{form==="Leave"||form==="Shift"?"From":"Date"}<input type="date" required value={day} onChange={e=>{if(e.target.value){date(e.target.value);until(e.target.value);}}}/></label>;
  const grid=(head:string[],values:(string|number)[][],message?:string)=><>
    <div className="iv-bar time-export"><h2>{tab}</h2>
      <ActionBar label="Report actions" groups={[[{key:"export",caption:"Export CSV",icon:<ArrowDownload20Regular/>,onClick:()=>download(page+"-"+tab,[head,...values])}]]}/></div>
    <Grid name={tab} head={head} rows={values} empty={message}/></>;
  const daily=(d:string)=>staff.filter(e=>(!e.start||e.start<=d)&&(!e.end||e.end>=d)).map(e=>{
    const t=register(rows,e.id,d,today,now);
    return [d,e.name,e.department,t.shift?t.shift.startTime+"–"+t.shift.finish:"—",t.status,t.punch?.startTime??"—",t.punch?.finish??"—",t.late,hours(t.worked),hours(t.extra)];
  });
  const registerHead=["Date","Employee","Department","Shift","Status","In","Out","Late (min)","Hours","Extra hours"];
  const link=(r:Entry,text:string)=><button className="iv-link" onClick={()=>open("",r.id)}>{text}</button>;
  const selectType=<label>Leave type<select name="label" value={label} onChange={e=>type(e.target.value)}>{list.map(p=><option key={p.label}>{p.label}</option>)}</select></label>;
  const personOptions=team.filter(e=>e.status==="active").map(e=><option key={e.id} value={e.id}>{e.no} · {e.name}</option>);
  function action(a:string,r:Entry,extra:Body={}){
    const reason=["Reject","Cancel","Return"].includes(a)?prompt(a+" · Enter reason"):"";
    if(reason===null||["Reject","Cancel","Return"].includes(a)&&!reason.trim())return;
    post.mutate({action:a,id:r.id,revision:r.revision,reason,...extra});
  }
  const conflicts=(r:Entry)=>r.kind==="Correction"&&r.status==="Pending"&&!!r.employee&&!!approvedLeave(rows,r.employee,r.day);
  function card(r:Entry){
    const d=r.details,own=r.employee===me?.id,author=r.actor==="me",shift=r.kind==="Shift",swap=r.kind==="Swap";
    const canReview=manager&&(r.status!=="Department"||user.role!=="hr")&&!author&&d.first!=="me"&&(shift?hr:!own&&d.cover!==me?.id&&d.first!=="me"&&(r.status!=="HR"||hr));
    const button=(a:string)=><button className={["Approve","Publish","Submit","Accept"].includes(a)?"iv-primary":""} onClick={()=>action(a,r)}>{a}</button>;
    const counterpart=rows.find(x=>x.id===d.other);
    return <>
      <div className="iv-bar"><h2>{name(r.employee)} · {r.kind} {badge(r.status)}</h2>
        {canReview&&["Department","HR","Pending"].includes(r.status)&&<>{!conflicts(r)&&button("Approve")}{button(shift?"Return":"Reject")}</>}
        {manager&&shift&&r.status==="Returned"&&button("Resubmit")}
        {manager&&shift&&r.status==="Draft"&&button("Submit")}
        {manager&&shift&&r.status==="Cleared"&&button("Publish")}
        {swap&&d.cover===me?.id&&r.status==="Requested"&&<>{button("Accept")}{button("Decline")}</>}
        {(own&&!shift||author||hr)&&[...active,"Draft","Returned"].includes(r.status)&&button("Withdraw")}
        {hr&&(shift&&r.status==="Published"||r.kind==="Leave"&&r.status==="Approved")&&button("Cancel")}
      </div>
      <p>{d.label} · {d.finish?span(r):r.day}{d.end&&" to "+d.end}{d.units&&" · "+d.units+" days · "+(d.paid?"Paid":"Unpaid")}{d.cover&&(swap?" · Swap with ":" · Cover by ")+name(d.cover)} {swap&&span(counterpart)}</p>
      {conflicts(r)&&<p className="iv-confirm">Approved leave covers this date. Reject the punch if it is incorrect. If the employee worked, HR can cancel the leave before you approve the punch.</p>}
      {d.note&&<p>{d.note}</p>}
      {d.days&&<details><summary>Dates charged</summary><p>{d.days.join(" · ")}</p></details>}
      {shift&&own&&r.status==="Published"&&r.day>=today&&<form className="iv-bar" onSubmit={e=>{e.preventDefault();action("Swap",r,formValues(e.currentTarget));}}>
        <label>Exchange with<select name="other" required><option value="">Select published shift</option>{rows.filter(x=>x.kind==="Shift"&&x.employee!==r.employee&&x.status==="Published"&&x.day>=today&&person(x.employee)?.department===me?.department).map(x=><option key={x.id} value={x.id}>{name(x.employee)} · {span(x)}</option>)}</select></label>
        <button>Request swap</button></form>}
      <h3>Approval history</h3>
      <Grid name="History" head={["Action","Officer","Date (Kampala)","Reason"]} rows={(d.history??[]).map(h=>[h.action,h.by,new Date(Date.parse(h.at)+10800000).toISOString().slice(0,16).replace("T"," "),h.reason])}/>
    </>;
  }
  const formTitle:Record<string,string>={Leave:"Request leave",Policy:"Set policy",Allocation:"Allocate days",Shift:"New shift",Import:"Import biometric CSV",Holiday:"Add holiday",Correction:"Request correction"};
  const create=tab==="Requests"?"Leave":tab==="Balances"&&hr?"Allocation":tab==="Policies"?"Policy":tab==="Holidays"?"Holiday":tab==="Shifts"&&manager?"Shift":"";
  const browse=!form&&!record,canClock=tab==="Daily register"&&mine&&!!me;
  const month=day.slice(0,7);
  const monthDays=range(month+"-01",new Date(Date.UTC(+day.slice(0,4),+day.slice(5,7),0)).toISOString().slice(0,10));
  function editor(){
    return <form key={form} onChange={()=>mark(true)} onSubmit={e=>{
      e.preventDefault();
      post.mutate({...formValues(e.currentTarget),employee,day,end,year,action:form,rows:upload});
    }}>
      <fieldset><legend>{formTitle[form]}</legend>
        {["Allocation","Shift","Leave","Correction"].includes(form)&&<label>Employee<select required value={employee} disabled={!manager} onChange={e=>choose(e.target.value)}>
          <option value="">Select employee</option>{form==="Allocation"&&<option value="all">All active employees without an allocation</option>}{personOptions}</select></label>}
        {["Leave","Shift","Correction","Holiday"].includes(form)&&dateField}
        {["Leave","Shift"].includes(form)&&<label>Through<input type="date" min={day} required value={end} onChange={e=>until(e.target.value)}/></label>}
        {["Policy","Allocation"].includes(form)&&years}
        {["Leave","Allocation"].includes(form)&&selectType}
        {form==="Leave"&&<label>Cover (optional)<select name="cover" key={employee}><option value="">None</option>
          {team.filter(e=>e.id!==employee&&e.status==="active"&&e.department===person(employee)?.department).map(e=><option value={e.id} key={e.id}>{e.name}</option>)}</select></label>}
        {["Policy","Holiday","Shift"].includes(form)&&<label>{form==="Policy"?"Leave type":form==="Shift"?"Shift name":"Holiday name"}<input name="label" maxLength={50} required defaultValue={form==="Shift"?"Day":""} list="time-types"/></label>}
        {form==="Policy"&&<>
          <datalist id="time-types">{list.map(t=><option key={t.label}>{t.label}</option>)}</datalist>
          <label>Count<select name="basis"><option>Weekdays</option><option>Calendar</option><option>Roster</option></select></label>
          <label>Pay<select name="paid"><option>Paid</option><option>Unpaid</option></select></label>
        </>}
        {["Policy","Allocation"].includes(form)&&<label>{form==="Policy"?"Suggested annual days":"Days to add or subtract"}<input type="number" key={label+year} name="units" min={form==="Policy"?0:-366} max="366" required defaultValue={form==="Allocation"?policy?.allowance:undefined}/></label>}
        {form==="Shift"&&<label>Repeat<select name="weekdays"><option value="">Every day</option><option value="yes">Monday to Friday</option></select></label>}
        {["Shift","Correction"].includes(form)&&<>
          <label>Start<input type="time" required name="startTime" defaultValue="08:00"/></label>
          <label>Finish<input type="time" required name="finish" defaultValue="17:00"/></label></>}
        {form==="Import"?<label>Device file<input type="file" accept=".csv" required onChange={async e=>{
          const f=e.target.files?.[0];file([]);tell("");if(!f)return;
          if(f.size>1000000){tell("Choose a CSV under 1 MB.");return;}
          const csv=Papa.parse<Body>(await f.text(),{header:true,skipEmptyLines:"greedy"});
          if(csv.errors.length||csv.meta.fields?.join()!==columns.join()||csv.data.length>500)tell("Use the CSV template with up to 500 rows.");
          else file(csv.data);
        }}/></label>:<label>{["Correction","Allocation"].includes(form)?"Reason":"Note (optional)"}<input name="note" required={["Correction","Allocation"].includes(form)} maxLength={250}/></label>}
      </fieldset>
      {form==="Leave"&&policy&&<p>{policy.basis} · {days.length} days requested · {policy.paid?balance(rows,employee,day.slice(0,4),label).remaining+" available":"Unpaid"} · Department review, then HR</p>}
      {form==="Allocation"&&<p>Allocations are posted to the ledger. Enter negative days to correct a previous entry for one employee.</p>}
      {form==="Policy"&&<p>Use an existing name to revise a policy for future requests. Allocate days separately in Balances.</p>}
      {form==="Shift"&&<p>A finish before the start means an overnight shift. Draft up to 31 shifts at once.</p>}
      {form==="Import"&&<>
        <button type="button" onClick={()=>download("punches",[columns])}>CSV template</button>
        <p>One completed shift per employee per day. Use YYYY-MM-DD and 24-hour Kampala time. Imported pairs require independent approval.</p>
        <Grid name="Preview" head={[...columns,"Leave check"]} rows={upload.map(r=>[...columns.map(k=>String(r[k])),approvedLeave(rows,team.find(e=>e.no===r.no)?.id??"",String(r.day))?"Leave conflict":"—"])}/></>}
      <div className="iv-bar"><button className="iv-primary" disabled={form==="Import"&&!upload.length}>{["Import","Leave","Correction"].includes(form)?"Send for approval":form==="Shift"?"Create draft":"Post"}</button>
      <button type="button" onClick={()=>open()}>Cancel</button></div>
    </form>;
  }
  function content(){
    if(tab==="Daily register")return grid(registerHead,daily(day));
    if(tab==="Timesheets")return grid(registerHead,monthDays.flatMap(daily).filter(v=>v[4]!=="Unscheduled"));
    if(tab==="Policies")return grid(["Leave type","Counting basis","Pay","Suggested days"],list.map(t=>[t.label,t.basis,t.paid?"Paid":"Unpaid",t.allowance]));
    if(tab==="Holidays")return grid(["Date","Holiday"],rows.filter(r=>r.kind==="Holiday"&&r.day.startsWith(year)).map(r=>[r.day,r.details.label!]),"Add non-working dates for weekday policies.");
    if(tab==="Balances")return grid(["Employee","Type","Allocated","Approved","Reserved","Remaining"],staff.flatMap(e=>list.filter(t=>t.paid).map(t=>{
      const b=balance(rows,e.id,year,t.label);
      return [e.name,t.label,b.granted,b.used,b.pending,b.remaining];
    })));
    if(tab==="Ledger")return grid(["Employee","Type","Effective date","Entry","Days","Status","Note"],rows.filter(r=>matches(r.employee)&&r.day.startsWith(year)&&["Allocation","Leave"].includes(r.kind)).map(r=>[name(r.employee),r.details.label!,r.day,r.kind,r.kind==="Leave"?r.status==="Approved"?-r.details.units!:0:r.details.units!,r.status,r.details.note]));
    if(tab==="Calendar")return grid(["From","Through","Employee","Type","Days","Cover"],rows.filter(r=>r.kind==="Leave"&&matches(r.employee)&&r.status==="Approved"&&r.details.days?.some(d=>d.startsWith(month))).map(r=>[r.day,r.details.end!,name(r.employee),r.details.label!,r.details.units!,name(r.details.cover)]));
    if(tab==="Schedule"){
      const week=range(day,plus(day,6));
      return grid(["Employee",...week],staff.map(e=>[e.name,...week.map(d=>{
        const {shift,leave}=register(rows,e.id,d,today,now);
        return leave?"Leave · "+name(leave.cover):shift?shift.startTime+"–"+shift.finish:"—";
      })]));
    }
    return <Grid name={tab} head={["Employee","Department","Date",...leave?["Through","Type","Days","Cover"]:kind==="Swap"?["Swap with","Requested shift"]:["Start","Finish"],"Status","Note"]}
      empty={filter?"No pending requests.":"No entries yet."} rows={entries.slice().sort((a,b)=>b.day.localeCompare(a.day)).map(r=>{
        const d=r.details;
        return [link(r,name(r.employee)),person(r.employee)?.department,r.day,...leave?[d.end,d.label,d.units,name(d.cover)]:kind==="Swap"?[name(d.cover),span(rows.find(x=>x.id===d.other))]:[d.startTime,d.finish],badge(r.status),conflicts(r)?"Leave conflict · "+d.note:d.note];
      })}/>;
  }
  const inbox=["Requests","Shifts","Swaps","Corrections"].includes(tab);
  return <div className="iv time-book" inert={post.isPending}>
    <header className="iv-header"><h1>{mine?"My "+title[page].toLowerCase():title[page]}</h1>
      <ActionBar label="Time actions" groups={[[
        {key:"new",caption:formTitle[create],primary:true,icon:<Add20Regular/>,hidden:!browse||!create,onClick:()=>open(create)},
        {key:"clock",caption:clock,primary:true,icon:<Clock20Regular/>,hidden:!browse||!canClock,disabled:!first&&rows.some(r=>r.kind==="Punch"&&r.employee===me?.id&&r.day===today),onClick:()=>post.mutate({action:clock})},
        {key:"import",caption:formTitle.Import,primary:true,icon:<ArrowUpload20Regular/>,hidden:!browse||!attendance||!manager||tab==="Timesheets",onClick:()=>open("Import")},
        {key:"correction",caption:formTitle.Correction,icon:<Add20Regular/>,hidden:!browse||!attendance||tab==="Timesheets",onClick:()=>open("Correction")},
        {key:"back",icon:<ArrowLeft20Regular/>,caption:"Back to "+tab.toLowerCase(),hidden:!form&&!record,onClick:()=>open()},
        {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,hidden:!!form,onClick:()=>void refresh()},
        {key:"print",caption:"Print",icon:<Print20Regular/>,hidden:!!form,onClick:()=>window.print()}]]}/>
    </header>
    <nav aria-label={title[page]}>{tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>{if(!dirty||canLeaveCard()){reset();set(t);limit(false);search("");}}}>{t}</button>)}</nav>
    {notice&&<div role="status">{notice}</div>}
    {post.error&&<div role="alert">{post.error.message}</div>}
    <section className="iv-body">
      {form?editor():record?card(record):<>
        <div className="iv-bar">
          {["Schedule","Daily register"].includes(tab)&&dateField}
          {["Calendar","Timesheets"].includes(tab)&&<label>Month<input type="month" value={month} onChange={e=>{if(e.target.value)date(e.target.value+"-01")}}/></label>}
          {["Balances","Ledger","Policies","Holidays"].includes(tab)&&years}
          {manager&&!["Policies","Holidays"].includes(tab)&&<input type="search" aria-label="Filter staff" placeholder="Name or department…" value={q} onChange={e=>search(e.target.value)}/>}
          {inbox&&<button aria-pressed={filter} onClick={()=>limit(!filter)}>{filter?"Show all":"Pending only"}</button>}
        </div>
        {tab==="Daily register"&&<p>Kampala · {today} · {now} {mine&&first&&" · Clocked in "+first.day+" at "+first.details.startTime} · Expected time follows published shifts. {user.modules.includes("leave")&&"Approved leave appears on the dates charged."}</p>}
        {tab==="Shifts"&&manager&&<div className="iv-bar">
          {["Submit","Approve","Publish"].map((step,i)=>{
            const items=entries.filter(r=>r.status===["Draft","Pending","Cleared"][i]&&(i!==1||hr&&r.actor!=="me"&&r.details.first!=="me")).slice(0,100).map(({id,revision})=>({id,revision}));
            return !!items.length&&<button key={step} onClick={()=>{if(confirm(step+" "+items.length+" matching shifts across all dates?"))post.mutate({action:"Batch",step,items});}}>{step} shifts ({items.length})</button>;
          })}
        </div>}
        {tab==="Shifts"&&<p>{manager?"Submit draft shifts for independent HR or administrator review. Publish cleared shifts to make them visible to staff.":"Open a published shift to request an exchange."}</p>}
        {mine&&tab==="Requests"&&data.cover.map(c=><p key={c.employee+c.days[0]}>You cover {name(c.employee)} · {c.days.join(", ")}</p>)}
        {tab==="Requests"&&<p>Open a request to review it. The department head or administrator reviews first, then a different HR officer or administrator. Pending requests reserve paid days.</p>}
        {tab==="Balances"&&hr&&<p>Post the annual allowance for each paid type before staff submit requests. Select all unallocated staff to set up a year in one step.</p>}
        {content()}
      </>}
    </section>
  </div>;
}
