import {RecordDownload} from "../record-download";
import {ExportCsv} from "../export-csv";
import {requireUser,ready} from "../../server/hr";
import {localTime,hrRole} from "../../server/duty";
import {ask,review} from "../duty-actions";

export default async function Corrections({searchParams}:{searchParams:Promise<{message?:string}>}){
 const u=await requireUser(),db=await ready(),hr=hrRole(u);
 const {message}=await searchParams;
 const {rows}=await db.query(`select r.*,concat_ws(' ',e.first_name,e.last_name) name,concat_ws(' ',a.first_name,a.last_name) approver
 from hr_punch_requests r join hr_users e on e.id=r.employee left join hr_users a on a.id=r.reviewer
 where ($1::boolean or r.employee=$2) order by (r.status='Pending') desc,r.submitted desc`,[hr,u.id]);
 const punches=await db.query("select id,started,ended from hr_time where employee=$1 order by started desc",[u.id]);
 return <main className="wrap"><h1>Punch corrections</h1><p>Request a change to your attendance. HR reviews each request before it affects your timesheet.</p>
 <ExportCsv name="punch-corrections" headers={["Employee","Original arrival","Original departure","Requested arrival","Requested departure","Reason","Status","Submitted","Reviewer","Reviewed","Decision note"]} rows={rows.map(r=>[r.name,localTime(r.original_start),localTime(r.original_end),localTime(r.requested_start),localTime(r.requested_end),r.reason,r.status,localTime(r.submitted),r.approver,localTime(r.reviewed),r.note].map(v=>String(v??"")))}/>{message&&<p role="status">{message}</p>}
 <section className="card"><h2>{hr?"Review queue and history":"My requests"}</h2>{rows.length===0&&<p>No correction requests.</p>}
 {rows.map(r=><article className="correction" key={String(r.id)}><h3>{String(r.name)} · {String(r.status)}</h3><p>Original: {r.punch?localTime(r.original_start)+" – "+localTime(r.original_end):"No work period recorded"}<br/>Requested: {localTime(r.requested_start)} – {localTime(r.requested_end)}</p>
 <RecordDownload title="Punch correction" name={"correction-"+r.id} fields={[[ "Employee",String(r.name)],["Original period",localTime(r.original_start)+" – "+localTime(r.original_end)],["Requested period",localTime(r.requested_start)+" – "+localTime(r.requested_end)],["Reason",String(r.reason)],["Status",String(r.status)],["Submitted",localTime(r.submitted)],["Reviewer",String(r.approver||"Pending")],["Reviewed",localTime(r.reviewed)],["Decision note",String(r.note||"")]]}/><p>{String(r.reason)} · Submitted {localTime(r.submitted)}</p>
 {r.reviewed?<p>{String(r.status)} by {String(r.approver)} · {localTime(r.reviewed)}<br/>{String(r.note)}</p>:null}
 {hr&&r.employee!==u.id&&r.status==="Pending"&&<form action={review}><input type="hidden" name="request" value={String(r.id)}/><label className="field">Decision note<input name="note" minLength={3} maxLength={500} required/></label><button className="btn" name="decision" value="Approved">Approve correction</button><button className="btn" name="decision" value="Rejected">Reject correction</button></form>}</article>)}</section>
 <form action={ask} className="card"><h2>Request a correction</h2><label className="field">Original work period<select name="punch"><option value="">Missing work period</option>{punches.rows.map(p=><option key={String(p.id)} value={String(p.id)}>{localTime(p.started)} – {localTime(p.ended)}</option>)}</select></label>
 <div className="grid"><label className="field">Correct arrival (Kampala)<input type="datetime-local" name="start" required/></label><label className="field">Correct departure (Kampala)<input type="datetime-local" name="end" required/></label></div>
 <label className="field">Reason<textarea name="reason" minLength={3} maxLength={500} required/></label><button className="btn">Request correction</button></form></main>
}
