"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { Shell } from "../Supplies";
import { moment, plural, useRegister, values } from "../useRegister";
import { caseOpen, exitQuestions, exitReasons, stepOwners } from "@/shared/hr";
import type { readLifecycle } from "@/server/lifecycle";
import { History, Reason, Status } from "./Performance";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readLifecycle>>;
type Case = Data["cases"][number];
type Act = (body: Record<string, unknown>) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const tone = (s: string) => s === "Finished" ? "active" : ["Withdrawn", "Cancelled"].includes(s) ? "terminated" : "draft";

export function Lifecycle() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("lifecycle", ["hr-queue", "employees"]);
  const [view, setView] = useState("Open"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading joining and leaving…</p>;
  const filters: Record<string, (c: Case) => boolean> = { Open: c => caseOpen(c.status), Joining: c => c.kind === "Joining", Leaving: c => c.kind === "Leaving", Closed: c => !caseOpen(c.status) };
  const rows = data.cases.filter(filters[view] ?? (() => false)).filter(c => [c.no, c.person, c.personNo, c.kind, c.status].join(" ").toLowerCase().includes(search.toLowerCase()));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) }), shared = { data, act, busy: mutation.isPending }, c = data.cases.find(x => x.id === selected);
  return <Shell title="Joining & leaving" refresh={() => void query.refetch()} filters={[...Object.keys(filters), ...data.hr ? ["Checklists"] : []]} view={view} setView={v => { setView(v); select(""); mutation.reset(); }} search={search} setSearch={setSearch}
    counts={Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.cases.filter(f).length]))} onNew={data.hr || data.canResign ? () => select("new") : undefined} newLabel={data.hr ? "Start" : "Resign"} selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}{selected === "new" ? <New {...shared}/> : c ? <Detail key={c.id + c.revision} c={c} {...shared}/> : <p>This record is no longer listed.</p>}</>}>
    {view === "Checklists" && data.templates ? <div className="rg-body">{!selected && mutation.error && <p role="alert">{mutation.error.message}</p>}{!selected && mutation.isSuccess && <p role="status">Checklist saved. It applies to records started from now on.</p>}<Template kind="Joining" steps={data.templates.Joining} act={act} busy={mutation.isPending}/><Template kind="Leaving" steps={data.templates.Leaving} act={act} busy={mutation.isPending}/></div>
      : <>{!rows.length && <p>Nothing here.</p>}{rows.map(x => { const left = x.steps.filter(s => !s.done).length; return <button key={x.id} aria-pressed={selected === x.id} onClick={() => select(x.id)}>
        <span><small>{x.no} · {x.kind}{x.reason && x.kind === "Leaving" && " · " + x.reason}</small><strong>{x.own ? "Me" : x.person}</strong><small>{x.job} · {x.kind === "Joining" ? "first" : "last"} day {x.day}</small></span>
        <span><Status state={tone(x.status)}>{x.status}</Status>{x.status === "Open" && <small>{left ? plural(left, "step") + " left" : "Ready to finish"}</small>}</span></button>; })}</>}
  </Shell>;
}

function Resign({ act, busy, today }: { act: Act; busy: boolean; today: string }) {
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Resign", ...values(e.currentTarget) }); }}><label>Last working day<input name="day" type="date" required min={today}/></label><label>Letter<textarea name="letter" required rows={6} maxLength={4000}/></label>
    <Button type="submit" appearance="primary" disabled={busy}>Send resignation</Button><small>HR reads it. You can withdraw it until HR accepts.</small></form>;
}
function New({ data, act, busy }: Panel) {
  const [kind, setKind] = useState("Joining");
  if (!data.hr) return <Resign act={act} busy={busy} today={data.today}/>;
  return <><form onSubmit={e => { e.preventDefault(); act({ action: "Start", ...values(e.currentTarget) }); }}>
    <label>What<select name="kind" value={kind} onChange={e => setKind(e.target.value)}><option value="Joining">Joining: induction</option><option value="Leaving">Leaving: exit</option></select></label>
    <label>Employee<select name="employee" required defaultValue=""><option value="" disabled>Choose</option>{data.people.filter(p => kind === "Joining" || p.id !== data.me).map(p => <option key={p.id} value={p.id}>{p.no} · {p.name}</option>)}</select></label>
    {kind === "Leaving" && <label>Reason<select name="reason">{exitReasons.map(r => <option key={r}>{r}</option>)}</select></label>}
    <label>{kind === "Joining" ? "First day" : "Last day"}<input name="day" type="date" required defaultValue={data.today}/></label><Button type="submit" appearance="primary" disabled={busy}>Start</Button></form>
    {data.canResign && <details><summary>Send my own resignation</summary><Resign act={act} busy={busy} today={data.today}/></details>}</>;
}

function Detail({ c, data, act, busy }: Panel & { c: Case }) {
  const base = { id: c.id, revision: c.revision }, decides = data.hr && !(c.own && c.kind === "Leaving"), open = c.status === "Open", left = c.steps.filter(s => !s.done).length;
  const may = (owner: string) => data.hr || (owner === "Manager" && c.manager) || (owner === "Employee" && c.own);
  return <><small>{c.no} · {c.personNo} · {c.job}</small><h2>{c.person}</h2><p><Status state={tone(c.status)}>{c.status}</Status> {c.kind === "Joining" ? "First day " : "Last day "}{c.day}{c.reason && c.kind === "Leaving" && " · " + c.reason}</p>
    {c.letter && <><h2>Letter</h2><p style={{ whiteSpace: "pre-wrap" }}>{c.letter}</p></>}
    {c.status === "Requested" && decides && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Accept", ...values(e.currentTarget) }); }}><label>Agreed last day<input name="day" type="date" required defaultValue={c.day}/></label><Button type="submit" appearance="primary" disabled={busy}>Accept resignation</Button><small>Starts the leaving checklist.</small></form>}
    {c.status === "Requested" && c.own && <Reason label="Reason" button="Withdraw resignation" busy={busy} send={v => act({ ...base, action: "Withdraw", ...v })}/>}
    {c.steps.length > 0 && <><h2>Checklist · {c.steps.length - left} of {c.steps.length}</h2>{[...c.steps].sort((a, b) => a.due.localeCompare(b.due)).map(s => <label key={s.key} className="rg-check"><input type="checkbox" checked={!!s.done} disabled={busy || !open || !may(s.owner)} onChange={e => act({ ...base, action: "Step", key: s.key, done: e.target.checked })}/>
      <span>{s.title}<small style={{ display: "block" }}>{s.owner} · {s.done ? "done by " + s.done.by + ", " + moment(s.done.at) : (s.due < data.today && open ? "overdue since " : "due ") + s.due}</small></span></label>)}</>}
    {open && data.hr && <details><summary>Add a step</summary><form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Add step", ...values(e.currentTarget) }); }}><label>Step<input name="title" required maxLength={160}/></label><div className="rg-pair"><label>Who<select name="owner">{stepOwners.map(o => <option key={o}>{o}</option>)}</select></label><label>Due<input name="due" type="date" required defaultValue={c.day}/></label></div><Button type="submit" disabled={busy}>Add step</Button></form></details>}
    {c.kind === "Leaving" && (c.interview || (open && (data.hr || c.own))) && <><h2>Exit interview</h2>
      {c.interview && <>{exitQuestions.filter(([k]) => c.interview!.answers[k]).map(([k, q]) => <div key={k} className="ws-event"><small>{q}</small><p>{c.interview!.answers[k]}</p></div>)}<small>Written by {c.interview.by}, {moment(c.interview.at)}</small></>}
      {open && (data.hr || c.own) && <details><summary>{c.interview ? "Change the answers" : "Write the answers"}</summary><form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Interview", answers: values(e.currentTarget) }); }}>{exitQuestions.map(([k, q]) => <label key={k}>{q}<textarea name={k} rows={2} maxLength={2000} defaultValue={c.interview?.answers[k]}/></label>)}<Button type="submit" disabled={busy}>Save answers</Button></form></details>}
      <small>Only the employee and HR read this.</small></>}
    {open && decides && <>{c.kind === "Leaving" && c.account && <p>This person can still sign in. An administrator blocks the account under Users.</p>}
      <div className="ws-bar"><Button appearance="primary" disabled={busy || left > 0 || (c.kind === "Leaving" && c.day > data.today)} onClick={() => act({ ...base, action: "Finish" })}>{c.kind === "Leaving" ? "Finish and end employment" : "Finish induction"}</Button></div></>}
    {caseOpen(c.status) && decides && <details><summary>Cancel this record</summary><Reason label="Reason" button="Cancel record" busy={busy} send={v => act({ ...base, action: "Cancel", ...v })}/></details>}
    <History list={c.history}/></>;
}

function Template({ kind, steps, act, busy }: { kind: string; steps: { title: string; owner: string; days: number }[]; act: Act; busy: boolean }) {
  const [rows, set] = useState(steps.map((s, key) => ({ ...s, key, days: String(s.days) }))), change = (key: number, field: string, v: string) => set(rows.map(r => r.key === key ? { ...r, [field]: v } : r));
  return <form aria-label={kind + " checklist"} onSubmit={e => { e.preventDefault(); act({ action: "Template", kind, steps: rows }); }}><fieldset className="rg-lines"><legend>{kind} checklist</legend>
    {rows.map((r, i) => <div key={r.key} className="rg-pair" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", alignItems: "end" }}><label style={{ gridColumn: "span 2" }}>Step {i + 1}<input required maxLength={160} value={r.title} onChange={e => change(r.key, "title", e.target.value)}/></label>
      <label>Who<select value={r.owner} onChange={e => change(r.key, "owner", e.target.value)}>{stepOwners.map(o => <option key={o}>{o}</option>)}</select></label><label>Days<input type="number" min={-365} max={365} required value={r.days} onChange={e => change(r.key, "days", e.target.value)}/></label>
      <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove step " + (i + 1)} disabled={rows.length === 1} onClick={() => set(rows.filter(x => x !== r))}/></div>)}
    <Button size="small" icon={<Add20Regular/>} disabled={rows.length > 39} onClick={() => set([...rows, { key: Math.max(...rows.map(r => r.key)) + 1, title: "", owner: "HR", days: "0" }])}>Add step</Button></fieldset>
    <small>Days count from the {kind === "Joining" ? "first" : "last"} day. A minus means before it.</small><div className="ws-bar"><Button type="submit" appearance="primary" disabled={busy}>Save {kind.toLowerCase()} checklist</Button></div></form>;
}
