"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { useUser } from "../AppShell";
import { Shell, Table } from "../Supplies";
import { request } from "@/lib/api";
import { methods } from "@/shared/purchases";
import { kampalaToday } from "@/shared/validate";
import type { readDeposits } from "@/server/deposits";
import "../workspace.css";
import "../supplies.css";

type Data = Awaited<ReturnType<typeof readDeposits>>;
type Row = Data["deposits"][number];
type Act = (body: Record<string, unknown>) => void;
const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const state = (d: Row) => d.reversed ? "Reversed" : d.available === 0 ? "Used" : d.refunds.some(r => r.status === "Requested") ? "Refund requested" : "Open";

export function Deposits() {
  const params = useSearchParams(), qc = useQueryClient();
  const query = useQuery({ queryKey: ["deposits"], queryFn: () => request<Data>("/api/deposits"), refetchInterval: 30000 });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<{ id: string }>("/api/deposits", { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => { for (const k of ["deposits", "finance", "sales", "purchases"]) void qc.invalidateQueries({ queryKey: [k] }); },
  });
  const [view, setView] = useState("Open");
  const [selected, select] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading deposits…</p>;
  const filters: Record<string, (d: Row) => boolean> = {
    Open: d => d.available > 0,
    "Refunds to approve": d => d.refunds.some(r => r.status === "Requested"),
    ...Object.fromEntries(data.sides.map(s => [s + "s", (d: Row) => d.side === s])),
    All: () => true,
  };
  const rows = data.deposits.filter(filters[view] ?? filters.Open).filter(d =>
    [d.no, d.party, d.side, d.reference, d.note, ...d.applications.map(a => a.no)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) });
  const deposit = data.deposits.find(d => d.id === selected);
  return <Shell refresh={() => void query.refetch()} title="Deposits" filters={Object.keys(filters)} view={view} setView={setView} search={search} setSearch={setSearch}
    counts={Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.deposits.filter(f).length]))}
    onNew={data.managed.length ? () => { mutation.reset(); select("new"); } : undefined} newLabel="New deposit" selected={selected} close={() => select("")}
    panel={selected === "new" ? <NewDeposit data={data} act={act} busy={mutation.isPending} error={mutation.error?.message}/> :
      deposit ? <Detail key={deposit.id + deposit.revision} d={deposit} data={data} act={act} busy={mutation.isPending} error={mutation.error?.message}/> :
      <p>This deposit is no longer listed.</p>}>
    {!rows.length && <p>{data.deposits.length ? "No matching deposits." : "No deposits yet. Record money a customer pays ahead, or an advance paid to a supplier."}</p>}
    {rows.map(d => <button key={d.id} aria-pressed={selected === d.id} onClick={() => select(d.id)}>
      <span><small>{d.no} · {d.side} · {d.day}</small><strong>{d.party}</strong>
        <small>{d.kind === "Opening" ? "Opening balance" : d.method} · UGX {ugx(d.amount)}</small></span>
      <span><span className="lc-status" data-state={d.reversed ? "terminated" : d.available ? "draft" : "active"}>{state(d)}</span>
        {d.available > 0 && <small>UGX {ugx(d.available)} left</small>}</span>
    </button>)}
  </Shell>;
}

function NewDeposit({ data, act, busy, error }: { data: Data; act: Act; busy: boolean; error?: string }) {
  const [side, setSide] = useState(data.managed[0]);
  const [kind, setKind] = useState("Receive");
  return <form onSubmit={e => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    act({ action: kind, side, partyId: f.get("partyId"), day: f.get("day"), amount: f.get("amount"), method: f.get("method"), reference: f.get("reference"), note: f.get("note") });
  }}>
    <label>Side<select value={side} onChange={e => setSide(e.target.value as typeof side)}>{data.managed.map(s => <option key={s}>{s}</option>)}</select></label>
    {data.poster && <label>Type<select value={kind} onChange={e => setKind(e.target.value)}>
      <option value="Receive">{side === "Customer" ? "Money received" : "Advance paid"}</option><option value="Opening">Opening balance from earlier books</option></select></label>}
    <label>{side}<select name="partyId" required defaultValue="" key={side}><option disabled value="">Choose</option>
      {data.parties.filter(p => p.side === side && !p.blocked).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    <label>Date<input name="day" type="date" required max={kampalaToday()} defaultValue={kampalaToday()}/></label>
    <label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?"/></label>
    {kind === "Receive" && <label>Method<select name="method" defaultValue="Cash">{methods.map(m => <option key={m}>{m}</option>)}</select></label>}
    <label>Reference<input name="reference" maxLength={100}/></label>
    <label>Note<input name="note" maxLength={250}/></label>
    {error && <p role="alert">{error}</p>}
    <Button type="submit" appearance="primary" disabled={busy}>Post</Button>
  </form>;
}

function Detail({ d, data, act, busy, error }: { d: Row; data: Data; act: Act; busy: boolean; error?: string }) {
  const user = useUser();
  const [note, setNote] = useState("");
  const manages = data.managed.includes(d.side as Data["managed"][number]);
  const invoices = data.open.filter(o => o.side === d.side && o.partyId === d.partyId);
  const pending = d.refunds.find(r => r.status === "Requested");
  const base = { id: d.id, revision: d.revision };
  return <>
    <small>{d.no} · {d.side} {d.kind === "Opening" ? "opening balance" : "deposit"} · {d.day} · {d.actor}</small>
    <h2>{d.party}</h2>
    <p>UGX {ugx(d.amount)} {d.method && "by " + d.method} {d.reference && "· " + d.reference} · <strong>UGX {ugx(d.available)} left</strong></p>
    {d.note && <p>{d.note}</p>}
    {d.reversed && <p>Reversed on {d.reversed} by {d.reversedBy}.</p>}
    {d.applications.length > 0 && <><h3>Applied to invoices</h3>
      <Table label="Applications" head={["Invoice", "Date", "Amount", "By"]} rows={d.applications.map(a =>
        [a.no + (d.voided.includes(a.documentId) ? " (credited, returned to deposit)" : ""), a.day, ugx(a.amount), a.by])}/></>}
    {d.refunds.length > 0 && <><h3>Refunds</h3>
      <Table label="Refunds" head={["Status", "Requested by", "Method", "Amount", "Decided by", "Date"]} rows={d.refunds.map(r =>
        [r.status, r.requestedBy, r.method + (r.reference ? " " + r.reference : ""), ugx(r.amount), r.approvedBy, r.day])}/></>}
    {pending && data.poster && (pending.requester === user.id ? <p>You requested this refund. Someone else approves it.</p> : <>
      <label>Note<input value={note} onChange={e => setNote(e.target.value)} maxLength={250} placeholder="Required to reject"/></label>
      <div className="ws-bar">
        <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "ApproveRefund", note })}>Approve refund of UGX {ugx(pending.amount)}</Button>
        <Button disabled={busy} onClick={() => act({ ...base, action: "RejectRefund", note })}>Reject</Button>
      </div></>)}
    {manages && d.available > 0 && <>
      {invoices.length > 0 && <form onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget);
        act({ ...base, action: "Apply", documentId: f.get("documentId"), amount: f.get("amount") });
      }}><h3>Apply to an invoice</h3>
        <label>Invoice<select name="documentId" required>{invoices.map(i => <option key={i.id} value={i.id}>{i.no} · due {i.due} · UGX {ugx(i.open)} open</option>)}</select></label>
        <label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?" defaultValue={Math.min(d.available, invoices[0].open) / 1000}/></label>
        <Button type="submit" appearance="primary" disabled={busy}>Apply</Button>
      </form>}
      {!pending && <form onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget);
        act({ ...base, action: "Refund", amount: f.get("amount"), method: f.get("method"), reference: f.get("reference"), note: f.get("note") });
      }}><h3>{d.side === "Customer" ? "Refund the customer" : "Recover from the supplier"}</h3>
        <label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?" defaultValue={d.available / 1000}/></label>
        <label>Method<select name="method" defaultValue="Cash">{methods.map(m => <option key={m}>{m}</option>)}</select></label>
        <label>Reference<input name="reference" maxLength={100}/></label>
        <label>Reason<input name="note" maxLength={250}/></label>
        <Button type="submit" disabled={busy}>Request refund</Button>
        <small>A Finance poster or administrator other than you approves it.</small>
      </form>}
    </>}
    {data.poster && !d.reversed && d.available === d.amount && !pending && <form onSubmit={e => {
      e.preventDefault(); const f = new FormData(e.currentTarget);
      act({ ...base, action: "Reverse", day: f.get("day"), reason: f.get("reason") });
    }}><h3>Reverse</h3>
      <label>Date<input name="day" type="date" required min={d.day} max={kampalaToday()} defaultValue={kampalaToday()}/></label>
      <label>Reason<input name="reason" required maxLength={250}/></label>
      <Button type="submit" disabled={busy}>Reverse deposit</Button>
    </form>}
    {error && <p role="alert">{error}</p>}
  </>;
}
