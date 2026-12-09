import {Badge} from "../ui";
import {RecordDownload} from "../record-download";
import {ExportCsv} from "../export-csv";
import {ready,requireUser} from "../../server/hr";
import {hrRole,localTime} from "../../server/duty";
import {shiftLabel} from "../../server/swaps";
import {applySwap,reviewSwap} from "../duty-actions";

export default async function Swaps({searchParams}:{searchParams:Promise<{message?:string}>}){
 const user=await requireUser(),hr=hrRole(user),db=await ready();
 const {message}=await searchParams;
 const shifts=(await db.query(`select d.id,d.employee,d.start_at,d.end_at,concat_ws(' ',u.first_name,u.last_name) name
 from hr_duty d join hr_users u on u.id=d.employee where d.published and d.start_at>now() and u.active order by d.start_at,name`)).rows;
 const history=(await db.query(`select s.*,concat_ws(' ',a.first_name,a.last_name) applicant,concat_ws(' ',b.first_name,b.last_name) partner,concat_ws(' ',h.first_name,h.last_name) approver
 from hr_swaps s join hr_users a on a.id=s.requester join hr_users b on b.id=s.colleague left join hr_users h on h.id=s.reviewer
 where $1::boolean or $2 in(s.requester,s.colleague) order by (s.status='Pending') desc,s.submitted desc`,[hr,user.id])).rows;
 const mine=shifts.filter(s=>s.employee===user.id),others=shifts.filter(s=>s.employee!==user.id);
 return <main className="wrap"><h1>Shift swaps</h1><p>Exchange upcoming published shifts with a colleague. HR reviews each request before the roster changes.</p>
 <ExportCsv name="shift-swaps" headers={["Requester","Colleague","Offered shift","Requested shift","Reason","Status","Submitted","Reviewer","Reviewed","Decision note"]} rows={history.map(s=>[s.applicant,s.partner,s.offered_label,s.wanted_label,s.reason,s.status,localTime(s.submitted),s.approver,localTime(s.reviewed),s.note].map(v=>String(v??"")))}/>{message&&<p role="status">{message}</p>}
 {mine.length>0&&others.length>0?<form className="card" action={applySwap}><h2>Request a swap</h2><div className="grid"><label className="field">Your shift<select name="offered">{mine.map(s=><option key={String(s.id)} value={String(s.id)}>{shiftLabel(s)}</option>)}</select></label><label className="field">Colleague’s shift<select name="wanted">{others.map(s=><option key={String(s.id)} value={String(s.id)}>{String(s.name)} · {shiftLabel(s)}</option>)}</select></label></div><label className="field">Reason<textarea name="reason" minLength={3} maxLength={500} required/></label><button className="btn">Request swap</button></form>:!hr&&<p className="card">A swap requires an upcoming published shift for you and a colleague.</p>}
 <section><h2>{hr?"Review queue and history":"My swap history"}</h2>{!history.length&&<p className="card">No swap requests.</p>}{history.map(s=><article key={String(s.id)} className="card"><h2>{String(s.applicant)} ↔ {String(s.partner)} · {String(s.status)}</h2>
 <RecordDownload title="Shift swap request" name={"swap-"+s.id} fields={[["Requested by",String(s.applicant)],["Offered shift",String(s.offered_label)],["Colleague",String(s.partner)],["Requested shift",String(s.wanted_label)],["Reason",String(s.reason)],["Status",String(s.status)],["Submitted",localTime(s.submitted)],["Reviewer",String(s.approver||"Pending")],["Reviewed",localTime(s.reviewed)],["Decision note",String(s.note||"")]]}/><div className="grid"><p><strong>Offered by {String(s.applicant)}</strong><br/>{String(s.offered_label)}</p><p><strong>Requested from {String(s.partner)}</strong><br/>{String(s.wanted_label)}</p></div><p>{String(s.reason)} · Submitted {localTime(s.submitted)}</p>
 {s.reviewed?<p><Badge>{String(s.status)}</Badge> <strong>by {String(s.approver)}</strong> · {localTime(s.reviewed)}<br/>{String(s.note)}</p>:hr&&user.id!==s.requester&&user.id!==s.colleague?<form action={reviewSwap}><input type="hidden" name="request" value={String(s.id)}/><label className="field">Decision note<input name="note" minLength={3} maxLength={500} required/></label><button className="btn" name="decision" value="Approved">Approve swap</button><button className="btn" name="decision" value="Rejected">Reject swap</button></form>:null}</article>)}</section></main>
}
