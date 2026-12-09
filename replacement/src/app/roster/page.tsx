import {Badge} from "../ui";
import {ExportCsv} from "../export-csv";
import Link from "next/link";
import {z} from "zod";
import {ready,requireUser} from "../../server/hr";
import {hrRole,localTime} from "../../server/duty";
import {addDuty} from "../duty-actions";

export default async function Roster({searchParams}:{searchParams:Promise<{day?:string;message?:string}>}){
 const u=await requireUser(),hr=hrRole(u),db=await ready(),params=await searchParams;
 const day=z.string().date().safeParse(params.day);
 const selected=day.success?day.data:new Date(Date.now()+3*3600000).toISOString().slice(0,10);
 const {rows}=await db.query(`select s.*,concat_ws(' ',u.first_name,u.last_name) name,p.arrived,
 case when p.arrived is not null then case when p.arrived>s.start_at+s.grace*interval '1 minute' then 'Late' else 'On time' end
 when exists(select 1 from hr_leave l where l.staff_id=u.id and l.status='APPROVED' and (s.start_at at time zone 'Africa/Kampala')::date between l.start_date and l.end_date) then 'Approved leave'
 when now()>=s.end_at then 'Absent' when now()>=s.start_at then 'Awaiting arrival' else 'Upcoming' end status
 from hr_duty s join hr_users u on u.id=s.employee
 left join lateral (select min(t.started) arrived from hr_time t where t.employee=s.employee and t.started<s.end_at
 and t.started>=s.start_at-interval '2 hours' and (t.ended is null or t.ended>s.start_at)
 and s.id=(select d.id from hr_duty d where d.published and d.employee=t.employee and t.started>=d.start_at-interval '2 hours' and t.started<d.end_at
 and (t.ended is null or t.ended>d.start_at) order by (t.started>=d.start_at) desc,d.start_at limit 1)
 ) p on true where s.published and ($1::boolean or s.employee=$2 or ($4::boolean and u.department=$5 and u.branch_id=$6)) and (s.start_at at time zone 'Africa/Kampala')::date=$3::date order by s.start_at,name`,[hr,u.id,selected,u.role==="MANAGER",u.department,u.branch_id]);
 const staff=u.role==="MANAGER"?(await db.query("select id,concat_ws(' ',first_name,last_name) name from hr_users where active and department=$1 and branch_id=$2 order by first_name",[u.department,u.branch_id])).rows:[];
 return <main className="wrap"><h1>Duty roster</h1><p>Shifts starting on the selected date · Kampala time</p>
 <ExportCsv name={"duty-roster-"+selected} label="Download daily roster CSV" headers={["Employee","Shift start (Kampala)","Shift end (Kampala)","First punch","Status"]} rows={rows.map(r=>[String(r.name),localTime(r.start_at),localTime(r.end_at),localTime(r.arrived),String(r.status)])}/><Link className="btn" href={"/planner?view=day&day="+selected}>View daily plan</Link>
 {params.message&&<p role="status">{params.message}</p>}
 <div className="tiles">{[["Expected",rows.filter(r=>r.status!=="Approved leave").length],["Late",rows.filter(r=>r.status==="Late").length],["Absent",rows.filter(r=>r.status==="Absent").length]].map(([label,n])=><div className="card tile" key={label}><div>{label}<strong>{n}</strong></div></div>)}</div>
 <section className="card"><form className="worklinks"><label>Roster date <input name="day" type="date" defaultValue={selected} required/></label><button className="btn">Show roster</button></form>
 {rows.length?<table><thead><tr>{["Employee","Scheduled start","Scheduled end","First punch","Status"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={String(r.id)}><td>{String(r.name)}</td><td>{localTime(r.start_at)}</td><td>{localTime(r.end_at)}</td><td>{localTime(r.arrived)}</td><td><Badge>{String(r.status)}</Badge></td></tr>)}</tbody></table>:<p>No shifts scheduled for this date.</p>}</section>
 {u.role==="MANAGER"&&<form className="card" action={addDuty}><h2>Schedule a shift</h2><p>Save a draft, then open the daily plan to submit it to the hospital In-Charge.</p><div className="grid"><label className="field">Employee<select name="employee">{staff.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)}</option>)}</select></label>
 <label className="field">Start<input name="start" type="datetime-local" required/></label><label className="field">End<input name="end" type="datetime-local" required/></label><label className="field">Grace period (minutes)<input name="grace" type="number" min={0} max={120} defaultValue={0} required/></label></div><button className="btn">Save draft shift</button></form>}
 <p>Absence is recorded after a scheduled shift ends without an arrival or approved leave. <Link href="/corrections">Review missed punches</Link></p></main>
}
