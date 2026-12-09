import {Badge} from "../ui";
import Link from "next/link";
import {ready,requireUser} from "../../server/hr";
import {localTime,hrRole} from "../../server/duty";
import {reviewRoster,setInCharge} from "../duty-actions";
import {RecordDownload} from "../record-download";

export default async function Approvals({searchParams}:{searchParams:Promise<{message?:string}>}){
 const u=await requireUser(),db=await ready(),{message}=await searchParams;
 const office=(await db.query("select e.id,concat_ws(' ',e.first_name,e.last_name) name from hr_roster_office o join hr_users e on e.id=o.approver and e.active")).rows[0];
 const reviewer=u.id===office?.id,admin=u.role==="SUPER_ADMIN",head=u.role==="MANAGER";
 const submissions=(await db.query(`select s.*,to_char(first_day,'YYYY-MM-DD') first,to_char(last_day,'YYYY-MM-DD') last,
 concat_ws(' ',h.first_name,h.last_name) sender,concat_ws(' ',r.first_name,r.last_name) reviewer,b.branch branch_name
 from hr_roster_submissions s join hr_branches b on b.id=s.branch join hr_users h on h.id=s.submitted_by left join hr_users r on r.id=s.reviewed_by
 where $1::boolean or ($2::boolean and s.department=$3 and s.branch=$4) order by (s.status='Submitted') desc,submitted_at desc`,[reviewer||hrRole(u),head,u.department,u.branch_id])).rows;
 const items=(await db.query(`select i.*,concat_ws(' ',u.first_name,u.last_name) name from hr_roster_items i join hr_users u on u.id=i.employee
 where submission=any($1::text[]) order by i.start_at,name`,[submissions.map(s=>s.id)])).rows;
 const staff=admin?(await db.query("select id,concat_ws(' ',first_name,last_name) name from hr_users where active order by first_name")).rows:[];
 return <main className="wrap"><h1>Roster approvals</h1><p>Hospital In-Charge · <strong>{String(office?.name||"Awaiting designation")}</strong></p>{message&&<p role="status">{message}</p>}
 {admin&&<details className="card"><summary>Designate hospital In-Charge</summary><form action={setInCharge}><label className="field">Approver<select name="approver" defaultValue={String(office?.id||"")}>{staff.map(p=><option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>)}</select></label><button className="btn">Save designation</button></form></details>}
 {head&&<Link className="btn" href="/planner">Plan department roster</Link>}
 {!submissions.length&&<p className="card">No roster submissions to display.</p>}
 {submissions.map(s=>{const lines=items.filter(i=>i.submission===s.id);return <section className="card" key={String(s.id)}>
 <small>{String(s.branch_name)} · {String(s.period)} roster</small><h2>{String(s.department)} · {String(s.status)}</h2>
 <p>{String(s.first)} through {String(s.last)} · Submitted by {String(s.sender)} · {localTime(s.submitted_at)}</p>
 <div style={{overflowX:"auto"}}><table><thead><tr><th>Employee</th><th>Start (Kampala)</th><th>End (Kampala)</th><th>Grace minutes</th></tr></thead><tbody>{lines.map(i=><tr key={String(i.duty)}><td>{String(i.name)}</td><td>{localTime(i.start_at)}</td><td>{localTime(i.end_at)}</td><td>{String(i.grace)}</td></tr>)}</tbody></table></div>
 {s.reviewed_at?<p><Badge>{String(s.status)}</Badge> <strong>by {String(s.reviewer)}</strong> · {localTime(s.reviewed_at)}<br/>{String(s.comments||"")}</p>:null}
 {s.status==="Returned"&&head&&<Link href={"/planner?day="+s.first+"&view="+s.period}>Revise department roster</Link>}
 {reviewer&&s.status==="Submitted"&&s.submitted_by!==u.id&&<form action={reviewRoster}><input name="submission" type="hidden" value={String(s.id)}/><label className="field">Review comments (required for return)<textarea name="comments" maxLength={1000}/></label><button className="btn" name="decision" value="Approved">Approve and publish</button><button className="btn" name="decision" value="Returned">Return for revision</button></form>}
 <RecordDownload title={String(s.department)+" roster · "+s.status} name={"roster-submission-"+s.id} fields={[["Period",s.first+" through "+s.last],["Submitted by",String(s.sender)],["Reviewed by",String(s.reviewer||"Pending")],["Comments",String(s.comments||"")],...lines.map(i=>[String(i.name),localTime(i.start_at)+" – "+localTime(i.end_at)])]}/>
 </section>})}</main>
}
