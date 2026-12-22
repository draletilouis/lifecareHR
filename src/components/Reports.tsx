"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { useUser } from "./AppShell";
import { Shell } from "./Supplies";
import { moment, useRegister } from "./useRegister";
import { request } from "@/lib/api";
import { frequencies, type ReportTable } from "@/shared/reports";
import { kampalaToday } from "@/shared/validate";
import type { readReports } from "@/server/reports";
import "./workspace.css";
import "./supplies.css";
import "./register.css";

type Data = Extract<Awaited<ReturnType<typeof readReports>>, { reports: unknown }>;
type Schedule = Data["schedules"][number];
type Act = (body: Record<string, unknown>) => void;

export function Reports() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("reports");
  const [view, setView] = useState(params.get("view") ?? "Reports"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading reports…</p>;
  const find = (...parts: string[]) => parts.join(" ").toLowerCase().includes(search.toLowerCase()), nameOf = (id: string) => data.reports.find(r => r.id === id)?.name ?? "Report not available to you";
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => { if (body.action !== "Seen") { setView("Schedules"); select(id); } } });
  const report = data.reports.find(r => r.id === selected), schedule = data.schedules.find(s => s.id === selected), run = data.runs.find(r => r.id === selected);
  const open = (id: string, unread: boolean) => { select(id); if (unread) act({ action: "Seen", id }); };
  const shared = { data, act, busy: mutation.isPending };
  return <Shell title="Reports" refresh={() => void query.refetch()} filters={["Reports", "Received", "Schedules"]} view={view} setView={v => { setView(v); select(""); }}
    counts={{ Reports: data.reports.length, Received: data.runs.filter(r => r.unread).length, Schedules: data.schedules.length }} search={search} setSearch={setSearch}
    onNew={view === "Schedules" ? () => select("new") : undefined} newLabel="New schedule" selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}{selected === "new" ? <ScheduleForm {...shared}/> : report ? <Live key={report.id} report={report}/> :
      schedule ? <Card key={schedule.id + schedule.revision + schedule.status} s={schedule} {...shared}/> : run ? <><h2>{run.name}</h2><small>Ran {moment(run.createdAt)}</small><Result r={run.content}/><Files query={"run=" + run.id}/></> : <p>This record is no longer listed.</p>}</>}>
    {view === "Reports" && data.reports.filter(r => find(r.name, r.description)).map(r => <button key={r.id} aria-pressed={selected === r.id} onClick={() => select(r.id)}><span><strong>{r.name}</strong><small>{r.description}</small></span><span><small>{r.dated ? "By period" : "As at today"}</small></span></button>)}
    {view === "Received" && <>{!data.runs.length && <p>Nothing received yet. Scheduled reports sent to you appear here.</p>}{data.runs.filter(r => find(r.name, r.content.period)).map(r =>
      <button key={r.id} aria-pressed={selected === r.id} onClick={() => open(r.id, r.unread)}><span><small>{r.day}</small><strong>{r.name}</strong><small>{r.content.period}</small></span><span>{r.unread && <span className="lc-status" data-state="draft">New</span>}</span></button>)}</>}
    {view === "Schedules" && <>{!data.schedules.length && <p>No schedules yet. A schedule runs a report by itself and delivers it to the people you choose.</p>}{data.schedules.filter(s => find(s.name, s.ownerName)).map(s =>
      <button key={s.id} aria-pressed={selected === s.id} onClick={() => select(s.id)}><span><small>{nameOf(s.report)} · {s.ownerName}</small><strong>{s.name}</strong><small>{s.frequency}{s.status === "Active" ? " · next " + s.nextOn : " · " + s.reason}</small></span>
        <span><span className="lc-status" data-state={s.status === "Active" ? "active" : "terminated"}>{s.status}</span></span></button>)}</>}
  </Shell>;
}

const show = (c: string | number) => typeof c === "number" ? c.toLocaleString("en-GB", { maximumFractionDigits: 3 }) : c;
function Result({ r }: { r: ReportTable }) {
  const numeric = r.head.map((_, i) => r.rows.some(row => typeof row[i] === "number"));
  const cells = (row: (string | number)[]) => row.map((c, i) => <td key={i} className={numeric[i] ? "num" : ""}>{show(c)}</td>);
  return <><p>{r.period}</p>{!r.rows.length ? <p>Nothing to report for this period.</p> : <div className="sp-scroll"><table className="sp-table" aria-label={r.title}>
    <thead><tr>{r.head.map((h, i) => <th key={h} className={numeric[i] ? "num" : ""}>{h}</th>)}</tr></thead><tbody>{r.rows.map((row, i) => <tr key={i}>{cells(row)}</tr>)}</tbody>
    {r.total && <tfoot><tr style={{ fontWeight: 600 }}>{cells(r.total)}</tr></tfoot>}</table></div>}</>;
}
function Files({ query }: { query: string }) {
  return <div className="ws-bar" style={{ justifyContent: "flex-start" }}>{[["csv", "CSV"], ["xlsx", "Excel"], ["pdf", "PDF"]].map(([format, label]) =>
    <Button key={format} as="a" href={"/api/reports/export?format=" + format + "&" + query} download>{label}</Button>)}</div>;
}
function Live({ report }: { report: Data["reports"][number] }) {
  const today = kampalaToday(), [from, setFrom] = useState(today.slice(0, 8) + "01"), [to, setTo] = useState(today);
  const range = "report=" + report.id + "&from=" + from + "&to=" + to, ready = !!from && !!to && from <= to;
  const result = useQuery({ queryKey: ["reports", "live", range], queryFn: () => request<ReportTable>("/api/reports?" + range), enabled: ready });
  return <><h2>{report.name}</h2><p>{report.description}</p>
    {report.dated && <div className="rg-pair"><label>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)}/></label></div>}
    {!ready ? <p role="alert">Choose a first date before the last.</p> : result.error ? <p role="alert">{result.error.message}</p> : !result.data ? <p>Preparing the report…</p> : <><Files query={range}/><Result r={result.data}/></>}</>;
}

function ScheduleForm({ s, data, act, busy }: { s?: Schedule; data: Data; act: Act; busy: boolean }) {
  const user = useUser(), [report, setReport] = useState(s?.report ?? data.reports[0]?.id ?? "");
  return <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget);
    act({ action: "Save", ...s && { id: s.id, revision: s.revision }, name: f.get("name"), report, frequency: f.get("frequency"), startOn: f.get("startOn"), recipients: f.getAll("recipients"), email: f.get("email") === "on" }); }}>
    <label>Name<input name="name" required maxLength={100} defaultValue={s?.name}/></label>
    <label>Report<select value={report} onChange={e => setReport(e.target.value)}>{data.reports.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
    <div className="rg-pair"><label>Runs<select name="frequency" defaultValue={s?.frequency ?? "Monthly"}>{frequencies.map(f => <option key={f}>{f}</option>)}</select></label>
      <label>First on<input name="startOn" type="date" required min={kampalaToday()} defaultValue={s && s.startOn >= kampalaToday() ? s.startOn : kampalaToday()}/></label></div>
    <fieldset className="rg-lines"><legend>Deliver to</legend>{data.people.filter(p => p.reports.includes(report)).map(p => <label key={p.id} className="rg-check"><input type="checkbox" name="recipients" value={p.id} defaultChecked={s ? s.recipients.includes(p.id) : p.id === user.id}/>{p.name}</label>)}</fieldset>
    {data.email && <label className="rg-check"><input type="checkbox" name="email" defaultChecked={s?.email}/>Also send an email saying the report is ready</label>}
    <Button type="submit" appearance="primary" disabled={busy}>Save schedule</Button><small>Only people who may open this report are listed. It covers the completed day, week or month before each run, and uses your access.</small>
  </form>;
}
function Card({ s, data, act, busy }: { s: Schedule; data: Data; act: Act; busy: boolean }) {
  return <><small>{s.frequency} · owned by {s.ownerName}</small><h2>{s.name}</h2>
    <p>{s.status === "Active" ? "Next run " + s.nextOn : "Stopped: " + s.reason}</p>
    <Button disabled={busy} onClick={() => act({ action: s.status === "Active" ? "Stop" : "Restart", id: s.id, revision: s.revision })}>{s.status === "Active" ? "Stop schedule" : "Restart schedule"}</Button>
    {data.reports.some(r => r.id === s.report) && <details><summary>Edit schedule</summary><ScheduleForm s={s} data={data} act={act} busy={busy}/></details>}</>;
}
