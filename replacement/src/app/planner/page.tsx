import {ExportCsv} from "../export-csv";
import Link from "next/link";
import {z} from "zod";
import {ChevronLeft,ChevronRight,Repeat2} from "lucide-react";
import {ready,requireUser} from "../../server/hr";
import {hrRole} from "../../server/duty";
import {offsetDay} from "../../server/planner";
import {editShifts,planShifts,submitRoster} from "../duty-actions";
import "./planner.css";

const weekdays=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const label=(day:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("en-GB",{...options,timeZone:"UTC"}).format(new Date(day));
type Shift={pending:boolean;published:boolean;id:string;name:string;day:string;arrival:string;departure:string;series:string|null;revision:number;grace:number};
export default async function Planner({searchParams}:{searchParams:Promise<{day?:string;view?:string;shift?:string;message?:string}>}){
 const u=await requireUser(),head=u.role==="MANAGER",hr=hrRole(u),db=await ready(),params=await searchParams;
 const parsed=z.string().date().safeParse(params.day);
 const anchor=parsed.success?parsed.data:new Date(Date.now()+10800000).toISOString().slice(0,10);
 const month=params.view==="month",daily=params.view==="day",view=month?"month":daily?"day":"week";
 const start=daily?anchor:month?anchor.slice(0,7)+"-01":offsetDay(anchor,-((new Date(anchor).getUTCDay()+6)%7));
 const next=month?offsetDay(start,32).slice(0,7)+"-01":offsetDay(start,daily?1:7);
 const previous=month?offsetDay(start,-1):offsetDay(start,daily?-1:-7),end=offsetDay(next,-1);
 const days=[];for(let date=start;date<next;date=offsetDay(date,1))days.push(date);
 const url=(day:string,mode=view)=>"/planner?day="+day+"&view="+mode;
 const shifts=(await db.query<Shift>(`select d.id,exists(select 1 from hr_roster_items i join hr_roster_submissions sub on sub.id=i.submission where i.duty=d.id and sub.status=\'Submitted\') pending,(d.published and (not $5::boolean or d.proposed_start is null)) published,d.series,d.revision,case when $5 then coalesce(d.proposed_grace,d.grace) else d.grace end grace,concat_ws(' ',u.first_name,u.last_name) name,
 to_char(start_at at time zone 'Africa/Kampala','YYYY-MM-DD') as "day",to_char((case when $5 then coalesce(d.proposed_start,d.start_at) else d.start_at end) at time zone 'Africa/Kampala','HH24:MI') arrival,
 to_char((case when $5 then coalesce(d.proposed_end,d.end_at) else d.end_at end) at time zone 'Africa/Kampala','HH24:MI') departure from hr_duty d join hr_users u on u.id=d.employee
 where (start_at at time zone 'Africa/Kampala')::date between $1 and $2 and ($3::boolean or ($5 and u.department=$6 and u.branch_id=$7) or (employee=$4 and published)) order by start_at,name`,[start,end,hr,u.id,head,u.department,u.branch_id])).rows;
 const staff=head?(await db.query("select id,concat_ws(' ',first_name,last_name) name from hr_users where active and department=$1 and branch_id=$2 order by first_name",[u.department,u.branch_id])).rows:[];
 const selected=head?shifts.find(s=>s.id===params.shift&&!s.pending):undefined;
 const context=<><input type="hidden" name="day" value={anchor}/><input type="hidden" name="view" value={view}/></>;
 const hours=(arrival:string,departure:string,grace:number)=><div className="grid"><label className="field">Start time<input name="arrival" type="time" required defaultValue={arrival}/></label><label className="field">End time<input name="departure" type="time" required defaultValue={departure}/></label><label className="field">Grace period (minutes)<input type="number" name="grace" defaultValue={grace} min={0} max={120} required/></label></div>;
 return <main className="wrap planner"><h1>Roster planner</h1><p>{head?u.department+" department roster":hr?"Hospital roster":"Your scheduled shifts"} · Kampala time</p>
 {head&&<form className="card planner-tools" action={submitRoster}>{context}<div><h2>Submit for approval</h2><p>{shifts.filter(s=>s.published).length} published · {shifts.filter(s=>!s.published&&!s.pending).length} draft · {shifts.filter(s=>s.pending).length} awaiting review · {start} through {end}</p></div><button className="btn" disabled={!shifts.some(s=>!s.published&&!s.pending)}>Submit {view} roster</button></form>}
 <Link href="/roster-approvals">Roster approvals and reviewer comments</Link>
 {params.message&&<p role="status">{params.message}</p>}
 {selected&&<form key={selected.id} action={editShifts} className="card" id="edit">{context}<h2>Edit shift · {selected.name}</h2><p>{label(selected.day,{dateStyle:"full"})}</p><input type="hidden" name="shift" value={selected.id}/><input type="hidden" name="revision" value={selected.revision}/>
 {hours(selected.arrival,selected.departure,selected.grace)}<label className="field">Apply changes to<select name="scope"><option value="one">This shift only</option>{selected.series&&<option value="following">This and following shifts in this employee’s series</option>}</select></label><button className="btn">Save changes</button> <Link href={url(anchor)}>Cancel</Link></form>}
 <section className="card"><div className="planner-tools"><div><h2>{daily?label(start,{dateStyle:"full"}):month?label(start,{month:"long",year:"numeric"}):label(start,{day:"numeric",month:"short"})+" – "+label(end,{day:"numeric",month:"short",year:"numeric"})}</h2><small>{shifts.length} scheduled {shifts.length===1?"shift":"shifts"}</small></div><nav aria-label="Planner dates"><Link aria-label="Previous period" href={url(previous)}><ChevronLeft size={16}/></Link>{["day","week","month"].map(v=><Link key={v} aria-current={v===view?"page":undefined} href={url(anchor,v)}>{v==="day"?"Day":v==="week"?"Week":"Month"}</Link>)}<Link aria-label="Next period" href={url(next)}><ChevronRight size={16}/></Link></nav></div>
 <form className="planner-jump"><input type="hidden" name="view" value={view}/><label>Jump to date<input name="day" type="date" defaultValue={anchor} required/></label><button className="btn">Go</button>{head&&<a href="#pattern">Schedule recurring shifts</a>}</form>
 <ExportCsv name={"roster-"+view+"-"+start} label="Download roster CSV" headers={["Date","Employee","Start (Kampala)","End (Kampala)","Grace minutes","Publication"]} rows={shifts.map(s=>[s.day,s.name,s.arrival,s.departure+(s.departure<s.arrival?" (+1 day)":""),s.grace,s.published?"Published":s.pending?"Awaiting review":"Draft"])}/><div className="calendar-scroll"><div className="planner-calendar" style={daily?{gridTemplateColumns:"1fr",minWidth:0}:undefined}>{(daily?[label(start,{weekday:"long"})]:weekdays).map(w=><strong key={w} className="weekday">{w}</strong>)}{Array.from({length:daily?0:(new Date(start).getUTCDay()+6)%7},(_,i)=><div className="blank-day" key={i}/>)}{days.map(day=><div className="planner-day" key={day}><Link title="Open daily attendance" href={"/roster?day="+day}>{Number(day.slice(-2))}</Link>{shifts.filter(s=>s.day===day).map(s=><Link className="planner-shift" key={s.id} href={head&&s.pending?"/roster-approvals":head?url(anchor)+"&shift="+s.id+"#edit":"/roster?day="+day}><b>{s.name}</b><span>{s.arrival}–{s.departure}{s.departure<s.arrival?" +1":""}</span>{(hr||head)&&!s.published&&<small>{s.pending?"Awaiting review":"Draft"} </small>}{s.series&&<Repeat2 aria-label="Recurring" size={12}/>}</Link>)}</div>)}</div></div></section>
 {head&&<form action={planShifts} className="card" id="pattern">{context}<h2>Schedule recurring shifts</h2><div className="grid"><label className="field">From<input name="from" type="date" defaultValue={start} required/></label><label className="field">Through<input name="through" type="date" defaultValue={end} required/></label><label className="field">Repeat every<select name="interval">{[1,2,3,4].map(i=><option key={i} value={i}>{i} {i===1?"week":"weeks"}</option>)}</select></label></div>
 <fieldset><legend>Days of the week</legend><div className="planner-options">{weekdays.map((w,i)=><label key={w}><input type="checkbox" name="weekday" value={(i+1)%7} defaultChecked={i<5}/>{w}</label>)}</div></fieldset>
 {hours("08:00","16:00",0)}<fieldset><legend>Employees</legend><div className="planner-options">{staff.map(s=><label key={String(s.id)}><input type="checkbox" name="employee" value={String(s.id)}/>{String(s.name)}</label>)}</div></fieldset><p>An end time before the start time schedules an overnight shift.</p><button className="btn">Create shifts</button></form>}</main>
}
