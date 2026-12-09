import {Users,Building2,CalendarDays} from "lucide-react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { session, ready } from "../server/hr";


export default async function Home() {
  const user = await session();
  if (!user) redirect("/login");
  const db = await ready();
  const {rows:[totals]}=await db.query<{staff:string;departments:string}>("select count(*) staff,count(distinct department) departments from hr_users where active");const isHR = ["HR","SUPER_ADMIN"].includes(user.role);
  const {rows: people} = await db.query<{name:string;department:string}>(
    `select distinct concat_ws(' ',u.first_name,u.last_name) name,u.department
     from hr_leave l join hr_users u on u.id=l.staff_id where u.active and l.status='APPROVED'
     and (now() at time zone 'Africa/Kampala')::date between l.start_date and l.end_date order by name`);
  const {rows:[personal]} = await db.query<{count:string}>(
    "select count(*) from hr_leave where staff_id=$1 and status in ('PENDING','MANAGER_APPROVED')",[user.id]);
  const expiring = isHR ? (await db.query<{id:string;title:string;expiry:string}>(
    `select id,title,to_char(expiry_date,'DD Mon YYYY') expiry from hr_documents where type='CONTRACT'
     and expiry_date between current_date and current_date+60 order by expiry_date,title`)).rows : [];
  return <main className="wrap"><h1>Welcome, {user.first_name}</h1><p>{user.job_title} · {user.department}</p>
    <div className="tiles">{[[totals.staff,"Active employees"],[totals.departments,"Departments"],[people.length,"On leave today"]].map(([n,label],index)=>{const Icon=[Users,Building2,CalendarDays][index];return <div key={label} className="card tile"><div>{label}<strong>{n}</strong></div><span className="stat-icon"><Icon/></span></div>})}</div><div className="dash-panels"><section className="card"><h2>My leave</h2><p>{personal.count} awaiting a decision</p>
      <Link href="/leave">{user.role==="STAFF"?"Manage my requests":"Requests and approvals"}</Link></section>
    <section className="card"><h2>On leave today</h2>{people.length ? <ul>{people.map((p,i)=><li key={i}>{p.name} · {p.department}</li>)}</ul> : <p>No approved absences today.</p>}</section>
    {isHR && <section className="card"><h2>Contracts expiring within 60 days</h2>
      {expiring.length ? <ul>{expiring.map(d=><li key={d.id}><Link href="/documents">{d.title}</Link> · {d.expiry}</li>)}</ul> : <p>No contracts expire in this period.</p>}</section>}
    </div></main>;
}

