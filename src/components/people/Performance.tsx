"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { Shell, Table } from "../Supplies";
import { moment, plural, useRegister, values } from "../useRegister";
import { defaultCriteria, goalKinds, measureProgress, reviewOpen, scoreNames, type Assessment, type HrEvent } from "@/shared/hr";
import type { readPerformance } from "@/server/performance";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readPerformance>>;
type Goal = Data["goals"][number];
type Review = Data["reviews"][number];
type Cycle = Data["cycles"][number];
type Act = (body: Record<string, unknown>) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const tone = (s: string) => ["Agreed", "Shared", "Acknowledged", "Open"].includes(s) ? "active" : s === "Cancelled" ? "terminated" : "draft";
export const History = ({ list }: { list: HrEvent[] }) => <><h2>History</h2>{[...list].reverse().map((h, i) => <div key={i} className="ws-event"><small>{moment(h.at)} · {h.action} · {h.by}</small>{h.note && <p>{h.note}</p>}</div>)}</>;
export const Status = ({ children, state }: { children: string; state?: string }) => <span className="lc-status" data-state={state ?? tone(children)}>{children}</span>;
/** A form whose one text field gives the reason for an action. */
export function Reason({ label, button, busy, send, name = "note", primary }: { label: string; button: string; busy: boolean; send: (v: Record<string, string>) => void; name?: string; primary?: boolean }) {
  return <form onSubmit={e => { e.preventDefault(); send(values(e.currentTarget)); }}><label>{label}<input name={name} required maxLength={250}/></label><Button type="submit" appearance={primary ? "primary" : "secondary"} disabled={busy}>{button}</Button></form>;
}

export function Performance() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("performance", ["hr-queue"]);
  const [view, setView] = useState("To do"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState(""), [cycle, setCycle] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading performance…</p>;
  const isOpen = (id: string) => data.cycles.some(c => c.id === id && c.status === "Open"), current = cycle || data.cycles.find(c => c.status === "Open")?.id || data.cycles[0]?.id || "";
  const todoGoal = (g: Goal) => g.can && g.status === "Proposed" && isOpen(g.cycleId);
  const todoReview = (r: Review) => r.own ? r.status === "Shared" || (r.status === "Self assessment" && isOpen(r.cycleId)) : (r.status === "Manager review" && r.can) || (r.status === "HR check" && data.hr && !r.reviewedByMe);
  const manages = data.people.some(p => p.manage), views = ["To do", "Goals", "Reviews", ...manages ? ["Scorecard"] : [], ...data.hr ? ["Cycles"] : []];
  const match = (...v: string[]) => v.join(" ").toLowerCase().includes(search.toLowerCase());
  const goals = data.goals.filter(g => view === "To do" ? todoGoal(g) : view === "Goals" && g.cycleId === current).filter(g => match(g.person, g.title, g.status, g.kind));
  const reviews = data.reviews.filter(r => view === "To do" ? todoReview(r) : view === "Reviews" && r.cycleId === current).filter(r => match(r.person, r.status));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) }), shared = { data, act, busy: mutation.isPending };
  const goal = data.goals.find(g => g.id === selected), review = data.reviews.find(r => r.id === selected), chosen = data.cycles.find(c => c.id === selected);
  const openCycle = data.cycles.some(c => c.status === "Open"), makes = view === "Cycles" ? data.hr : openCycle;
  return <Shell title="Performance" refresh={() => void query.refetch()} filters={views} view={view} setView={v => { setView(v); select(""); }} search={search} setSearch={setSearch}
    counts={{ "To do": data.goals.filter(todoGoal).length + data.reviews.filter(todoReview).length }} onNew={makes ? () => select(view === "Cycles" ? "new-cycle" : "new") : undefined} newLabel={view === "Cycles" ? "New cycle" : "New goal"} selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}
      {selected === "new" ? <GoalForm {...shared}/> : selected === "new-cycle" ? <CycleForm {...shared}/> : goal ? <GoalDetail key={goal.id + goal.revision} g={goal} {...shared}/> : review ? <ReviewDetail key={review.id + review.revision} r={review} {...shared}/>
        : chosen ? <CycleDetail key={chosen.id + chosen.revision} c={chosen} {...shared}/> : <p>This record is no longer listed.</p>}</>}>
    {["Goals", "Reviews", "Scorecard"].includes(view) && data.cycles.length > 0 && <div className="rg-body"><label>Cycle<select value={current} onChange={e => { setCycle(e.target.value); select(""); }}>{data.cycles.map(c => <option key={c.id} value={c.id}>{c.name}{c.status === "Closed" ? " (closed)" : ""}</option>)}</select></label></div>}
    {view === "Scorecard" ? <Scorecard data={data} cycle={data.cycles.find(c => c.id === current)} match={match}/> : view === "Cycles" ? <>{!data.cycles.length && <p>No review cycles yet. Create one to set goals and start reviews.</p>}
      {data.cycles.filter(c => match(c.name)).map(c => <button key={c.id} aria-pressed={selected === c.id} onClick={() => select(c.id)}><span><strong>{c.name}</strong><small>{c.starts} to {c.ends} · {plural(data.reviews.filter(r => r.cycleId === c.id).length, "review")}</small></span><Status state={c.status === "Open" ? "active" : "draft"}>{c.status}</Status></button>)}</>
      : <>{!goals.length && !reviews.length && <p>{!data.cycles.length ? "HR has not opened a review cycle yet." : view === "To do" ? "Nothing is waiting for you." : "Nothing to show in this cycle."}</p>}
        {reviews.map(r => <button key={r.id} aria-pressed={selected === r.id} onClick={() => select(r.id)}><span><small>Review · {data.cycles.find(c => c.id === r.cycleId)?.name}</small><strong>{r.own ? "My review" : r.person}</strong></span>
          <span><Status>{r.status}</Status>{r.result && <small>{r.result.rating} of 5</small>}</span></button>)}
        {goals.map(g => <button key={g.id} aria-pressed={selected === g.id} onClick={() => select(g.id)}><span><small>{g.kind} · {g.employee === data.me ? "Mine" : g.person} · due {g.due}</small><strong>{g.title}</strong></span>
          <span><Status>{g.status}</Status><small>{g.progress}%</small></span></button>)}</>}
  </Shell>;
}

function Scorecard({ data, cycle, match }: { data: Data; cycle?: Cycle; match: (...v: string[]) => boolean }) {
  if (!cycle) return <p>No review cycles yet.</p>;
  const list = data.reviews.filter(r => r.cycleId === cycle.id && match(r.person)), done = list.filter(r => r.result);
  if (!list.length) return <p>No reviews in this cycle yet.</p>;
  return <div className="rg-body"><Table label="Scorecard" head={["Employee", "Stage", ...cycle.criteria.map(c => c.name + " (" + c.weight + "%)"), "Goals", "Rating"]}
    rows={list.map(r => [r.person, r.status, ...cycle.criteria.map(c => r.manager?.scores[c.key] ?? "–"), r.result?.goals ?? "–", r.result?.rating ?? "–"])}/>
    <small>{done.length} of {list.length} scored{done.length > 0 && " · average " + (done.reduce((n, r) => n + r.result!.rating, 0) / done.length).toFixed(1)}. Goals count for {cycle.goalShare}% of the rating.</small></div>;
}

function GoalForm({ g, data, act, busy }: Panel & { g?: Goal }) {
  const cycles = data.cycles.filter(c => c.status === "Open"), [kind, setKind] = useState(g?.kind ?? "Goal"), [cycle, setCycle] = useState(g?.cycleId ?? cycles[0]?.id ?? "");
  const [rows, set] = useState(g?.measures.length ? g.measures.map((m, key) => ({ key, name: m.name, unit: m.unit, start: String(m.start), target: String(m.target) })) : [{ key: 0, name: "", unit: "", start: "0", target: "" }]);
  const c = cycles.find(x => x.id === cycle), change = (key: number, field: string, v: string) => set(rows.map(r => r.key === key ? { ...r, [field]: v } : r)), shown = kind === "KPI" ? rows.slice(0, 1) : rows;
  const people = data.people.filter(p => p.active);
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Goal", ...g && { id: g.id, revision: g.revision }, ...values(e.currentTarget), kind, cycleId: cycle, measures: kind === "Goal" ? [] : shown }); }}>
    {!g && <div className="rg-pair"><label>For<select name="employee" required defaultValue={data.me || ""}>{!data.me && <option value="" disabled>Choose</option>}{people.map(p => <option key={p.id} value={p.id}>{p.id === data.me ? "Me" : p.name}</option>)}</select></label>
      <label>Cycle<select value={cycle} onChange={e => setCycle(e.target.value)}>{cycles.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label></div>}
    <label>Title<input name="title" required maxLength={160} defaultValue={g?.title}/></label>
    <div className="rg-pair"><label>Type<select value={kind} onChange={e => setKind(e.target.value)}>{goalKinds.map(k => <option key={k}>{k}</option>)}</select></label>
      <label>Due<input name="due" type="date" required min={c?.starts} max={c?.ends} defaultValue={g?.due ?? c?.ends}/></label>
      <label>Weight<input name="weight" type="number" required min={1} max={100} defaultValue={g?.weight ?? 20}/></label></div>
    <label>Details<textarea name="detail" rows={2} maxLength={1000} defaultValue={g?.detail}/></label>
    {kind !== "Goal" && <fieldset className="rg-lines"><legend>{kind === "KPI" ? "Measure" : "Key results"}</legend>{shown.map((r, i) => <div key={r.key} className="rg-pair" style={{ alignItems: "end" }}>
      <label>{kind === "KPI" ? "Name" : "Key result " + (i + 1)}<input required maxLength={120} value={r.name} onChange={e => change(r.key, "name", e.target.value)}/></label>
      <label>Unit<input maxLength={20} value={r.unit} onChange={e => change(r.key, "unit", e.target.value)}/></label>
      <label>From<input required inputMode="decimal" value={r.start} onChange={e => change(r.key, "start", e.target.value)}/></label><label>To<input required inputMode="decimal" value={r.target} onChange={e => change(r.key, "target", e.target.value)}/></label>
      {kind === "OKR" && rows.length > 1 && <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove key result " + (i + 1)} onClick={() => set(rows.filter(x => x !== r))}/>}</div>)}
      {kind === "OKR" && rows.length < 6 && <Button size="small" icon={<Add20Regular/>} onClick={() => set([...rows, { key: Math.max(...rows.map(r => r.key)) + 1, name: "", unit: "", start: "0", target: "" }])}>Add key result</Button>}</fieldset>}
    <Button type="submit" appearance="primary" disabled={busy}>Save goal</Button><small>A goal you set for yourself waits for your manager. Weights compare a person&apos;s goals with each other.</small>
  </form>;
}

function GoalDetail({ g, data, act, busy }: Panel & { g: Goal }) {
  const base = { id: g.id, revision: g.revision }, own = g.employee === data.me, live = data.cycles.some(c => c.id === g.cycleId && c.status === "Open") && !data.reviews.some(r => r.cycleId === g.cycleId && r.employee === g.employee && !["Self assessment", "Manager review"].includes(r.status));
  return <>
    <small>{g.kind} · {g.person} · weight {g.weight} · due {g.due}</small><h2>{g.title}</h2><p><Status>{g.status}</Status> {g.progress}% achieved</p>{g.detail && <p>{g.detail}</p>}
    {g.measures.length > 0 && <Table label="Measures" head={["Measure", "Unit", "From", "To", "Now", "Achieved"]} rows={g.measures.map(m => [m.name, m.unit, m.start, m.target, m.current, measureProgress(m) + "%"])}/>}
    {live && g.can && g.status === "Proposed" && <div className="ws-bar"><Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Agree" })}>Agree goal</Button></div>}
    {live && g.status === "Agreed" && <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); act({ ...base, action: "Progress", note: f.get("note"), progress: f.get("progress"), current: f.getAll("current") }); }}>
      {g.kind === "Goal" ? <label>Progress %<input name="progress" type="number" min={0} max={100} required defaultValue={g.progress}/></label> : <div className="rg-pair">{g.measures.map((m, i) => <label key={i}>{m.name} now{m.unit && " (" + m.unit + ")"}<input name="current" required inputMode="decimal" defaultValue={m.current}/></label>)}</div>}
      <label>What changed<input name="note" required maxLength={500}/></label><Button type="submit" appearance="primary" disabled={busy}>Record progress</Button></form>}
    {live && ["Proposed", "Agreed"].includes(g.status) && (g.can || (own && g.status === "Proposed")) && <><details><summary>Edit goal</summary><GoalForm g={g} data={data} act={act} busy={busy}/></details>
      <details><summary>Cancel goal</summary><Reason label="Reason" button="Cancel goal" busy={busy} send={v => act({ ...base, action: "Cancel goal", ...v })}/></details></>}
    <History list={g.history}/>
  </>;
}

function Scores({ title, a, cycle }: { title: string; a: Assessment | null; cycle: Cycle }) {
  if (!a) return null;
  return <><h2>{title}</h2><Table label={title} head={["Scorecard line", "Weight", "Score"]} rows={cycle.criteria.map(c => [c.name, c.weight + "%", a.scores[c.key] ? a.scores[c.key] + " · " + scoreNames[a.scores[c.key]] : "–"])}/>{a.comment && <p>{a.comment}</p>}<small>{a.by}{!a.submitted && " · draft"}</small></>;
}
function AssessForm({ cycle, saved, action, act, busy, base }: { cycle: Cycle; saved: Assessment | null; action: string; act: Act; busy: boolean; base: object }) {
  return <form onSubmit={e => {
    e.preventDefault(); const f = values(e.currentTarget), submit = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "submit";
    act({ ...base, action, submit, comment: f.comment, scores: Object.fromEntries(cycle.criteria.filter(c => f[c.key]).map(c => [c.key, f[c.key]])) });
  }}><h2>{action === "Self" ? "Your self assessment" : "Your assessment"}</h2>
    {cycle.criteria.map(c => <label key={c.key}>{c.name} · {c.weight}%<select name={c.key} defaultValue={saved?.scores[c.key] ?? ""}><option value="">Not scored</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} · {scoreNames[n]}</option>)}</select></label>)}
    <label>Comment<textarea name="comment" rows={4} maxLength={3000} defaultValue={saved?.comment}/></label>
    <div className="ws-bar"><Button type="submit" value="submit" appearance="primary" disabled={busy}>Submit</Button><Button type="submit" value="draft" disabled={busy}>Save draft</Button></div></form>;
}

function ReviewDetail({ r, data, act, busy }: Panel & { r: Review }) {
  const base = { id: r.id, revision: r.revision }, cycle = data.cycles.find(c => c.id === r.cycleId)!, goals = data.goals.filter(g => g.cycleId === r.cycleId && g.employee === r.employee && g.status === "Agreed"), live = cycle.status === "Open";
  const steps: Record<string, string> = { "Self assessment": r.own ? "Score yourself and submit." : "Waiting for " + r.person + " to write a self assessment.", "Manager review": r.own ? "Your manager is reviewing." : "Score each line and submit.", "HR check": r.own ? "HR is checking the review." : r.reviewedByMe ? "Someone else in HR checks the review you scored." : "Check the scores, then share or return them.", Shared: r.own ? "Read your result and acknowledge it." : "Waiting for " + r.person + " to acknowledge.", Acknowledged: "This review is complete.", Cancelled: "This review was cancelled." };
  return <>
    <small>{cycle.name}</small><h2>{r.own ? "My review" : r.person}</h2><p><Status>{r.status}</Status> {steps[r.status]}</p>
    {r.result && <><p><strong>Rating {r.result.rating} of 5 · {scoreNames[Math.min(5, Math.max(1, Math.round(r.result.rating)))]}</strong></p><small>Scorecard {r.result.criteria}{r.result.goals === null ? ", no agreed goals" : " and goals " + r.result.goals + ", goals counting " + r.result.goalShare + "%"}</small></>}
    {live && r.own && r.status === "Self assessment" ? <AssessForm cycle={cycle} saved={r.self} action="Self" act={act} busy={busy} base={base}/> : <Scores title="Self assessment" a={r.self} cycle={cycle}/>}
    {goals.length > 0 && <><h2>Agreed goals</h2><Table label="Agreed goals" head={["Goal", "Type", "Weight", "Achieved"]} rows={goals.map(g => [g.title, g.kind, g.weight, g.progress + "%"])}/></>}
    {live && r.can && r.status === "Manager review" ? <AssessForm cycle={cycle} saved={r.manager} action="Assess" act={act} busy={busy} base={base}/> : <Scores title="Manager's assessment" a={r.manager} cycle={cycle}/>}
    {live && r.can && r.status === "Self assessment" && <details><summary>Go on without a self assessment</summary><Reason label="Reason" button="Go to manager review" busy={busy} send={v => act({ ...base, action: "Skip self", ...v })}/></details>}
    {live && data.hr && r.status === "HR check" && !r.own && !r.reviewedByMe && <><div className="ws-bar"><Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Share" })}>Share with {r.person}</Button></div>
      <details><summary>Return to the manager</summary><Reason label="What to change" button="Return" busy={busy} send={v => act({ ...base, action: "Return", ...v })}/></details></>}
    {r.own && r.status === "Shared" && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Acknowledge", ...values(e.currentTarget) }); }}><label>Your response (optional)<textarea name="response" rows={3} maxLength={2000}/></label><Button type="submit" appearance="primary" disabled={busy}>Acknowledge</Button><small>Acknowledging means you read it, not that you agree.</small></form>}
    {r.response && <><h2>Response</h2><p>{r.response}</p></>}
    {live && data.hr && !r.own && reviewOpen(r.status) && <details><summary>Cancel this review</summary><Reason label="Reason" button="Cancel review" busy={busy} send={v => act({ ...base, action: "Cancel review", ...v })}/></details>}
    <History list={r.history}/>
  </>;
}

function CycleForm({ c, act, busy }: Panel & { c?: Cycle }) {
  const [rows, set] = useState((c?.criteria.map(x => [x.name, x.weight] as const) ?? defaultCriteria).map(([name, weight], key) => ({ key, name: name as string, weight: String(weight) }))), sum = rows.reduce((n, r) => n + (Number(r.weight) || 0), 0), year = new Date().getFullYear();
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Cycle", ...c && { id: c.id, revision: c.revision }, ...values(e.currentTarget), criteria: rows }); }}>
    <label>Name<input name="name" required maxLength={80} defaultValue={c?.name ?? "Appraisal " + year}/></label>
    <div className="rg-pair"><label>From<input name="starts" type="date" required defaultValue={c?.starts ?? year + "-01-01"}/></label><label>To<input name="ends" type="date" required defaultValue={c?.ends ?? year + "-12-31"}/></label>
      <label>Goals count for %<input name="goalShare" type="number" min={0} max={100} required defaultValue={c?.goalShare ?? 40}/></label></div>
    <fieldset className="rg-lines"><legend>Scorecard · {sum}% of 100%</legend>{rows.map((r, i) => <div key={r.key} className="ws-bar"><input required maxLength={100} style={{ flex: 1, minWidth: 0 }} aria-label={"Scorecard line " + (i + 1)} value={r.name} onChange={e => set(rows.map(x => x === r ? { ...x, name: e.target.value } : x))}/>
      <input required type="number" min={1} max={100} style={{ width: 76 }} aria-label={"Weight " + (i + 1)} value={r.weight} onChange={e => set(rows.map(x => x === r ? { ...x, weight: e.target.value } : x))}/>
      <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove scorecard line " + (i + 1)} disabled={rows.length === 1} onClick={() => set(rows.filter(x => x !== r))}/></div>)}
      <Button size="small" icon={<Add20Regular/>} disabled={rows.length > 11} onClick={() => set([...rows, { key: Math.max(...rows.map(r => r.key)) + 1, name: "", weight: "" }])}>Add line</Button></fieldset>
    <Button type="submit" appearance="primary" disabled={busy || sum !== 100}>Save cycle</Button></form>;
}
function CycleDetail({ c, data, act, busy }: Panel & { c: Cycle }) {
  const base = { id: c.id, revision: c.revision }, list = data.reviews.filter(r => r.cycleId === c.id), departments = [...new Set(data.people.map(p => p.department).filter(Boolean))].sort();
  const stages = [...new Set(list.map(r => r.status))];
  return <><small>{c.starts} to {c.ends}</small><h2>{c.name}</h2><p><Status state={c.status === "Open" ? "active" : "draft"}>{c.status}</Status> Goals count for {c.goalShare}%.</p>
    <Table label="Scorecard lines" head={["Scorecard line", "Weight"]} rows={c.criteria.map(x => [x.name, x.weight + "%"])}/>
    {stages.length > 0 && <Table label="Progress" head={["Stage", "Reviews"]} rows={stages.map(s => [s, list.filter(r => r.status === s).length])}/>}
    {c.status === "Open" && <><form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Start", ...values(e.currentTarget) }); }}><label>Start reviews for<select name="department"><option value="">Everyone active</option>{departments.map(d => <option key={d}>{d}</option>)}</select></label><Button type="submit" appearance="primary" disabled={busy}>Start reviews</Button></form>
      <details><summary>Edit cycle</summary><CycleForm c={c} data={data} act={act} busy={busy}/></details>
      <details><summary>Close cycle</summary><p>{plural(list.filter(r => reviewOpen(r.status)).length, "unfinished review")} will be cancelled. Finished results stay.</p><Reason label="Reason" button="Close cycle" busy={busy} send={v => act({ ...base, action: "Close", ...v })}/></details></>}</>;
}
