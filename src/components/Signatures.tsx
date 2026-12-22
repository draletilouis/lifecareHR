"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { useUser } from "./AppShell";
import { Shell, Table } from "./Supplies";
import { moment, plural, ugx, useRegister, values, whole } from "./useRegister";
import type { DocumentSnapshot } from "@/shared/documents";
import type { readSignatures } from "@/server/signatures";
import "./workspace.css";
import "./supplies.css";
import "./register.css";

type Data = Awaited<ReturnType<typeof readSignatures>>;
type Row = Data["documents"][number];
type Signature = Row["signatures"][number];
type Act = (body: Record<string, unknown>) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const tone = (state: string) => state === "Signed" ? "active" : state === "Unsigned" ? "" : "terminated";
const verdict = (s: Signature) => s.revoked ? "Revoked" : !s.intact ? "Record altered" : s.matches ? "Valid for the current document" : "Valid for version " + s.version + ", the document has changed since";

export function Signatures() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("signatures");
  const [view, setView] = useState("Unsigned"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading signatures…</p>;
  const filters: Record<string, (d: Row) => boolean> = { Unsigned: d => d.state === "Unsigned", Signed: d => d.state === "Signed", "Changed since signing": d => d.state === "Changed since signing", All: () => true };
  const rows = data.documents.filter(filters[view] ?? (() => false)).filter(d => [d.snapshot.no, d.snapshot.party, d.snapshot.kind, ...d.signatures.flatMap(s => [s.code, s.signerName])].join(" ").toLowerCase().includes(search.toLowerCase()));
  const doc = data.documents.find(d => d.id === selected);
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => { if (body.action !== "Signer") select(id); } });
  const shared = { data, act, busy: mutation.isPending };
  return <Shell title="Signatures" refresh={() => void query.refetch()} filters={[...Object.keys(filters), ...data.admin ? ["Signers"] : []]} view={view} setView={setView}
    counts={{ ...Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.documents.filter(f).length])), Signers: data.signers.filter(s => s.active).length }}
    search={search} setSearch={setSearch} newLabel="" selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}{doc ? <Detail key={doc.id + doc.hash + doc.signatures.length} d={doc} {...shared}/> : <p>This document is no longer listed.</p>}</>}>
    {view === "Signers" ? <div className="rg-body">{!selected && mutation.error && <p role="alert">{mutation.error.message}</p>}<Signers {...shared}/></div> : <>
      {!rows.length && <p>{data.documents.length ? "No matching documents." : "No documents to sign yet. Quotes, released orders and invoices appear here."}</p>}
      {rows.map(d => <button key={d.id} aria-pressed={selected === d.id} onClick={() => select(d.id)}><span><small>{d.snapshot.kind} {d.snapshot.no}{d.snapshot.date && " · " + d.snapshot.date}</small><strong>{d.snapshot.party}</strong><small>UGX {ugx(d.snapshot.gross)}</small></span>
        <span><span className="lc-status" data-state={tone(d.state)}>{d.state}</span><small>{plural(d.signatures.filter(s => !s.revoked).length, "signature")}</small></span></button>)}</>}
  </Shell>;
}

function Document({ d, label }: { d: DocumentSnapshot; label: string }) {
  return <><p>{d.kind} {d.no} for {d.party}{d.date && " · " + d.date}{d.reference && " · " + d.reference}</p>
    <Table label={label} head={["Item", "Unit", "Quantity", "Price", "Discount", "Amount"]} rows={d.lines.map(l => [l.name, l.unit, whole(l.quantity), whole(l.price), whole(l.discount), ugx(l.gross)])}/>
    <p>Net UGX {ugx(d.net)} · VAT UGX {ugx(d.vat)} · <strong>Total UGX {ugx(d.gross)}</strong></p>{d.notes && <p>{d.notes}</p>}</>;
}

function Detail({ d, data, act, busy }: Panel & { d: Row }) {
  const user = useUser(), signedByMe = d.signatures.some(s => s.signer === user.id && !s.revoked && s.matches);
  return <>
    <h2>{d.snapshot.kind} {d.snapshot.no}</h2><Document d={d.snapshot} label="Current document"/>
    <h2>Signatures</h2>{!d.signatures.length && <p>Nobody has signed this document.</p>}
    {d.signatures.map(s => <div key={s.id} className="ws-event"><small>Version {s.version} · {moment(s.signedAt)}</small><p><strong>{s.signerName}</strong>, {s.title}{s.stamp && " · " + s.stamp}{s.note && "\n" + s.note}</p>
      <p className={s.revoked || !s.intact ? "late" : ""}>{verdict(s)}{s.revoked && ": " + s.revoked + " by " + s.revokedBy}</p><small className="rg-code">Code {s.code} · SHA-256 {s.hash}</small>
      {!s.matches && <details><summary>See the signed version</summary><Document d={s.snapshot} label={"Signed version " + s.version}/></details>}
      {!s.revoked && (s.signer === user.id || data.admin) && <details><summary>Revoke</summary><form onSubmit={e => { e.preventDefault(); act({ action: "Revoke", id: s.id, ...values(e.currentTarget) }); }}>
        <label>Reason<input name="reason" required maxLength={250}/></label><Button type="submit" disabled={busy}>Revoke signature</Button></form></details>}</div>)}
    {!data.signer ? <p>You are not an authorised signer. {data.admin ? "Add yourself under Signers." : "An administrator can add you."}</p> : signedByMe ? <p>You signed this version.</p> : d.signable &&
      <form onSubmit={e => { e.preventDefault(); act({ action: "Sign", source: d.source, recordId: d.id, hash: d.hash, ...values(e.currentTarget) }); }}><h2>Sign as {data.signer.title}</h2>
        <label>Note<input name="note" maxLength={250}/></label><label>Your password<input name="password" type="password" required autoComplete="current-password"/></label>
        <Button type="submit" appearance="primary" disabled={busy}>Sign this version</Button><small>Your name, title and stamp are attached to exactly what is shown above.</small></form>}
  </>;
}

function Signers({ data, act, busy }: Panel) {
  return <><form onSubmit={e => { e.preventDefault(); act({ action: "Signer", ...values(e.currentTarget) }); }}><h2>Authorise a signer</h2>
    <div className="rg-pair"><label>User<select name="userId" required defaultValue=""><option value="" disabled>Choose</option>{data.users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
      <label>Title<input name="title" required maxLength={80} placeholder="Such as Medical Director"/></label><label>Stamp text<input name="stamp" maxLength={120}/></label></div>
    <Button type="submit" appearance="primary" disabled={busy}>Save signer</Button><small>Signers also need Sales or Purchases access to open the documents.</small></form>
    {data.signers.length > 0 && <Table label="Signers" head={["Name", "Title", "Stamp", "Status", ""]} rows={data.signers.map(s => [s.name, s.title, s.stamp, s.active ? "Active" : "Withdrawn",
      <Button key={s.id} size="small" disabled={busy} onClick={() => act({ action: "Signer", userId: s.userId, title: s.title, stamp: s.stamp, active: !s.active })}>{s.active ? "Withdraw" : "Authorise again"}</Button>])}/>}</>;
}
