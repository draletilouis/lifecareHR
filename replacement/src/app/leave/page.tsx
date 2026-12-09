import {Plus} from "lucide-react";
import {RecordDownload} from "../record-download";
import {ExportCsv} from "../export-csv";
import {redirect} from "next/navigation";
import {ready, session} from "../../server/hr";
import {requestLeave, reviewLeave} from "../actions";
import {Badge, Empty, PageHeader, Person} from "../ui";

const fmt = (d: string) => new Intl.DateTimeFormat("en-GB", {day: "numeric", month: "short", timeZone: "UTC"}).format(new Date(d + "T00:00:00Z"));

export default async function Leave() {
  const u = await session();
  if (!u) redirect("/login");
  const reviewer = ["MANAGER", "HR", "SUPER_ADMIN"].includes(u.role), db = await ready();
  const policies = await db.query<{type: string}>("select type from hr_leave_policy order by type");
  const balance = await db.query<{type: string; remaining: number; days: number}>("select a.type,a.days,a.days-coalesce((select sum(l.days) from hr_leave l where l.staff_id=a.staff_id and l.type=a.type and extract(year from l.start_date)=a.year and l.status='APPROVED'),0) remaining from hr_allowance a where staff_id=$1 and year=extract(year from current_date) order by a.type", [u.id]);
  const mine = await db.query<{id: string; type: string; start_date: string; end_date: string; days: number; status: string; reason: string; reviewer: string}>("select id,type,to_char(start_date,'YYYY-MM-DD') start_date,to_char(end_date,'YYYY-MM-DD') end_date,days,status,reason,(select concat_ws(' ',first_name,last_name) from hr_users where id=reviewed_by) reviewer from hr_leave where staff_id=$1 order by created_at desc", [u.id]);
  const pending = reviewer ? await db.query<{coverage: number; from_day: string; through_day: string; id: string; first_name: string; last_name: string; department: string; type: string; reason: string | null; days: number; status: string}>("select l.*,to_char(l.start_date,'YYYY-MM-DD') from_day,to_char(l.end_date,'YYYY-MM-DD') through_day,(select count(*)::int from hr_duty d where d.employee=l.staff_id and d.end_at>now() and hr_leave_overlaps(l.start_date,l.end_date,d.start_at,d.end_at)) coverage,s.first_name,s.last_name,s.department from hr_leave l join hr_users s on s.id=l.staff_id where l.status in ('PENDING','MANAGER_APPROVED') and ($1 <> 'MANAGER' or (s.department=$2 and s.branch_id=$4)) and l.staff_id<>$3 and (($1='MANAGER' and l.status='PENDING' and l.manager_first) or ($1='HR' and (l.status='MANAGER_APPROVED' or not l.manager_first)) or $1='SUPER_ADMIN') order by l.created_at desc", [u.role, u.department, u.id, u.branch_id]) : {rows: []};

  return <main className="wrap">
    <PageHeader title="Leave" description={reviewer ? "Request time off and review your team's requests." : "Request time off and track your requests."}>
      <details className="action" name="leave-actions">
        <summary className="btn"><Plus/>Request leave</summary>
        <form action={requestLeave} className="card">
          <h2>Request leave</h2>
          <div className="field"><label htmlFor="type">Leave type</label><select id="type" name="type">{policies.rows.map(x => <option key={x.type}>{x.type}</option>)}</select></div>
          <div className="grid" style={{gridTemplateColumns: "1fr 1fr"}}>
            <div className="field"><label htmlFor="start">First day</label><input id="start" type="date" name="start" required/></div>
            <div className="field"><label htmlFor="end">Last day</label><input id="end" type="date" name="end" required/></div>
          </div>
          <div className="field"><label htmlFor="reason">Reason</label><input id="reason" name="reason" placeholder="e.g. Family visit in Gulu" required/></div>
          <button className="btn" type="submit">Submit request</button>
        </form>
      </details>
    </PageHeader>

    <div className="tiles">
      {balance.rows.map(b => <div key={b.type} className="card tile"><div>{b.type.charAt(0) + b.type.slice(1).toLowerCase()} leave<strong>{b.remaining}<small style={{fontSize: 14, fontWeight: 500}}> / {b.days} days</small></strong><div className="meter" style={{marginTop: 10, width: "100%", maxWidth: 180}}><i style={{width: `${Math.max(0, b.remaining) / Math.max(1, b.days) * 100}%`}}/></div></div></div>)}
      {balance.rows.length === 0 && <div className="card tile"><div>Leave allowance<strong>—</strong><span className="trend">HR hasn't set your allowance for this year</span></div></div>}
    </div>

    {reviewer && <section className="card flush">
      <div className="card-head"><h2>Awaiting your decision {pending.rows.length > 0 && <Badge tone="warning">{String(pending.rows.length)}</Badge>}</h2>
        {pending.rows.length > 0 && <ExportCsv name="leave-review-queue" headers={["Employee", "Type", "From", "Through", "Days", "Status", "Shifts affected"]} rows={pending.rows.map(r => [r.first_name + " " + r.last_name, r.type, r.from_day, r.through_day, r.days, r.status, r.coverage])}/>}</div>
      {pending.rows.length ? <div className="table-wrap"><table>
        <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th className="num">Days</th><th>Status</th><th>Roster impact</th><th/></tr></thead>
        <tbody>{pending.rows.map(r => <tr key={r.id}>
          <td><Person name={r.first_name + " " + r.last_name} sub={r.department}/></td>
          <td>{r.type.charAt(0) + r.type.slice(1).toLowerCase()}{r.reason && <small style={{display: "block"}}>{r.reason}</small>}</td>
          <td style={{whiteSpace: "nowrap"}}>{fmt(r.from_day)} – {fmt(r.through_day)}</td>
          <td className="num">{r.days}</td>
          <td><Badge>{r.status === "MANAGER_APPROVED" ? "Recommended" : r.status}</Badge></td>
          <td>{r.coverage > 0 ? <Badge tone="danger">{`Releases ${r.coverage} ${r.coverage === 1 ? "shift" : "shifts"}`}</Badge> : <span style={{color: "var(--faint)"}}>No shifts</span>}</td>
          <td className="num"><form action={reviewLeave} className="row-actions" style={{justifyContent: "flex-end"}}><input type="hidden" name="id" value={r.id}/>
            <button className="btn small secondary" name="decision" value="REJECTED">Reject</button>
            {u.role === "MANAGER" ? <button className="btn small" name="decision" value="MANAGER_APPROVED">Recommend</button> : <button className="btn small" name="decision" value="APPROVED">Approve</button>}
          </form></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No requests waiting">New leave requests from your team will appear here.</Empty>}
    </section>}

    <section className="card flush">
      <div className="card-head"><h2>My requests</h2>{mine.rows.length > 0 && <ExportCsv name="my-leave" headers={["Type", "From", "Through", "Days", "Status"]} rows={mine.rows.map(r => [r.type, r.start_date, r.end_date, r.days, r.status])}/>}</div>
      {mine.rows.length ? <div className="table-wrap"><table>
        <thead><tr><th>Type</th><th>Dates</th><th className="num">Days</th><th>Status</th><th>Reviewed by</th><th/></tr></thead>
        <tbody>{mine.rows.map(r => <tr key={r.id}>
          <td className="strong">{r.type.charAt(0) + r.type.slice(1).toLowerCase()}</td>
          <td style={{whiteSpace: "nowrap"}}>{fmt(r.start_date)} – {fmt(r.end_date)}</td>
          <td className="num">{r.days}</td>
          <td><Badge>{r.status === "MANAGER_APPROVED" ? "Recommended" : r.status}</Badge></td>
          <td>{r.reviewer || <span style={{color: "var(--faint)"}}>—</span>}</td>
          <td className="num"><RecordDownload title="Leave application" name={"leave-" + r.id} fields={[["Employee", u.first_name + " " + u.last_name], ["Type", r.type], ["Dates", r.start_date + " through " + r.end_date], ["Days", String(r.days)], ["Reason", r.reason ?? ""], ["Status", r.status], ["Reviewed by", r.reviewer || "Pending"]]}/></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="No leave requests yet">Use “Request leave” to book time off.</Empty>}
    </section>
  </main>;
}
