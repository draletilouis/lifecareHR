import Link from "next/link";
import {Search, UserPlus} from "lucide-react";
import {ExportCsv} from "../export-csv";
import {redirect} from "next/navigation";
import {ready, session} from "../../server/hr";
import {addStaff} from "../actions";
import {Badge, Empty, PageHeader, Person} from "../ui";

const roleLabel: Record<string, string> = {SUPER_ADMIN: "Administrator", HR: "HR", MANAGER: "Department head", STAFF: "Staff"};

export default async function Staff({searchParams}: {searchParams: Promise<{q?: string}>}) {
  const u = await session();
  if (!u) redirect("/login");
  const q = (await searchParams).q || "";
  const hr = ["HR", "SUPER_ADMIN"].includes(u.role);
  const seeContact = ["SUPER_ADMIN", "HR", "MANAGER"].includes(u.role);
  const rows = await (await ready()).query<{id: string; first_name: string; last_name: string; email: string; department: string; job_title: string; role: string; active: boolean}>(
    "select id,first_name,last_name,email,department,job_title,role,active from hr_users where (active or $2 in ('HR','SUPER_ADMIN')) and (first_name ilike $1 or last_name ilike $1 or department ilike $1 or job_title ilike $1) order by last_name",
    ["%" + q + "%", u.role]);
  const departments = new Set(rows.rows.map(r => r.department)).size;
  return <main className="wrap">
    <PageHeader title="Staff directory" description={`${rows.rows.length} ${q ? "matching" : ""} people across ${departments} departments`}>
      <ExportCsv name="staff-directory" headers={["Name", "Department", "Position", "Contact"]} rows={rows.rows.map(p => [p.first_name + " " + p.last_name, p.department, p.job_title, seeContact ? p.email : "Contact HR"])}/>
      {hr && <details className="action" name="staff-actions">
        <summary className="btn"><UserPlus/>Add staff member</summary>
        <form action={addStaff} className="card">
          <h2>Add staff member</h2>
          {[["firstName", "First name"], ["lastName", "Last name"], ["email", "Work email"], ["department", "Department"], ["jobTitle", "Job title"]].map(([key, label]) =>
            <div className="field" key={key}><label htmlFor={key}>{label}</label><input id={key} name={key} type={key === "email" ? "email" : "text"} required/></div>)}
          <div className="field"><label htmlFor="initialPassword">Initial password</label><input id="initialPassword" name="initialPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></div>
          <div className="field"><label htmlFor="role">Role</label><select id="role" name="role"><option>STAFF</option>{u.role === "SUPER_ADMIN" && <><option>MANAGER</option><option>HR</option><option>SUPER_ADMIN</option></>}</select></div>
          <button className="btn" type="submit">Add staff</button>
        </form>
      </details>}
    </PageHeader>
    <section className="card flush">
      <form className="card-head" style={{padding: "14px 16px", margin: 0, borderBottom: "1px solid var(--line)"}}>
        <div className="search" style={{margin: 0, width: "min(360px, 100%)"}}><Search/><input name="q" defaultValue={q} placeholder="Search name, department or role"/></div>
        {q && <Link href="/staff" style={{fontSize: 13}}>Clear search</Link>}
      </form>
      {rows.rows.length ? <div className="table-wrap"><table>
        <thead><tr><th>Name</th><th>Department</th><th>Position</th><th>Access</th><th>Status</th></tr></thead>
        <tbody>{rows.rows.map(p => {
          const name = p.first_name + " " + p.last_name;
          const link = u.role === "SUPER_ADMIN" || (u.role === "HR" && p.role !== "SUPER_ADMIN");
          return <tr key={p.id}>
            <td>{link ? <Link href={"/staff/" + p.id} style={{textDecoration: "none"}}><Person name={name} sub={seeContact ? p.email : undefined}/></Link> : <Person name={name} sub={seeContact ? p.email : undefined}/>}</td>
            <td>{p.department}</td><td>{p.job_title}</td>
            <td><span style={{color: "var(--muted)"}}>{roleLabel[p.role] ?? p.role}</span></td>
            <td><Badge tone={p.active ? "success" : "danger"}>{p.active ? "Active" : "Inactive"}</Badge></td>
          </tr>;
        })}</tbody>
      </table></div> : <Empty title="No matching staff">Try a different name or department.</Empty>}
    </section>
  </main>;
}
