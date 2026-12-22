"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RegisterHeader } from "./RegisterHeader";
import { Button, SearchBox } from "@fluentui/react-components";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useUser } from "./AppShell";
import { Attachments } from "./FactBoxes";
import { catalogue } from "@/shared/modules";
import { transitions, priorities, slaHours, slaState, slaTarget, type Assignment } from "@/shared/workflow";
import { request } from "@/lib/api";
import "./workspace.css";

interface SupportImport { id: string; kind: string; note: string; rows: Record<string, string>[]; status: string; preparedBy: string }
/** Lists prepared by Lefori support. The administrator reads the rows before anything is created. */
function SupportImports() {
  const qc = useQueryClient(), query = useQuery({ queryKey: ["support-imports"], queryFn: () => request<{ imports: SupportImport[] }>("/api/support-imports") });
  const decide = useMutation({ mutationFn: (body: { id: string; decision: string }) => request("/api/support-imports", { method: "POST", body: JSON.stringify(body) }), onSettled: () => { void qc.invalidateQueries({ queryKey: ["support-imports"] }); void qc.invalidateQueries({ queryKey: ["inventory"] }); } });
  const waiting = query.data?.imports.filter(i => i.status === "Waiting") ?? [];
  if (!waiting.length) return null;
  return <section className="ws-panel ws-detail"><h2>Lists prepared by Lefori support</h2>{decide.error && <p role="alert">{decide.error.message}</p>}
    {waiting.map(i => { const head = Object.keys(i.rows[0]); return <div key={i.id}><p><strong>{i.rows.length} {i.kind.toLowerCase()}</strong> · {i.note} · {i.preparedBy}</p>
      <div className="sp-scroll" style={{ maxHeight: 260 }}><table className="sp-table" aria-label={"Rows to create"}><thead><tr>{head.map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{i.rows.map((r, n) => <tr key={n}>{head.map(h => <td key={h}>{r[h]}</td>)}</tr>)}</tbody></table></div>
      <div className="ws-bar"><Button appearance="primary" disabled={decide.isPending} onClick={() => decide.mutate({ id: i.id, decision: "Accept" })}>Accept and create</Button><Button disabled={decide.isPending} onClick={() => decide.mutate({ id: i.id, decision: "Decline" })}>Decline</Button></div></div>; })}
  </section>;
}

export function Modules() {
  const user = useUser();
  const [selected, select] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const matches = catalogue.filter(m => {
    const state = user.restrictedModules?.includes(m.id) ? "Restricted" : user.modules.includes(m.id) ? "Enabled" : "Available";
    return (filter === "All" || state === filter) && (m.name + " " + m.description).toLowerCase().includes(search.trim().toLowerCase());
  });
  const change = useMutation({
    mutationFn: (id: string) => request("/api/modules", { method: "POST", body: JSON.stringify({
      id, enabled: !user.modules.includes(id), revision: user.moduleRevision,
    }) }),
    onSuccess: () => window.location.reload(),
  });
  return <div className="workspace">
    <div className="lc-register-title"><h1>Organisation modules</h1>
      <SearchBox placeholder="Search modules" aria-label="Search modules" value={search}
        onChange={(_, d) => { setSearch(d.value); select(""); }} />
    </div>
    <div className="ws-bar ws-filters" role="group" aria-label="Module status">
      {["All", "Enabled", "Available", "Restricted"].map(state =>
        <button key={state} type="button" aria-pressed={filter === state} onClick={() => {setFilter(state); select("");}}>{state}</button>)}
      <Link href="/p/change-log?f.tableId=modules">Change history</Link></div>
    <p>Changes apply to everyone at <strong>{user.tenantName}</strong>. Removing a module hides it and keeps its records for later.</p>
    <SupportImports/>
    <section className="ws-panel">
      {filter === "All" && !search.trim() && <div className="ws-module"><div><h2>Core</h2>Accounts, permissions, numbering, audit and organisation setup.</div><span className="lc-status">Always on</span></div>}
      {!matches.length && <p>No modules match these filters.</p>}
      {matches.map(m => {
        const active = user.modules.includes(m.id);
        const restricted = user.restrictedModules?.includes(m.id);
        const blocker = active ? catalogue.find(d => d.requires.includes(m.id) && user.modules.includes(d.id)) :
          catalogue.find(d => m.requires.includes(d.id) && !user.modules.includes(d.id));
        return <div className="ws-module" key={m.id}>
          <div><h2>{m.name} <span className="lc-status" data-state={active ? "active" : ""}>{restricted ? "Restricted by platform" : active ? "Enabled" : "Available"}</span></h2>
            {m.description}
            {blocker && <small>{active ? "Remove" : "Add"} {blocker.name} first.</small>}
            {selected === m.id && <p>{active ? "Remove access to" : "Enable"} {m.name} for {user.tenantName}?
              {m.id==="payroll"&&(active?" Resolve approvals and unpaid Finance batches first.":" Assign access on User Cards.")}
              {m.id === "sales" && (active ? " Post or reopen released sales orders first." : " Uses Inventory permissions, including access to customer and payment details.")}
              {m.id === "purchases" && (active ? " Receive or close released and partially received orders first." : " Uses Inventory permissions, including access to vendor and payment details.")}
              {m.id === "inventory" && (active ? " Post or cancel open journals first." : " Administrators have full access. Assign other users on their User Cards.")}
              {m.id === "tasks" && (active ? " Close open items first." : " All users can assign work. Administrators can see all items.")}</p>}
            {selected === m.id && change.error && <p role="alert">{change.error.message}</p>}
          </div>
          <div className="ws-bar">
            {selected === m.id ? <>
              <Button disabled={change.isPending} onClick={() => select("")}>Cancel</Button>
              <Button appearance="primary" disabled={change.isPending} onClick={() => change.mutate(m.id)}>Confirm {active ? "removal" : "addition"}</Button>
            </> : <Button appearance={active ? "secondary" : "primary"} disabled={restricted || !!blocker || change.isPending}
              onClick={() => { change.reset(); select(m.id); }}>{active ? "Remove" : "Add"}</Button>}
          </div>
        </div>;
      })}
    </section>
  </div>;
}

interface Summary extends Assignment {
  id: string; no: string; subject: string; kind: string; priority: string; dueDate: string | null;
  slaStartedAt: string; escalationLevel: number;
}

const when = (d: Date) => d.toLocaleString("en-GB", {timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short"});

// Response target, its state and any escalation, in the same words the SLA monitor uses.
function Sla({item}: {item: Summary}) {
  const state = slaState(item);
  if (state === "Closed") return null;
  const late = state === "Overdue";
  return <small className={late ? "late" : ""} data-sla={state}>
    {state === "With requester" ? "Awaiting the requester" : `${state} · respond by ${when(slaTarget(item))}`}
    {item.escalationLevel > 0 && ` · Escalated${item.escalationLevel > 1 ? " to administrators" : ""}`}
  </small>;
}
interface Queue {
  rows: Summary[];
  people: { id: string; name: string; blocked: boolean }[];
  unread: string[];
}
interface Detail {
  item: Summary & { description: string; revision: number };
  history: { id: string; action: string; note: string; actorName: string; createdAt: string }[];
}

const send = (input: object) => request<{id:string}>("/api/tasks", {method: "POST", body: JSON.stringify(input)});

export function Tasks() {
  const user = useUser();
  const params = useSearchParams();
  const [view, setView] = useState(params.get("view") ?? "All");
  useEffect(() => { setView(params.get("view") ?? "All"); select(""); }, [params]);
  const [search, setSearch] = useState("");
  const [selected, select] = useState("");
  const qc = useQueryClient();
  const queue = useQuery({queryKey: ["tasks", "queue"], queryFn: () => request<Queue>("/api/tasks"), refetchInterval: 30000});
  const create = useMutation({
    mutationFn: send,
    onSuccess: ({id}) => {
      select(id);
      setView("All");
      setSearch("");
      void qc.invalidateQueries({queryKey: ["tasks"]});
    },
  });
  const data = queue.data;
  if (queue.error) return <p className="workspace" role="alert">{queue.error.message}</p>;
  if (!data) return <p className="workspace">Loading work…</p>;
  const name = (id: string) => data.people.find(p => p.id === id)?.name || "Unknown";
  const overdue = (r: Summary) => slaState(r) === "Overdue";
  const filters: Record<string, (r: Summary) => boolean> = {
    All: () => true,
    Inquiries: r => r.kind === "Inquiry",
    Assigned: r => r.assignee === user.id && r.status !== "Closed",
    Review: r => r.creator === user.id && r.status === "Awaiting approval",
    Unread: r => data.unread.includes(r.id),
    "At risk": r => slaState(r) === "At risk",
    Overdue: overdue,
    Escalated: r => r.escalationLevel > 0 && r.status !== "Closed",
    Closed: r => r.status === "Closed",
  };
  const rows = data.rows.filter(Object.hasOwn(filters,view) ? filters[view] : filters.All).filter(r =>
    [r.no, r.kind, r.subject, r.status, name(r.assignee), name(r.creator), r.priority].join(" ").toLowerCase().includes(search.toLowerCase()));
  const choices = data.people.filter(p => !p.blocked && p.id !== user.id);
  return <div className="workspace work-page">
    <RegisterHeader captions={{ Review: "To approve" }} title="Tasks & Inquiries" searchLabel="Search work" search={search} setSearch={setSearch}
      onNew={() => {create.reset(); select("new");}} newLabel="New task or inquiry" refresh={() => void queue.refetch()}
      filters={Object.keys(filters)} counts={Object.fromEntries(Object.entries(filters).map(([key, test]) => [key, data.rows.filter(test).length]))}
      view={view} setView={key => {setView(key); select("");}} />
    <div className={selected ? "ws-split" : ""}>
      <section className="ws-panel ws-list work-register" aria-label="Work list">
        <div className="work-scroll" tabIndex={0} role="region" aria-label="Tasks and inquiries">
          <table>
            <thead><tr>{["No.", "Subject", "Type", "Status", "Assigned to", "Priority", "Due date", "Created by", "Response target"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{rows.map(r => <tr key={r.id} data-current={selected === r.id} onClick={() => select(r.id)}>
              <td><button type="button" aria-pressed={selected === r.id} aria-label={"Open " + r.no + " " + r.subject}>{r.no}</button></td>
              <td className="work-subject">{data.unread.includes(r.id) && <strong>New · </strong>}{r.subject}</td>
              <td>{r.kind}</td>
              <td><span className="lc-status" data-state={r.status === "Closed" ? "active" : r.status === "Awaiting approval" ? "draft" : ""}>{r.status}</span></td>
              <td>{name(r.assignee)}</td><td>{r.priority}</td>
              <td className={overdue(r) ? "late" : undefined}>{r.dueDate || "—"}</td>
              <td>{name(r.creator)}</td><td>{r.status === "Closed" ? "—" : <Sla item={r}/>}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {!rows.length && <p>{data.rows.length ? "No matching items." : "No work yet. Create a task or send a question to a colleague."}</p>}
        <footer>{rows.length} {rows.length === 1 ? "record" : "records"}</footer>
      </section>
      {selected && <aside className="ws-panel ws-detail">
        <div className="ws-bar"><strong>{selected === "new" ? "New task or inquiry" : "Work details"}</strong>
          <Button size="small" onClick={() => select("")}>Close panel</Button></div>
        {selected === "new" ? <form onSubmit={e => {
          e.preventDefault();
          create.mutate({...Object.fromEntries(new FormData(e.currentTarget)), action: "Create"});
        }}>
          <details open><summary>General</summary>
          <label>Type<select name="kind" defaultValue={view === "Inquiries" ? "Inquiry" : "Task"}><option>Task</option><option>Inquiry</option></select></label>
          <label>Subject<input name="subject" required maxLength={160}/></label>
          <label>Details<textarea name="description" rows={4} maxLength={4000}/></label>
          </details>
          <details open><summary>Assignment</summary>
          <label>Assign to<select name="assignee" required defaultValue=""><option disabled value="">Choose a colleague</option>
            {choices.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {!choices.length && <p>Add another active user before assigning work.</p>}
          <label>Priority<select name="priority">{priorities.map(p => <option key={p}>{p}</option>)}</select></label>
          <label>Due date<input type="date" name="dueDate"/></label>
          <small>Without a due date the response target is {priorities.map(p => `${p} ${slaHours[p]} h`).join(", ")}. Missed targets escalate to both of you, then to administrators.</small>
          </details>
          {create.error && <p role="alert">{create.error.message}</p>}
          <Button type="submit" appearance="primary" disabled={create.isPending || !choices.length}>Send</Button>
        </form> : <WorkDetail key={selected} id={selected} name={name} unread={data.unread.includes(selected)}/>}
      </aside>}
    </div>
  </div>;
}

function WorkDetail({id, name, unread}: {id:string; name:(id:string)=>string; unread:boolean}) {
  const user = useUser();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const detail = useQuery({queryKey: ["tasks","item",id], queryFn: () => request<Detail>("/api/tasks?id=" + id), refetchInterval: 30000});
  const update = useMutation({
    mutationFn: send,
    onSuccess: () => setNote(""),
    onSettled: () => qc.invalidateQueries({queryKey: ["tasks"]}),
  });
  useEffect(() => {
    if (unread && detail.data) void send({action: "Seen", id}).then(() => qc.invalidateQueries({queryKey:["tasks"]})).catch(() => {});
  }, [unread, id, !!detail.data, qc]);
  if (detail.error) return <p role="alert">{detail.error.message}</p>;
  if (!detail.data) return <p>Loading…</p>;
  const {item, history} = detail.data;
  const actions = [...transitions(item,user.id,user.role === "admin").keys()];
  return <>
    <small>{item.no} · {item.kind} · {item.status}</small>
    <h2>{item.subject}</h2>
    <details open><summary>General</summary>
    <p>{item.description}</p>
    <small>{name(item.creator)} → {name(item.assignee)} · {item.priority}{item.dueDate && " · Due " + item.dueDate}</small>
    <Sla item={item}/>
    </details>
    <Attachments table={{id:"tasks",caption:"Work item",keyField:"no",fields:[]}} row={{id:item.id}}
      editable={actions.includes("Reply") && item.status !== "Awaiting approval"}/>
    <details open><summary>Activity</summary>
    {history.map(event => <div key={event.id} className="ws-event">
      <small>{event.actorName} · {event.action} · {new Date(event.createdAt).toLocaleString("en-GB")}</small>
      {event.note && <p>{event.note}</p>}
    </div>)}
    </details>
    {actions.length > 0 && <>
      <label>Response or reason<textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={4000}/></label>
      <div className="ws-bar">{actions.map(action => <Button key={action} disabled={update.isPending}
        appearance={["Submit","Approve","Start"].includes(action) ? "primary" : "secondary"}
        onClick={() => update.mutate({id, revision:item.revision, action, note})}>
        {action === "Submit" ? "Submit for approval" : action === "Approve" ? "Approve & close" : action}
      </Button>)}</div>
      {update.error && <p role="alert">{update.error.message}</p>}
    </>}
  </>;
}
