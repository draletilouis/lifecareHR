"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import Papa from "papaparse";
import { Button } from "@fluentui/react-components";
import { Table } from "@/components/Supplies";
import { moment, ugx } from "@/components/useRegister";
import { areaName } from "@/shared/enterprise";
import { addMonths, importKinds, paymentMethods, subscriptionStates, type ImportKind } from "@/shared/platform";
import { kampalaToday } from "@/shared/validate";
import type { readOperations } from "@/server/platformOps";
import { api } from "./console";
import "@/components/supplies.css";

type Data = Awaited<ReturnType<typeof readOperations>>;
type Send = (body: Record<string, unknown>, form?: HTMLFormElement) => void;
interface Props { data: Data; send: Send; busy: boolean }
const fields = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); return Object.fromEntries(new FormData(e.currentTarget)); };
const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="pc-card"><h2>{title}</h2>{children}</section>;
const More = ({ title, children }: { title: string; children: ReactNode }) => <details><summary>{title}</summary>{children}</details>;
const Money = ({ name, label, value }: { name: string; label: string; value?: number }) => <label>{label}<input name={name} required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?" defaultValue={value === undefined ? "" : value / 1000}/></label>;
const good = ["Active", "Paid", "Applied", "Provisioned", "Approved"], poor = ["Past due", "Trial ended", "Rejected", "Cancelled", "Held"];
const Tag = ({ children }: { children: string }) => <span className="lc-status" data-state={good.includes(children) ? "active" : poor.includes(children) ? "terminated" : "draft"}>{children}</span>;

export function Operations({ view }: { view: string }) {
  const query = useQuery({ queryKey: ["platform-ops"], queryFn: () => api<Data>(undefined, "/ops"), retry: false, refetchInterval: 60000 });
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const send: Send = async (body, form) => {
    setBusy(true); setError(""); setNotice("");
    try { await api(body, "/ops"); form?.reset(); setNotice("Saved."); await query.refetch(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  if (query.error) return <p role="alert">{query.error.message}</p>;
  if (!query.data) return <p>Loading…</p>;
  const props = { data: query.data, send, busy };
  return <>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{!query.data.owner && <p>Your account can view everything here and change nothing.</p>}
    <fieldset disabled={!query.data.owner} className="pc-plain">{view === "Registrations" ? <Registrations {...props}/> : view === "Billing" ? <Billing {...props}/> : view === "Growth" ? <Growth {...props}/> : view === "Support" ? <Support {...props}/> : view === "Service" ? <Service {...props}/> : <Team {...props}/>}</fieldset></>;
}

function Registrations({ data, send, busy }: Props) {
  return <Card title="Registrations">
    <div className="pc-row"><div><strong>Public form is {data.registrationsOpen ? "open" : "closed"}</strong><small>{data.registrationsOpen ? "Anyone with the address /register can send a request." : "Open it when you are ready to receive requests at /register."}</small></div>
      <Button disabled={busy} onClick={() => send({ action: "Registrations", open: !data.registrationsOpen })}>{data.registrationsOpen ? "Close form" : "Open form"}</Button></div>
    {!data.registrations.length && <p>No requests yet.</p>}
    {data.registrations.map(r => <article key={r.id + r.revision} className="pc-row" aria-label={r.name}><div><strong>{r.name}</strong> <Tag>{r.status}</Tag><small>{r.contact} · {r.email} · {r.phone} · code {r.slug} · {moment(r.createdAt)}{r.agentId && " · referred by " + data.agents.find(a => a.id === r.agentId)?.name}</small>{r.note && <small>{r.note}</small>}{r.evidence && <small>{r.decidedBy}: {r.evidence}</small>}
      {["Pending", "Verified"].includes(r.status) && <More title={r.status === "Pending" ? "Verify or reject" : "Create or reject"}>
        {r.status === "Verified" && <form onSubmit={e => send({ action: "Provision", id: r.id, revision: r.revision, ...fields(e) })}>
          <label>Organisation code<input name="slug" required maxLength={40} defaultValue={r.slug}/></label><label>Plan<select name="planId">{[<option key="" value="">No plan yet</option>, ...data.plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)]}</select></label>
          <label>Initial password for {r.email}<input name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password"/></label><Button type="submit" appearance="primary" disabled={busy}>Create organisation</Button><small>Share the password privately. No email is sent.</small></form>}
        <form onSubmit={e => { const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"); send({ action, id: r.id, revision: r.revision, ...fields(e) }); }}>
          <label>How you checked, or why not<input name="evidence" required maxLength={300}/></label><div className="pc-actions">{r.status === "Pending" && <Button type="submit" value="Verify" appearance="primary" disabled={busy}>Verify</Button>}<Button type="submit" value="Reject" disabled={busy}>Reject</Button></div></form></More>}</div></article>)}
  </Card>;
}

function Billing({ data, send, busy }: Props) {
  const today = kampalaToday(), plan = (id?: string) => data.plans.find(p => p.id === id)?.name ?? "";
  return <>
    <Card title="Subscriptions"><small>For what organisations pay Lefori. It is separate from their own sales. A late payment is shown here and never switches anyone off by itself.</small>
      {data.organisations.map(o => <article key={o.id + (o.subscription?.revision ?? "")} className="pc-row" aria-label={o.name}><div><strong>{o.name}</strong> <Tag>{o.state}</Tag><small>{o.subscription ? plan(o.subscription.planId) + " · renews " + o.subscription.renewsOn + " · " : ""}{o.usage.users}{o.usage.limit ? " of " + o.usage.limit : ""} {(o.usage.limit ?? o.usage.users) === 1 ? "user" : "users"}</small>
        <More title="Change plan"><form onSubmit={e => send({ action: "Subscribe", tenantId: o.id, revision: o.subscription?.revision, ...fields(e) })}>
          <label>Plan<select name="planId" required defaultValue={o.subscription?.planId ?? ""}><option value="" disabled>Choose</option>{data.plans.filter(p => p.active || p.id === o.subscription?.planId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Status<select name="status" defaultValue={o.subscription?.status}>{subscriptionStates.map(s => <option key={s}>{s}</option>)}</select></label><label>Renews on<input name="renewsOn" type="date" required defaultValue={o.subscription?.renewsOn ?? addMonths(today, 1)}/></label>
          <label>Referred by<select name="agentId" defaultValue={o.subscription?.agentId ?? ""}><option value="">Nobody</option>{data.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><Button type="submit" disabled={busy}>Save subscription</Button></form></More>
        {o.subscription && <More title="Record a payment"><form onSubmit={e => send({ action: "Payment", tenantId: o.id, ...fields(e) }, e.currentTarget)}>
          <Money name="amount" label="Amount (UGX)"/><label>Months paid<input name="months" type="number" min={1} max={60} required defaultValue={1}/></label><label>Received on<input name="day" type="date" required max={today} defaultValue={today}/></label>
          <label>Method<select name="method">{paymentMethods.filter(m => m !== "Provider").map(m => <option key={m}>{m}</option>)}</select></label><label>Reference<input name="reference" required maxLength={100}/></label><Button type="submit" appearance="primary" disabled={busy}>Record payment</Button></form></More>}</div></article>)}</Card>
    <Card title="Plans">{data.plans.map(p => <div key={p.id + String(p.updatedAt)} className="pc-row"><div><strong>{p.name}</strong>{!p.active && <small>Not offered</small>}<small>UGX {ugx(p.price)} a month · {p.userLimit ? "up to " + p.userLimit + " users" : "no user limit"}</small><More title="Edit"><PlanForm plan={p} send={send} busy={busy}/></More></div></div>)}<More title="New plan"><PlanForm send={send} busy={busy}/></More></Card>
    <Card title="Payments">{data.payments.length ? <Table label="Payments" head={["Organisation", "Reference", "Date", "Months", "Method", "By", "UGX"]} rows={data.payments.map(p => [data.organisations.find(o => o.id === p.tenantId)?.name ?? "", p.reference, p.day, p.months, p.method, p.recordedBy, ugx(p.amount)])}/> : <p>No payments yet.</p>}</Card>
    <Card title="Provider messages"><small>{data.health.billing ? "The payment callback is on." : "The payment callback is off. It needs a shared secret on the server."}</small>{!data.events.length && <p>No messages.</p>}
      {data.events.map(v => <div key={v.id + v.status} className="pc-row"><div><strong>{v.id}</strong> <Tag>{v.status}</Tag><small>{moment(v.receivedAt)} · {v.reason}</small>{v.status === "Held" && <More title="Decide"><form onSubmit={e => { const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"); send({ action: "Event", id: v.id, decision, ...fields(e) }); }}>
        <label>Organisation<select name="tenantId">{data.organisations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label><label>Reason to dismiss<input name="reason" maxLength={250}/></label><div className="pc-actions"><Button type="submit" value="Apply" disabled={busy}>Apply payment</Button><Button type="submit" value="Dismiss" disabled={busy}>Dismiss</Button></div></form></More>}</div></div>)}</Card>
  </>;
}
function PlanForm({ plan, send, busy }: { plan?: Data["plans"][number]; send: Send; busy: boolean }) {
  return <form onSubmit={e => { const f = fields(e); send({ action: "Plan", id: plan?.id, ...f, active: f.active === "on" }, plan ? undefined : e.currentTarget); }}><label>Name<input name="name" required maxLength={60} defaultValue={plan?.name}/></label><Money name="price" label="Price a month (UGX)" value={plan?.price}/>
    <label>User limit (empty for none)<input name="userLimit" type="number" min={1} defaultValue={plan?.userLimit ?? ""}/></label><label className="pc-check"><input name="active" type="checkbox" defaultChecked={plan?.active ?? true}/> Offered to organisations</label><Button type="submit" disabled={busy}>Save plan</Button></form>;
}

function Growth({ data, send, busy }: Props) {
  const name = (id: string) => data.agents.find(a => a.id === id)?.name ?? "";
  return <>
    <Card title="From request to payment"><Table label="Funnel" head={["Referred by", "Requests", "Verified", "Created", "Paying"]} rows={data.funnel.map(f => [f.agent, f.registered, f.verified, f.provisioned, f.paying])}/></Card>
    <Card title="Agents">{data.agents.map(a => <div key={a.id + String(a.updatedAt)} className="pc-row"><div><strong>{a.name}</strong>{!a.active && <small>Stopped</small>}<small>{a.contact} · code {a.code} · {a.rate}% of each payment{a.reward ? " · UGX " + ugx(a.reward) + " for a first payment" : ""}</small><More title="Edit"><AgentForm agent={a} send={send} busy={busy}/></More></div></div>)}<More title="New agent"><AgentForm send={send} busy={busy}/></More></Card>
    <Card title="Commissions and rewards">{!data.commissions.length && <p>None earned yet.</p>}{data.commissions.map(c => <article key={c.id + c.status} className="pc-row" aria-label={c.kind + " " + name(c.agentId)}><div><strong>{name(c.agentId)} · UGX {ugx(c.amount)}</strong> <Tag>{c.status}</Tag><small>{c.kind} · {data.organisations.find(o => o.id === c.tenantId)?.name} · {moment(c.createdAt)}{c.reference && " · " + c.reference}</small></div>
      {["Pending", "Approved"].includes(c.status) && <form className="pc-actions" onSubmit={e => { const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"); send({ action: "Commission", id: c.id, decision, ...fields(e) }); }}><input name="reference" maxLength={150} aria-label="Payment reference or reason" placeholder="Reference or reason"/>{c.status === "Pending" ? <><Button type="submit" value="Approve" disabled={busy}>Approve</Button><Button type="submit" value="Reject" disabled={busy}>Reject</Button></> : <Button type="submit" value="Pay" disabled={busy}>Mark paid</Button>}</form>}</article>)}
      <small>Marking paid records that you paid the agent. No money moves from here.</small></Card>
  </>;
}
function AgentForm({ agent, send, busy }: { agent?: Data["agents"][number]; send: Send; busy: boolean }) {
  return <form onSubmit={e => { const f = fields(e); send({ action: "Agent", id: agent?.id, ...f, active: f.active === "on" }, agent ? undefined : e.currentTarget); }}><label>Name<input name="name" required maxLength={100} defaultValue={agent?.name}/></label><label>Contact<input name="contact" required maxLength={150} defaultValue={agent?.contact}/></label><label>Referral code<input name="code" required maxLength={30} defaultValue={agent?.code}/></label>
    <label>Commission %<input name="rate" type="number" min={0} max={50} required defaultValue={agent?.rate ?? 10}/></label><Money name="reward" label="Reward for a first payment (UGX)" value={agent?.reward ?? 0}/><label className="pc-check"><input name="active" type="checkbox" defaultChecked={agent?.active ?? true}/> Earns on new payments</label><Button type="submit" disabled={busy}>Save agent</Button></form>;
}

function Support({ data, send, busy }: Props) {
  const [kind, setKind] = useState<ImportKind>("Items"), [rows, setRows] = useState<Record<string, string>[]>([]), [problem, setProblem] = useState(""), head = importKinds[kind].head as readonly string[];
  const choose = async (file?: File) => {
    setRows([]); setProblem(""); if (!file) return;
    if (file.size > 1_000_000) return setProblem("Choose a CSV under 1 MB.");
    const csv = Papa.parse<Record<string, string>>(await file.text(), { header: true, skipEmptyLines: "greedy" });
    if (csv.errors.length || csv.meta.fields?.join() !== head.join() || !csv.data.length || csv.data.length > 500) return setProblem("Use the template's columns, with 1 to 500 rows: " + head.join(", ") + ".");
    setRows(csv.data);
  };
  return <>
    <Card title="Getting started">{data.organisations.map(o => <div key={o.id} className="pc-row"><div><strong>{o.name}</strong> <small>{o.usage.steps.map(s => (s.done ? "✓ " : "○ ") + s.name).join(" · ")}</small></div><small>{o.usage.lastSignIn ? "Last sign-in " + moment(o.usage.lastSignIn) : "Nobody has signed in"}</small></div>)}</Card>
    <Card title="Prepare an import"><p>Load a list for an organisation. Their administrator reviews it under Organisation modules, and nothing is created until they accept.</p>
      <form onSubmit={e => { const { tenantId, note } = fields(e); send({ action: "Import", kind, rows, tenantId, note }, e.currentTarget); setRows([]); }}>
        <label>Organisation<select name="tenantId" required defaultValue=""><option value="" disabled>Choose</option>{data.organisations.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <label>List<select value={kind} onChange={e => { setKind(e.target.value as ImportKind); setRows([]); }}>{Object.keys(importKinds).map(k => <option key={k}>{k}</option>)}</select></label>
        <a download={kind.toLowerCase() + "-template.csv"} href={"data:text/csv;charset=utf-8," + encodeURIComponent([head, importKinds[kind].example].map(r => r.join(",")).join("\r\n"))}>Download the template</a>
        <label>CSV file<input key={kind} type="file" accept=".csv,text/csv" onChange={e => void choose(e.target.files?.[0])}/></label>{problem && <p role="alert">{problem}</p>}
        {rows.length > 0 && <><p>{rows.length} rows. The first ones:</p><Table label="Preview" head={[...head]} rows={rows.slice(0, 5).map(r => head.map(h => r[h]))}/></>}
        <label>Note for their administrator<input name="note" required maxLength={250}/></label><Button type="submit" appearance="primary" disabled={busy || !rows.length}>Send for review</Button></form></Card>
  </>;
}

function Service({ data, send, busy }: Props) {
  const h = data.health, late = !h.jobs || Date.now() - new Date(h.jobs).getTime() > 300_000, name = (id: string | null) => data.organisations.find(o => o.id === id)?.name ?? "";
  return <>
    <Card title="Health"><Table label="Health" head={["Check", "State"]} rows={[["Database", "Answers in " + h.latency + " ms"], ["Database version", h.migrations + " changes applied" + (h.latest ? ", latest from " + moment(h.latest) : "")], ["Background work", h.jobsIdle ? "Idle · no pending work at last check" : late ? "Has not run in the last five minutes" : "Last ran " + moment(h.jobs!)], ["Email service", h.mail ? "Connected" : "Not connected"], ["Emails that failed", data.organisations.reduce((n, o) => n + o.usage.failed, 0)], ["Linked transfers on the way", data.moving]]}/></Card>
    <Card title="Usage"><Table label="Usage" head={["Organisation", "Status", "Users", "Staff", "Files", "Emails today"]} rows={data.organisations.map(o => [o.name, o.status, o.usage.users + (o.usage.limit ? " / " + o.usage.limit : ""), o.usage.staff, o.usage.files, o.usage.emails])}/></Card>
    <Card title="Faults">{h.errors.length ? <Table label="Faults" head={["Kind", "Place", "Times", "Last seen"]} rows={h.errors.map(e => [e.name, e.place, e.times, moment(e.lastAt)])}/> : <p>No faults recorded.</p>}<small>Counts only. The details stay in the server log, because they can quote people&apos;s data.</small></Card>
    <Card title="Links between organisations">{!data.links.length && <p>No active links.</p>}{data.links.map(l => <div key={l.id} className="pc-row"><div><strong>{name(l.member)} shares with {name(l.holder)}</strong><small>{l.grants.map(areaName).join(", ")}{l.since && " · since " + moment(l.since)}</small></div><form className="pc-actions" onSubmit={e => send({ action: "End link", id: l.id, ...fields(e) })}><input name="reason" required maxLength={250} aria-label="Reason to end the link" placeholder="Reason"/><Button type="submit" disabled={busy}>End link</Button></form></div>)}</Card>
  </>;
}

function Team({ data, send, busy }: Props) {
  return <>
    <Card title="Platform accounts">{data.team.map(p => <div key={p.id + p.role + p.disabled} className="pc-row"><div><strong>{p.email}</strong><small>{p.disabled ? "Disabled" : p.role === "owner" ? "Manages everything" : "Views only"}</small></div>{p.id !== data.me && <form className="pc-actions" onSubmit={e => { const f = fields(e); send({ action: "Team", id: p.id, role: f.access === "disabled" ? p.role : f.access, disabled: f.access === "disabled" }); }}>
      <select name="access" aria-label={"Access for " + p.email} defaultValue={p.disabled ? "disabled" : p.role}><option value="owner">Manages everything</option><option value="monitor">Views only</option><option value="disabled">Disabled</option></select><Button type="submit" disabled={busy}>Save</Button></form>}</div>)}
      <More title="Add an account"><form onSubmit={e => send({ action: "Team", ...fields(e) }, e.currentTarget)}><label>Email<input name="email" type="email" required maxLength={90} autoComplete="off"/></label><label>Access<select name="role" defaultValue="monitor"><option value="monitor">Views only</option><option value="owner">Manages everything</option></select></label><label>Initial password<input name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password"/></label><Button type="submit" disabled={busy}>Add account</Button></form></More></Card>
    <Card title="Platform audit">{data.audit.length ? data.audit.map(a => <div key={a.id} className="pc-row"><div><strong>{a.action} · {a.subject}</strong><small>{a.detail}</small></div><small>{a.actor} · {moment(a.createdAt)}</small></div>) : <p>Nothing recorded yet.</p>}</Card>
  </>;
}
