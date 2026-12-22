"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { useUser } from "./AppShell";
import { Attachments } from "./FactBoxes";
import { Shell } from "./Supplies";
import { request } from "@/lib/api";
import { kampalaToday } from "@/shared/validate";
import type { readExpenses } from "@/server/expenses";
import "./workspace.css";
import "./supplies.css";

type Data = Awaited<ReturnType<typeof readExpenses>>;
type Claim = Data["claims"][number];
const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const state = (s: string) => s === "Paid" ? "active" : ["Cancelled", "Rejected"].includes(s) ? "terminated" : s === "Draft" ? "" : "draft";

export function Expenses() {
  const user = useUser();
  const params = useSearchParams();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["expenses"], queryFn: () => request<Data>("/api/expenses"), refetchInterval: 30000 });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<{ id: string }>("/api/expenses", { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["expenses"] }); void qc.invalidateQueries({ queryKey: ["finance"] }); },
  });
  const [view, setView] = useState("Open");
  const [selected, select] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading expense claims…</p>;
  const filters: Record<string, (c: Claim) => boolean> = {
    Open: c => ["Draft", "Submitted", "Approved"].includes(c.status),
    ...(data.reviewer ? { "To approve": (c: Claim) => c.status === "Submitted" && c.claimant !== user.id, "To pay": (c: Claim) => c.status === "Approved" && c.claimant !== user.id } : {}),
    Mine: c => c.claimant === user.id,
    Paid: c => c.status === "Paid",
    All: () => true,
  };
  const category = (code: string) => data.accounts.find(a => a.code === code)?.name ?? code;
  const rows = data.claims.filter(filters[view] ?? filters.Open).filter(c =>
    [c.no, c.claimantName, c.description, c.status, category(c.account)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const act = (body: Record<string, unknown>) => mutation.mutate(body, { onSuccess: ({ id }) => select(id) });
  const claim = data.claims.find(c => c.id === selected);
  return <Shell refresh={() => void query.refetch()} title="Expense claims" filters={Object.keys(filters)} view={view} setView={setView} search={search} setSearch={setSearch}
    counts={Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.claims.filter(f).length]))}
    onNew={() => { mutation.reset(); select("new"); }} newLabel="New claim" selected={selected} close={() => select("")}
    panel={selected === "new" || (claim && claim.status === "Draft" && claim.claimant === user.id) ? <ClaimForm key={selected + (claim?.revision ?? "")}
      claim={claim} data={data} busy={mutation.isPending} error={mutation.error?.message} act={act}/> :
      claim ? <ClaimDetail key={claim.id + claim.revision} claim={claim} data={data} mine={claim.claimant === user.id} busy={mutation.isPending}
        error={mutation.error?.message} act={act} category={category(claim.account)}/> : <p>This claim is no longer listed.</p>}>
    {!rows.length && <p>{data.claims.length ? "No matching claims." : "No claims yet. Claim back money you spent for the organisation, with the receipt."}</p>}
    {rows.map(c => <button key={c.id} aria-pressed={selected === c.id} onClick={() => select(c.id)}>
      <span><small>{c.no} · {c.claimantName} · {c.day}</small><strong>{c.description}</strong>
        <small>{category(c.account)} · UGX {ugx(c.amount)}</small></span>
      <span><span className="lc-status" data-state={state(c.status)}>{c.status}</span>{c.files > 0 && <small>{c.files} {c.files === 1 ? "file" : "files"}</small>}</span>
    </button>)}
  </Shell>;
}

function ClaimForm({ claim, data, busy, error, act }: { claim?: Claim; data: Data; busy: boolean; error?: string; act: (b: Record<string, unknown>) => void }) {
  return <>
    <form onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      act({ action: "Save", ...claim && { id: claim.id, revision: claim.revision }, day: f.get("day"), account: f.get("account"), amount: f.get("amount"), description: f.get("description") });
    }}>
      {claim && <small>{claim.no} · Draft</small>}
      <label>Date spent<input name="day" type="date" required max={kampalaToday()} defaultValue={claim?.day ?? kampalaToday()}/></label>
      <label>Category<select name="account" required defaultValue={claim?.account ?? ""}><option disabled value="">Choose a category</option>
        {data.accounts.map(a => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
      <label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?" defaultValue={claim ? claim.amount / 1000 : ""}/></label>
      <label>What was it for<textarea name="description" required rows={2} maxLength={250} defaultValue={claim?.description}/></label>
      {error && <p role="alert">{error}</p>}
      <div className="ws-bar">
        <Button type="submit" appearance={claim ? undefined : "primary"} disabled={busy}>{claim ? "Save changes" : "Save draft"}</Button>
      </div>
    </form>
    {claim ? <>
      <Attachments table={{ id: "expenses", caption: "Expense claim", keyField: "no", fields: [] }} row={{ id: claim.id }} editable/>
      <small>Attach the receipt, then submit. Evidence cannot change once submitted.</small>
      <div className="ws-bar">
        <Button appearance="primary" disabled={busy} onClick={() => act({ action: "Submit", id: claim.id, revision: claim.revision })}>Submit for approval</Button>
        <Button disabled={busy} onClick={() => act({ action: "Cancel", id: claim.id, revision: claim.revision })}>Cancel claim</Button>
      </div>
    </> : <small>Save the draft first, then attach the receipt.</small>}
  </>;
}

function ClaimDetail({ claim, data, mine, busy, error, act, category }: {
  claim: Claim; data: Data; mine: boolean; busy: boolean; error?: string; act: (b: Record<string, unknown>) => void; category: string;
}) {
  const [note, setNote] = useState("");
  const [fund, setFund] = useState(data.funds[0]?.code ?? "");
  const base = { id: claim.id, revision: claim.revision };
  const decide = data.reviewer && !mine;
  return <>
    <small>{claim.no} · {claim.status} · {claim.claimantName}</small>
    <h2>UGX {ugx(claim.amount)}</h2>
    <p>{claim.description}</p>
    <small>{category} · spent {claim.day}</small>
    <Attachments table={{ id: "expenses", caption: "Expense claim", keyField: "no", fields: [] }} row={{ id: claim.id }} editable={false}/>
    {claim.approvedBy && <p>{claim.status === "Rejected" ? "Rejected" : "Approved"} by {claim.approvedBy}{claim.decisionNote && ": " + claim.decisionNote}</p>}
    {claim.status === "Paid" && <p>Paid from {data.funds.find(f => f.code === claim.paidFrom)?.name ?? claim.paidFrom} by {claim.paidBy} · journal {claim.entryNo}</p>}
    {claim.status === "Submitted" && mine && <><p>Waiting for approval.</p>
      <Button disabled={busy} onClick={() => act({ ...base, action: "Cancel" })}>Withdraw claim</Button></>}
    {claim.status === "Submitted" && decide && <>
      <label>Note<textarea rows={2} maxLength={250} value={note} onChange={e => setNote(e.target.value)} placeholder="Required to reject"/></label>
      <div className="ws-bar">
        <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Approve", note })}>Approve</Button>
        <Button disabled={busy} onClick={() => act({ ...base, action: "Reject", note })}>Reject</Button>
      </div></>}
    {claim.status === "Approved" && decide && <>
      <label>Pay from<select value={fund} onChange={e => setFund(e.target.value)}>{data.funds.map(f => <option key={f.code} value={f.code}>{f.code} · {f.name}</option>)}</select></label>
      <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Pay", fund })}>Reimburse UGX {ugx(claim.amount)}</Button></>}
    {claim.status === "Approved" && mine && <p>Approved. Finance will reimburse you.</p>}
    {error && <p role="alert">{error}</p>}
  </>;
}
