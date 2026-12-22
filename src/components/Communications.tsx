"use client";

import { useEffect, useState } from "react";
import { Button } from "@fluentui/react-components";
import { Shell, Table } from "./Supplies";
import { moment, plural, useRegister, values } from "./useRegister";
import { linkDays } from "@/shared/communications";
import type { readCommunications } from "@/server/communications";
import "./workspace.css";
import "./supplies.css";
import "./register.css";

type Data = Awaited<ReturnType<typeof readCommunications>>;
type Row = Data["links"][number];
type Result = { id: string; url?: string };

export function Communications() {
  const { query, mutation } = useRegister<Data, Result>("communications");
  const [view, setView] = useState("Active"), [selected, select] = useState(""), [search, setSearch] = useState(""), [link, setLink] = useState("");
  useEffect(() => { mutation.reset(); if (selected === "new") setLink(""); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading external sharing…</p>;
  const filters: Record<string, (l: Row) => boolean> = { Active: l => l.state === "Active", Ended: l => l.state !== "Active" };
  const find = (...parts: string[]) => parts.join(" ").toLowerCase().includes(search.toLowerCase());
  const rows = data.links.filter(filters[view] ?? (() => false)).filter(l => find(l.no, l.party, l.createdBy)), mail = data.messages.filter(m => find(m.recipient, m.subject, m.status));
  const current = data.links.find(l => l.id === selected), busy = mutation.isPending;
  const act = (body: Record<string, unknown>) => mutation.mutate(body, { onSuccess: r => { if (r.url) setLink(r.url); } });
  const alert = mutation.error && <p role="alert">{mutation.error.message}</p>;
  return <Shell title="External sharing" refresh={() => void query.refetch()} filters={["Active", "Ended", "Email", ...data.admin ? ["Setup"] : []]} view={view} setView={v => { setView(v); select(""); }}
    counts={{ ...Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.links.filter(f).length])), Email: data.messages.length }} search={search} setSearch={setSearch}
    onNew={data.config.publicLinks ? () => select("new") : undefined} newLabel="Share a document" selected={selected} close={() => select("")}
    panel={<>{alert}{selected === "new" ? link ? <><h2>The link is ready</h2><p>Copy it now. It is not shown again. Anyone who has it can read the document until it expires or you revoke it.</p>
      <div className="rg-link"><input readOnly aria-label="Public link" value={link} onFocus={e => e.currentTarget.select()}/><Button appearance="primary" onClick={() => void navigator.clipboard?.writeText(link)}>Copy</Button></div></> : <ShareForm data={data} act={act} busy={busy}/> :
      current ? <><small>{current.state} · created by {current.createdBy} on {moment(current.createdAt)}</small><h2>{current.no}</h2><p>{current.party}</p>
        <p>Works until {current.expiresOn}. Opened {plural(current.views, "time")}{current.lastViewed && ", last on " + moment(current.lastViewed)}.</p>{current.revoked && <p>Revoked on {current.revoked} by {current.revokedBy}.</p>}
        {current.state === "Active" && <Button disabled={busy} onClick={() => act({ action: "Revoke", id: current.id })}>Revoke link</Button>}</> : <p>This link is no longer listed.</p>}</>}>
    {view === "Setup" ? <div className="rg-body">{alert}<form key={JSON.stringify(data.config)} onSubmit={e => { e.preventDefault(); const f = values(e.currentTarget); act({ action: "Setup", publicLinks: f.publicLinks === "on", email: f.email === "on" }); }}>
      <h2>What may leave the organisation</h2>
      <label className="rg-check"><input type="checkbox" name="publicLinks" defaultChecked={data.config.publicLinks}/>Public links to single sales and purchase documents</label>
      <label className="rg-check"><input type="checkbox" name="email" defaultChecked={data.config.email} disabled={!data.mailReady && !data.config.email}/>Email delivery</label>
      {!data.mailReady && <p>No email service is connected to this installation, so email stays off. Links can still be copied and sent by hand.</p>}
      <p>Turning links off revokes every active link. Turning email off cancels queued messages. HR records are never shared.</p><Button type="submit" appearance="primary" disabled={busy}>Save</Button></form></div> :
      view === "Email" ? mail.length ? <div className="rg-body"><Table label="Email" head={["To", "Subject", "Status", "Attempts", "Created", "Problem"]} rows={mail.map(m => [m.recipient, m.subject, m.status, m.attempts, moment(m.createdAt), m.error])}/></div> : <p>No email yet.</p> : <>
        {!rows.length && <p>{!data.config.publicLinks ? "Public links are off." + (data.admin ? " Turn them on under Setup." : " An administrator can turn them on.") : data.links.length ? "No matching links." : "No links yet. Share a document to create one."}</p>}
        {rows.map(l => <button key={l.id} aria-pressed={selected === l.id} onClick={() => select(l.id)}><span><small>{l.no} · {l.createdBy}</small><strong>{l.party}</strong><small>Until {l.expiresOn}</small></span>
          <span><span className="lc-status" data-state={l.state === "Active" ? "active" : "terminated"}>{l.state}</span><small>Opened {plural(l.views, "time")}</small></span></button>)}</>}
  </Shell>;
}

function ShareForm({ data, act, busy }: { data: Data; act: (body: Record<string, unknown>) => void; busy: boolean }) {
  const [id, setId] = useState(""), doc = data.documents.find(d => d.id === id);
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Share", source: doc?.source, ...values(e.currentTarget) }); }}>
    <label>Document<select name="recordId" required value={id} onChange={e => setId(e.target.value)}><option value="" disabled>Choose</option>{data.documents.map(d => <option key={d.id} value={d.id}>{d.no} · {d.party} · {d.status}</option>)}</select></label>
    {doc && !doc.signed && <p>This version is not signed. The page will say so.</p>}
    <label>Works for<select name="days" defaultValue={30}>{linkDays.map(d => <option key={d} value={d}>{d} days</option>)}</select></label>
    {data.config.email && data.mailReady && <label>Email it to<input name="to" type="email" maxLength={200} placeholder="Optional"/></label>}
    <Button type="submit" appearance="primary" disabled={busy}>Create link</Button><small>The link shows the document as it is now, even if it changes later.</small>
  </form>;
}
