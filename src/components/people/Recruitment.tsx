"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Attachments } from "../FactBoxes";
import { Shell, Table } from "../Supplies";
import { moment, plural, useRegister, values } from "../useRegister";
import { applicationOpen, applicationStages, employmentTypes, interviewScore, scoreNames } from "@/shared/hr";
import type { readRecruitment } from "@/server/recruitment";
import { History, Reason, Status } from "./Performance";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readRecruitment>> & { slug: string };
type Vacancy = Data["vacancies"][number];
type Application = Data["applications"][number];
type Act = (body: Record<string, unknown>) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const tone = (s: string) => ["Open", "Hired", "Offer"].includes(s) ? "active" : ["Rejected", "Withdrawn", "Closed"].includes(s) ? "terminated" : "draft";

export function Recruitment() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("recruitment", ["hr-queue"]);
  const [view, setView] = useState("Vacancies"), [stage, setStage] = useState(""), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading recruitment…</p>;
  const mine = (a: Application) => a.interviews.some(i => !i.cancelled && i.panel.some(p => p.id === data.me)), match = (...v: string[]) => v.join(" ").toLowerCase().includes(search.toLowerCase());
  const views = ["Vacancies", ...data.hr ? ["Applications"] : [], "My interviews"];
  const vacancies = view === "Vacancies" ? data.vacancies.filter(v => match(v.no, v.title, v.departmentCode, v.status)) : [];
  const applications = view === "Vacancies" ? [] : data.applications.filter(a => view === "My interviews" ? mine(a) && applicationOpen(a.stage) : !stage ? applicationOpen(a.stage) : a.stage === stage).filter(a => match(a.no, a.name, a.vacancy, a.stage));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) }), shared = { data, act, busy: mutation.isPending };
  const vacancy = data.vacancies.find(v => v.id === selected), application = data.applications.find(a => a.id === selected);
  return <Shell title="Recruitment" refresh={() => void query.refetch()} filters={views} view={view} setView={v => { setView(v); select(""); }} search={search} setSearch={setSearch}
    counts={{ Vacancies: data.vacancies.filter(v => v.status === "Open").length, Applications: data.applications.filter(a => applicationOpen(a.stage)).length, "My interviews": data.applications.filter(a => mine(a) && applicationOpen(a.stage)).length }}
    onNew={view === "Vacancies" && (data.hr || data.head) ? () => select("new") : undefined} newLabel={data.hr ? "New vacancy" : "Request a vacancy"} selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}
      {selected === "new" ? <VacancyForm {...shared}/> : vacancy ? <VacancyDetail key={vacancy.id + vacancy.revision} v={vacancy} {...shared}/> : application ? <ApplicationDetail key={application.id + application.revision} a={application} {...shared}/> : <p>This record is no longer listed.</p>}</>}>
    {view === "Applications" && <div className="rg-body"><label>Stage<select value={stage} onChange={e => setStage(e.target.value)}><option value="">All open</option>{applicationStages.map(s => <option key={s} value={s}>{s} · {data.applications.filter(a => a.stage === s).length}</option>)}</select></label></div>}
    {!vacancies.length && !applications.length && <p>{view === "Vacancies" ? data.vacancies.length ? "No matching vacancies." : "No vacancies yet." : view === "My interviews" ? "No interviews for you." : "No applications at this stage."}</p>}
    {vacancies.map(v => <button key={v.id} aria-pressed={selected === v.id} onClick={() => select(v.id)}><span><small>{v.no} · {v.employment}{v.departmentCode && " · " + v.departmentCode}</small><strong>{v.title}</strong><small>{plural(v.places, "place")} · closes {v.closesOn}{v.isPublic && " · on the careers page"}</small></span>
      <span><Status state={tone(v.status)}>{v.status}</Status>{Object.keys(v.counts).length > 0 && <small>{plural(Object.values(v.counts).reduce((a, b) => a + b, 0), "applicant")}</small>}</span></button>)}
    {applications.map(a => { const score = interviewScore(a.interviews); return <button key={a.id} aria-pressed={selected === a.id} onClick={() => select(a.id)}><span><small>{a.no} · {a.vacancy}</small><strong>{a.name}</strong><small>{moment(a.createdAt)} · {a.source}</small></span>
      <span><Status state={tone(a.stage)}>{a.stage}</Status>{score !== null && <small>{score} of 5</small>}</span></button>; })}
  </Shell>;
}

function VacancyForm({ v, data, act, busy }: Panel & { v?: Vacancy }) {
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Vacancy", ...v && { id: v.id, revision: v.revision }, ...values(e.currentTarget) }); }}>
    <label>Job title<input name="title" required maxLength={100} defaultValue={v?.title}/></label>
    <div className="rg-pair"><label>Department<select name="departmentCode" required={!data.hr} defaultValue={v?.departmentCode ?? ""}><option value="">{data.hr ? "None" : "Choose"}</option>{data.departments.map(d => <option key={d.code} value={d.code}>{d.name}</option>)}</select></label>
      <label>Employment<select name="employment" defaultValue={v?.employment}>{employmentTypes.map(t => <option key={t}>{t}</option>)}</select></label>
      <label>Places<input name="places" type="number" min={1} max={200} required defaultValue={v?.places ?? 1}/></label><label>Closes on<input name="closesOn" type="date" required defaultValue={v?.closesOn}/></label></div>
    <label>The job<textarea name="description" required rows={5} maxLength={4000} defaultValue={v?.description}/></label><label>Requirements<textarea name="requirements" rows={4} maxLength={4000} defaultValue={v?.requirements}/></label>
    <Button type="submit" appearance="primary" disabled={busy}>Save vacancy</Button>{!data.hr && <small>HR reads your request and opens the vacancy.</small>}</form>;
}

function VacancyDetail({ v, data, act, busy }: Panel & { v: Vacancy }) {
  const base = { id: v.id, revision: v.revision }, live = ["Requested", "Draft", "Open"].includes(v.status), link = typeof window === "undefined" ? "" : window.location.origin + "/careers/" + data.slug;
  return <><small>{v.no} · {v.employment}</small><h2>{v.title}</h2><p><Status state={tone(v.status)}>{v.status}</Status> {plural(v.places, "place")} · closes {v.closesOn}</p><p>{v.description}</p>{v.requirements && <><h2>Requirements</h2><p>{v.requirements}</p></>}
    {Object.keys(v.counts).length > 0 && <Table label="Applicants" head={["Stage", "Applicants"]} rows={applicationStages.filter(s => v.counts[s]).map(s => [s, v.counts[s]])}/>}
    {v.isPublic && v.status === "Open" && data.hr && <p>Public at <a href={link} target="_blank" rel="noreferrer">{link}</a></p>}
    {data.hr && live && <>
      <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Open", isPublic: values(e.currentTarget).isPublic === "on" }); }}><label className="rg-check"><input type="checkbox" name="isPublic" defaultChecked={v.isPublic}/> Show on the public careers page, where anyone can read it and apply</label>
        <Button type="submit" appearance="primary" disabled={busy}>{v.status === "Open" ? "Save visibility" : "Open vacancy"}</Button></form>
      {v.status === "Open" && <details><summary>Add an application</summary><form onSubmit={e => { e.preventDefault(); act({ action: "Application", vacancyId: v.id, ...values(e.currentTarget) }); }}>
        <label>Name<input name="name" required maxLength={120}/></label><div className="rg-pair"><label>Email<input name="email" type="email" required maxLength={120}/></label><label>Phone<input name="phone" required maxLength={40}/></label></div><label>Letter<textarea name="letter" rows={3} maxLength={4000}/></label><Button type="submit" disabled={busy}>Add application</Button></form></details>}
      <details><summary>Edit vacancy</summary><VacancyForm v={v} data={data} act={act} busy={busy}/></details>
      <details><summary>Close vacancy</summary><Reason label="Reason" button="Close vacancy" busy={busy} send={r => act({ ...base, action: "Close", ...r })}/></details></>}
    {v.history.length > 0 && <History list={v.history}/>}</>;
}

function ApplicationDetail({ a, data, act, busy }: Panel & { a: Application }) {
  const base = { id: a.id, revision: a.revision }, open = applicationOpen(a.stage), vacancy = data.vacancies.find(v => v.id === a.vacancyId), erased = a.name === "Erased applicant", now = new Date().toISOString();
  return <><small>{a.no} · {a.vacancy}</small><h2>{a.name}</h2><p><Status state={tone(a.stage)}>{a.stage}</Status> {a.source} · {moment(a.createdAt)}</p>
    {a.email && <p><a href={"mailto:" + a.email}>{a.email}</a> · {a.phone}</p>}{a.letter && <><h2>Letter</h2><p style={{ whiteSpace: "pre-wrap" }}>{a.letter}</p></>}
    <Attachments table={{ id: "applications", caption: "Application", keyField: "no", fields: [] }} row={{ id: a.id }} editable={data.hr}/>
    <h2>Interviews</h2>{!a.interviews.length && <p>None yet.</p>}
    {a.interviews.map(i => { const own = i.scores.find(s => s.userId === data.me); return <article key={i.key} className="rg-row" style={{ display: "block" }} aria-label={"Interview " + i.place}><strong className={i.cancelled ? "rg-void" : ""}>{moment(i.at)} · {i.place}</strong><small> {i.panel.map(p => p.name).join(", ")}</small>
      {i.scores.map(s => <div key={s.userId} className="ws-event"><small>{s.by} · {s.score} {scoreNames[s.score]} · {s.recommend ? "would hire" : "would not hire"}</small><p>{s.note}</p></div>)}
      {open && !i.cancelled && i.panel.some(p => p.id === data.me) && (i.at <= now ? <details open={!own}><summary>{own ? "Change your score" : "Give your score"}</summary><form onSubmit={e => { e.preventDefault(); act({ id: a.id, action: "Score", key: i.key, ...values(e.currentTarget) }); }}>
        <div className="rg-pair"><label>Score<select name="score" required defaultValue={own?.score ?? ""}><option value="" disabled>Choose</option>{[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>{n} · {scoreNames[n]}</option>)}</select></label><label>Would you hire?<select name="recommend" defaultValue={own && !own.recommend ? "No" : "Yes"}><option>Yes</option><option>No</option></select></label></div>
        <label>What you base it on<textarea name="note" required rows={2} maxLength={1000} defaultValue={own?.note}/></label><Button type="submit" appearance="primary" disabled={busy}>Save score</Button></form></details> : <small> You can score it once it starts.</small>)}
      {data.hr && open && !i.cancelled && !i.scores.length && <details><summary>Cancel interview</summary><Reason label="Reason" button="Cancel interview" busy={busy} send={v => act({ ...base, action: "Cancel interview", key: i.key, ...v })}/></details>}</article>; })}
    {a.offer && <p>Offer: {a.offer.jobTitle}{a.offer.departmentCode && ", " + a.offer.departmentCode}, from {a.offer.startsOn}, by {a.offer.by}{a.offer.note && ". " + a.offer.note}</p>}
    {data.hr && a.stage === "Offer" && (a.offer?.mine ? <p>Someone else in HR confirms the offer you made.</p> : <div className="ws-bar"><Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Hire" })}>Confirm and hire</Button></div>)}
    {data.hr && open && <>
      {a.stage !== "Offer" && <details><summary>Plan an interview</summary><form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); act({ ...base, action: "Interview", at: f.get("at"), place: f.get("place"), panel: f.getAll("panel") }); }}>
        <div className="rg-pair"><label>Date and time<input name="at" type="datetime-local" required/></label><label>Place or call link<input name="place" required maxLength={160}/></label></div>
        <label>Interviewers<select name="panel" multiple required size={Math.min(6, data.people.length)}>{data.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><Button type="submit" disabled={busy}>Plan interview</Button><small>Hold Ctrl to choose several people. Tell the applicant yourself. No email is sent.</small></form></details>}
      {a.interviews.some(i => i.scores.length) && <details><summary>{a.offer ? "Change the offer" : "Make an offer"}</summary><form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Offer", ...values(e.currentTarget) }); }}>
        <label>Job title<input name="jobTitle" required maxLength={100} defaultValue={a.offer?.jobTitle ?? vacancy?.title}/></label><div className="rg-pair"><label>Department<select name="departmentCode" defaultValue={a.offer?.departmentCode ?? vacancy?.departmentCode}><option value="">None</option>{data.departments.map(d => <option key={d.code} value={d.code}>{d.name}</option>)}</select></label>
        <label>First day<input name="startsOn" type="date" required defaultValue={a.offer?.startsOn}/></label></div><label>Terms<textarea name="note" rows={2} maxLength={500} defaultValue={a.offer?.note}/></label><Button type="submit" disabled={busy}>Save offer</Button></form></details>}</>}
    {data.hr && a.stage !== "Hired" && !erased && <details><summary>Change stage</summary><form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Stage", ...values(e.currentTarget) }); }}>
      <label>Stage<select name="stage">{["New", "Shortlisted", "Rejected", "Withdrawn"].filter(s => s !== a.stage).map(s => <option key={s}>{s}</option>)}</select></label><label>Note<input name="note" maxLength={500} placeholder="Needed to reject or withdraw"/></label><Button type="submit" disabled={busy}>Save stage</Button></form></details>}
    {data.hr && ["Rejected", "Withdrawn"].includes(a.stage) && !erased && <details><summary>Erase personal details</summary><p>Keeps the number and the stage. The name, contact details, letter and interview notes cannot be recovered.</p><Button disabled={busy} onClick={() => act({ ...base, action: "Erase" })}>Erase personal details</Button></details>}
    {a.history.length > 0 && <History list={a.history}/>}</>;
}
