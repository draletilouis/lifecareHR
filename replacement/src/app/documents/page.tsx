import {FileText, Upload} from "lucide-react";
import {visibleDocuments} from "../../server/documents";
import {redirect} from "next/navigation";
import {ready, session} from "../../server/hr";
import {uploadDocument, removeDocument} from "../actions";
import {Badge, Empty, PageHeader, Person} from "../ui";

export default async function Documents() {
  const u = await session();
  if (!u) redirect("/login");
  const db = await ready();
  const hr = ["HR", "SUPER_ADMIN"].includes(u.role);
  const staff = hr ? (await db.query<{id: string; name: string}>("select id,concat_ws(' ',first_name,last_name) as name from hr_users where active order by last_name")).rows : [];
  const rows = await db.query<{id: string; title: string; type: string; expiry_date: string | null; days: number | null; owner: string | null}>(
    "select id,title,type,to_char(expiry_date,'DD Mon YYYY') expiry_date,(expiry_date-current_date)::int days,(select concat_ws(' ',first_name,last_name) from hr_users u where u.id=hr_documents.staff_id) owner from hr_documents where " + visibleDocuments + " order by created_at desc",
    [u.id, u.role]);
  return <main className="wrap">
    <PageHeader title="Documents" description="Contracts and hospital policies, encrypted at rest.">
      {hr && <details className="action" name="doc-actions">
        <summary className="btn"><Upload/>Upload document</summary>
        <form action={uploadDocument} className="card">
          <h2>Upload document</h2>
          <div className="field"><label htmlFor="title">Title</label><input id="title" name="title" required/></div>
          <div className="grid" style={{gridTemplateColumns: "1fr 1fr"}}>
            <div className="field"><label htmlFor="dtype">Type</label><select id="dtype" name="type"><option>CONTRACT</option><option>POLICY</option><option>OTHER</option></select></div>
            <div className="field"><label htmlFor="owner">Employee</label><select id="owner" name="staffId"><option value="">Hospital-wide</option>{staff.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div className="field"><label htmlFor="issue">Issue date</label><input id="issue" name="issue" type="date"/></div>
            <div className="field"><label htmlFor="expiry">Expiry date</label><input id="expiry" name="expiry" type="date"/></div>
          </div>
          <div className="field"><label htmlFor="file">File (PDF or DOCX)</label><input id="file" type="file" name="file" accept=".pdf,.docx" required/></div>
          <div className="field"><label htmlFor="notes">Notes</label><input id="notes" name="notes" maxLength={1000}/></div>
          <button className="btn" type="submit">Upload</button>
        </form>
      </details>}
    </PageHeader>
    <section className="card flush">
      {rows.rows.length ? <form action={removeDocument} className="table-wrap"><table>
        <thead><tr><th>Document</th><th>Type</th><th>Employee</th><th>Expiry</th>{hr && <th/>}</tr></thead>
        <tbody>{rows.rows.map(d => <tr key={d.id}>
          <td><span style={{display: "inline-flex", gap: 10, alignItems: "center"}}><span className="stat-icon" style={{width: 32, height: 32, borderRadius: 8}}><FileText size={16}/></span><a href={"/api/documents/" + d.id}>{d.title}</a></span></td>
          <td><Badge tone={d.type === "CONTRACT" ? "info" : "neutral"}>{d.type}</Badge></td>
          <td>{d.owner ? <Person name={d.owner}/> : <span style={{color: "var(--muted)"}}>Hospital-wide</span>}</td>
          <td>{d.expiry_date ? <span style={{display: "inline-flex", gap: 8, alignItems: "center"}}>{d.expiry_date}{d.days !== null && d.days <= 60 && <Badge tone={d.days < 0 ? "danger" : "warning"}>{d.days < 0 ? "Expired" : `${d.days} days left`}</Badge>}</span> : <span style={{color: "var(--faint)"}}>No expiry</span>}</td>
          {hr && <td className="num"><button className="btn small ghost" name="id" value={d.id}>Remove</button></td>}
        </tr>)}</tbody>
      </table></form> : <Empty title="No documents yet">{hr ? "Upload contracts and policies to share them securely." : "Documents shared with you will appear here."}</Empty>}
    </section>
  </main>;
}
