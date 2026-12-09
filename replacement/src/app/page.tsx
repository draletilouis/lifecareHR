import {Users, CalendarDays, ClipboardCheck, UserCheck, CalendarCheck, Wallet, Clock, ArrowLeftRight, Headset, FileText, Plus, Timer} from "lucide-react";
import {redirect} from "next/navigation";
import Link from "next/link";
import {session, ready} from "../server/hr";
import {Avatar, Badge, Empty, Person} from "./ui";

const today = "(now() at time zone 'Africa/Kampala')::date";

export default async function Home() {
  const user = await session();
  if (!user) redirect("/login");
  const db = await ready();
  const isHR = ["HR", "SUPER_ADMIN"].includes(user.role);
  const reviewer = user.role !== "STAFF";
  const one = async (sql: string, params: unknown[] = []) => Number((await db.query<{n: string}>(sql, params)).rows[0]?.n ?? 0);

  const staff = await one("select count(*)::text n from hr_users where active");
  const joined = await one("select count(*)::text n from hr_users where active and created_at >= date_trunc('month', now())");
  const scheduled = await one(`select count(distinct employee)::text n from hr_duty where (start_at at time zone 'Africa/Kampala')::date=${today}`);
  const present = await one(`select count(distinct employee)::text n from hr_time where (started at time zone 'Africa/Kampala')::date=${today}`);
  const {rows: onLeave} = await db.query<{name: string; department: string; type: string; back: string}>(
    `select distinct concat_ws(' ',u.first_name,u.last_name) name,u.department,l.type,to_char(l.end_date+1,'DD Mon') back
     from hr_leave l join hr_users u on u.id=l.staff_id where u.active and l.status='APPROVED'
     and ${today} between l.start_date and l.end_date order by name`);

  const leaveQueue = reviewer ? await one(
    `select count(*)::text n from hr_leave l join hr_users s on s.id=l.staff_id where l.staff_id<>$1 and (
      ($2='MANAGER' and l.status='PENDING' and l.manager_first and s.department=$3) or
      ($2='HR' and (l.status='MANAGER_APPROVED' or (l.status='PENDING' and not l.manager_first))) or
      ($2='SUPER_ADMIN' and l.status in ('PENDING','MANAGER_APPROVED')))`, [user.id, user.role, user.department]) : 0;
  const payDrafts = isHR ? await one("select count(*)::text n from hr_pay where approved_by is null and prepared_by<>$1 and employee<>$1", [user.id]) : 0;
  const rosters = reviewer ? await one("select count(*)::text n from hr_roster_submissions where status='Submitted' and exists(select 1 from hr_roster_office where approver=$1)", [user.id]) : 0;
  const swaps = isHR ? await one("select count(*)::text n from hr_swaps where status='Pending'") : 0;
  const corrections = reviewer ? await one("select count(*)::text n from hr_punch_requests where status='Pending' and employee<>$1", [user.id]) : 0;
  const tickets = await one("select count(*)::text n from hr_service_requests where status in ('New','In progress','Waiting') and (owner=$1 or requester=$1)", [user.id]);
  const myLeave = await one("select count(*)::text n from hr_leave where staff_id=$1 and status in ('PENDING','MANAGER_APPROVED')", [user.id]);
  const approvals = leaveQueue + payDrafts + rosters + swaps + corrections;

  const {rows: week} = await db.query<{day: string; label: string; present: number; is_today: boolean}>(
    `select to_char(d,'Dy') label, to_char(d,'YYYY-MM-DD') as day, d=${today} is_today,
      (select count(distinct employee)::int from hr_time t where (t.started at time zone 'Africa/Kampala')::date=d) present
     from generate_series(${today}-6, ${today}, interval '1 day') g(d0), lateral (select g.d0::date d) x order by d`);
  const peak = Math.max(1, ...week.map(w => w.present));
  const {rows: depts} = await db.query<{department: string; n: number}>("select department,count(*)::int n from hr_users where active group by department order by n desc,department limit 6");
  const deptMax = Math.max(1, ...depts.map(d => d.n));
  const expiring = isHR ? (await db.query<{id: string; title: string; expiry: string; days: number}>(
    `select id,title,to_char(expiry_date,'DD Mon YYYY') expiry,(expiry_date-current_date)::int days from hr_documents where type='CONTRACT'
     and expiry_date between current_date and current_date+60 order by expiry_date,title limit 5`)).rows : [];
  const activity = isHR ? (await db.query<{actor: string; action: string; at: string}>(
    `select coalesce(concat_ws(' ',u.first_name,u.last_name),'System') actor,e.action,
      to_char(e.created_at at time zone 'Africa/Kampala','DD Mon, HH24:MI') at from hr_events e left join hr_users u on u.id=e.actor
     where e.action not like 'hr_sessions%' order by e.id desc limit 6`)).rows : [];
  const {rows: shifts} = await db.query<{day: string; time: string}>(
    `select to_char(start_at at time zone 'Africa/Kampala','Dy DD Mon') as day,
      to_char(start_at at time zone 'Africa/Kampala','HH24:MI')||' – '||to_char(end_at at time zone 'Africa/Kampala','HH24:MI') time
     from hr_duty where employee=$1 and end_at>now() order by start_at limit 4`, [user.id]);

  const hour = Number(new Intl.DateTimeFormat("en-GB", {hour: "numeric", timeZone: "Africa/Kampala"}).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const dateLabel = new Intl.DateTimeFormat("en-GB", {weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Kampala"}).format(new Date());
  const rate = scheduled ? Math.round(Math.min(present, scheduled) / scheduled * 100) : null;
  const pretty = (action: string) => {
    const [table, op] = action.split(" ");
    const noun: Record<string, string> = {hr_users: "staff record", hr_documents: "document", hr_leave: "leave request", hr_allowance: "leave allowance", hr_reset: "password reset"};
    const verb: Record<string, string> = {INSERT: "created", UPDATE: "updated", DELETE: "removed"};
    return noun[table] && verb[op] ? `${verb[op]} a ${noun[table]}` : action.replace(/_/g, " ").replace(/^\w/, c => c.toLowerCase());
  };

  const todos = [
    {show: leaveQueue > 0, href: "/leave", icon: ClipboardCheck, title: "Leave requests", text: "Awaiting your decision", n: leaveQueue},
    {show: rosters > 0, href: "/roster-approvals", icon: CalendarCheck, title: "Roster submissions", text: "Department rosters to review", n: rosters},
    {show: payDrafts > 0, href: "/work/payroll", icon: Wallet, title: "Payroll statements", text: "Drafts need a second HR approver", n: payDrafts},
    {show: swaps > 0, href: "/swaps", icon: ArrowLeftRight, title: "Shift swaps", text: "Pending swap requests", n: swaps},
    {show: corrections > 0, href: "/corrections", icon: Clock, title: "Punch corrections", text: "Missed or wrong clockings", n: corrections},
    {show: tickets > 0, href: "/service-desk", icon: Headset, title: "Service desk", text: "Open requests you're involved in", n: tickets},
    {show: myLeave > 0, href: "/leave", icon: CalendarDays, title: "My leave", text: "Your requests in progress", n: myLeave}
  ].filter(t => t.show);

  return <main className="wrap">
    <div className="welcome">
      <div><h1>{greeting}, {user.first_name}</h1><p>{dateLabel} · {user.job_title}, {user.department}</p></div>
      <div className="page-actions">
        <Link className="btn secondary" href="/work/attendance"><Timer/>Clock in</Link>
        <Link className="btn" href="/leave"><Plus/>Request leave</Link>
      </div>
    </div>

    <div className="tiles">
      <div className="card tile"><div>Active employees<strong>{staff}</strong><span className="trend">{joined > 0 ? <><b>+{joined}</b> joined this month</> : "Across all departments"}</span></div><span className="stat-icon"><Users/></span></div>
      <div className="card tile"><div>Present today<strong>{present}{scheduled ? <small style={{fontSize: 15, fontWeight: 500}}> / {scheduled}</small> : null}</strong><span className="trend">{rate !== null ? <><b className={rate < 80 ? "down" : ""}>{rate}%</b> of rostered staff</> : "No shifts rostered today"}</span></div><span className="stat-icon"><UserCheck/></span></div>
      <div className="card tile"><div>On leave today<strong>{onLeave.length}</strong><span className="trend">{onLeave.length ? "Approved absences" : "Full strength"}</span></div><span className="stat-icon"><CalendarDays/></span></div>
      <div className="card tile"><div>{reviewer ? "Pending approvals" : "Open items"}<strong>{reviewer ? approvals : myLeave + tickets}</strong><span className="trend">{reviewer ? "Leave, rosters, payroll & more" : "Leave and service requests"}</span></div><span className="stat-icon"><ClipboardCheck/></span></div>
    </div>

    <div className="split">
      <section className="card">
        <div className="card-head"><h2>Attendance, last 7 days</h2><Link href="/work/attendance">Open register</Link></div>
        <div className="bars" role="img" aria-label={"Staff clocked in per day: " + week.map(w => `${w.label} ${w.present}`).join(", ")}>
          {week.map(w => <div key={w.day}><b>{w.present}</b><i className={w.is_today ? "today" : ""} style={{height: `${Math.max(2, w.present / peak * 100)}%`}}/><small>{w.label}</small></div>)}
        </div>
      </section>
      <section className="card">
        <div className="card-head"><h2>Needs your attention</h2></div>
        {todos.length ? todos.map(t => <Link key={t.title} href={t.href} className="todo"><span className="stat-icon"><t.icon/></span><div><b>{t.title}</b><small>{t.text}</small></div><Badge tone="warning">{String(t.n)}</Badge></Link>)
          : <Empty title="You're all caught up">Nothing is waiting on you right now.</Empty>}
      </section>
    </div>

    <div className="dash-panels">
      <section className="card">
        <div className="card-head"><h2>On leave today</h2><Link href="/leave">Leave</Link></div>
        {onLeave.length ? <ul>{onLeave.map((p, i) => <li key={i} className="row" style={{borderTop: i ? undefined : 0}}><Person name={p.name} sub={p.department}/><span className="meta" style={{fontSize: 12.5, color: "var(--muted)"}}>{p.type.toLowerCase()} · back {p.back}</span></li>)}</ul>
          : <Empty title="Everyone's in">No approved absences today.</Empty>}
      </section>
      <section className="card">
        <div className="card-head"><h2>Headcount by department</h2><Link href="/staff">Directory</Link></div>
        <div className="dept">{depts.map(d => <div key={d.department}><span><b>{d.department}</b><span>{d.n}</span></span><div className="meter"><i style={{width: `${d.n / deptMax * 100}%`}}/></div></div>)}</div>
      </section>
      <section className="card">
        <div className="card-head"><h2>My upcoming shifts</h2><Link href="/roster">Roster</Link></div>
        {shifts.length ? <ul className="rows">{shifts.map((s, i) => <li key={i}><b style={{color: "var(--strong)", fontWeight: 500}}>{s.day}</b><span className="meta">{s.time}</span></li>)}</ul>
          : <Empty title="No upcoming shifts">Published shifts will appear here.</Empty>}
      </section>
      {isHR && <section className="card">
        <div className="card-head"><h2>Contracts expiring soon</h2><Link href="/documents">Documents</Link></div>
        {expiring.length ? <ul className="rows">{expiring.map(d => <li key={d.id}><span style={{display: "flex", gap: 10, alignItems: "center", minWidth: 0}}><FileText size={16} style={{color: "var(--faint)", flex: "none"}}/><a href={"/api/documents/" + d.id}>{d.title}</a></span><Badge tone={d.days <= 14 ? "danger" : "warning"}>{`${d.days} days`}</Badge></li>)}</ul>
          : <Empty title="No renewals due">No contracts expire in the next 60 days.</Empty>}
      </section>}
      {isHR && <section className="card">
        <div className="card-head"><h2>Recent activity</h2><Link href="/work/audit">Activity log</Link></div>
        {activity.length ? <ul className="feed">{activity.map((a, i) => <li key={i}><Avatar name={a.actor} size={26}/><div><span><b>{a.actor}</b> {pretty(a.action)}</span><small>{a.at}</small></div></li>)}</ul>
          : <Empty title="No activity yet"/>}
      </section>}
    </div>
  </main>;
}
