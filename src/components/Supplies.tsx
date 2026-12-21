"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { Button } from "@fluentui/react-components";
import { ActionBar } from "./ActionBar";
import { useUser } from "./AppShell";
import { request } from "@/lib/api";
import type { readSupplies, readTransfers } from "@/server/supplies";
import "./workspace.css";
import "./supplies.css";

type TransferData = Awaited<ReturnType<typeof readTransfers>>;
type SupplyData = Awaited<ReturnType<typeof readSupplies>>;
type Item = { id: string; no: string; name: string; unit: string; blocked: boolean };
type Act = (body: Record<string, unknown>) => void;

const qty = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });
const state = (s: string) => ["Completed", "Issued", "Closed"].includes(s) ? "active" : ["Cancelled", "Rejected"].includes(s) ? "terminated" : s === "Draft" ? "" : "draft";

function useLedger<T>(path: string) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: [path], queryFn: () => request<T>(path), refetchInterval: 30000 });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<{ id: string }>(path, { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: [path] }); void qc.invalidateQueries({ queryKey: ["inventory"] }); },
  });
  return { query, mutation };
}

// Item and quantity lines in the base unit, shared by transfers and requisitions.
function Lines({ items }: { items: Item[] }) {
  const [rows, setRows] = useState([0]);
  const active = items.filter(i => !i.blocked);
  return <fieldset className="sp-lines"><legend>Items</legend>
    {rows.map((key, n) => <div key={key} className="sp-line">
      <select name={"item" + n} required defaultValue="" aria-label={"Item " + (n + 1)}><option disabled value="">Choose an item</option>
        {active.map(i => <option key={i.id} value={i.id}>{i.no} · {i.name} ({i.unit})</option>)}</select>
      <input name={"qty" + n} required inputMode="decimal" pattern="\d{1,9}(\.\d{1,3})?" placeholder="Quantity" aria-label={"Quantity " + (n + 1)}/>
      {rows.length > 1 && <Button size="small" icon={<Delete20Regular/>} aria-label="Remove line" onClick={() => setRows(rows.filter(r => r !== key))}/>}
    </div>)}
    <Button size="small" icon={<Add20Regular/>} onClick={() => setRows([...rows, Math.max(...rows) + 1])}>Add line</Button>
  </fieldset>;
}
function readLines(form: FormData) {
  const lines: { itemId: string; quantity: string }[] = [];
  for (let n = 0; n < 200; n++) {
    const itemId = form.get("item" + n);
    if (typeof itemId === "string" && itemId) lines.push({ itemId, quantity: String(form.get("qty" + n) ?? "") });
  }
  return lines;
}

export function Shell({ title, filters, view, setView, counts, onNew, newLabel, children, selected, close, panel, search, setSearch }: {
  title: string; filters: string[]; view: string; setView: (v: string) => void; counts: Record<string, number>; onNew?: () => void; newLabel: string;
  children: ReactNode; selected: string; close: () => void; panel: ReactNode; search: string; setSearch: (s: string) => void;
}) {
  return <div className="workspace">
    <div className="ws-bar"><h1>{title}</h1>
      {onNew && <ActionBar label={title + " actions"} groups={[[{ key: "new", caption: newLabel, primary: true, icon: <Add20Regular/>, onClick: onNew }]]}/>}</div>
    <div className="ws-bar ws-filters" role="group" aria-label={title + " filters"}>
      {filters.map(f => <button key={f} aria-pressed={view === f} onClick={() => setView(f)}>{f} · {counts[f] ?? 0}</button>)}
      <input type="search" placeholder="Search" aria-label={"Search " + title} value={search} onChange={e => setSearch(e.target.value)}/>
    </div>
    <div className={selected ? "ws-split" : ""}>
      <section className="ws-panel ws-list">{children}</section>
      {selected && <aside className="ws-panel ws-detail">
        <div className="ws-bar"><strong>{selected === "new" ? newLabel : "Details"}</strong><Button size="small" onClick={close}>Close panel</Button></div>
        {panel}
      </aside>}
    </div>
  </div>;
}

export function Table({ head, rows, label }: { head: string[]; rows: ReactNode[][]; label: string }) {
  return <div className="sp-scroll"><table className="sp-table" aria-label={label}>
    <thead><tr>{head.map((h, i) => <th key={h} className={i > 1 ? "num" : ""}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j > 1 ? "num" : ""}>{c}</td>)}</tr>)}</tbody>
  </table></div>;
}

function History({ legs }: { legs: { journalId: string; no: string; role: string; by: string; day: string; note: string }[] }) {
  if (!legs.length) return null;
  return <><h2>Movements</h2>
    {legs.map(l => <div key={l.journalId} className="ws-event">
      <small>{l.day} · {l.role} · {l.by} · <a href={"/p/inventory?view=journals&id=" + l.journalId}>{l.no}</a></small>
      {l.note && <p>{l.note}</p>}
    </div>)}</>;
}

// ---------- Transfers ----------

export function Transfers() {
  const user = useUser();
  const params = useSearchParams();
  const { query, mutation } = useLedger<TransferData>("/api/transfers");
  const [view, setView] = useState("Open");
  const [selected, select] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading transfers…</p>;
  const item = (id: string) => data.items.find(i => i.id === id);
  const place = (code: string) => data.locations.find(l => l.code === code)?.name ?? code;
  const filters: Record<string, (o: TransferData["orders"][number]) => boolean> = {
    Open: o => ["Draft", "In transit"].includes(o.status),
    "In transit": o => o.status === "In transit",
    Completed: o => o.status === "Completed",
    All: () => true,
  };
  const rows = data.orders.filter(filters[view]).filter(o =>
    [o.no, o.fromLocation, o.toLocation, o.status, o.reason, ...o.lines.map(l => item(l.itemId)?.name)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const operator = ["manager", "operator"].includes(data.role);
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) });
  const order = data.orders.find(o => o.id === selected);
  return <Shell title="Transfers" filters={Object.keys(filters)} view={view} setView={setView} search={search} setSearch={setSearch}
    counts={Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.orders.filter(f).length]))}
    onNew={operator ? () => { mutation.reset(); select("new"); } : undefined} newLabel="New transfer" selected={selected} close={() => select("")}
    panel={selected === "new" ? <form onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      act({ action: "Save", from: f.get("from"), to: f.get("to"), reason: f.get("reason"), lines: readLines(f) });
    }}>
      <label>From<select name="from" required defaultValue="MAIN">{data.locations.map(l => <option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}</select></label>
      <label>To<select name="to" required defaultValue=""><option disabled value="">Choose a location</option>
        {data.locations.map(l => <option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}</select></label>
      <label>Reason<input name="reason" required maxLength={250}/></label>
      <Lines items={data.items}/>
      <small>Quantities are in each item&apos;s base unit. Add locations in Inventory setup.</small>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <Button type="submit" appearance="primary" disabled={mutation.isPending}>Save draft</Button>
    </form> : order ? <TransferDetail key={order.id + order.revision} order={order} data={data} act={act} busy={mutation.isPending}
      error={mutation.error?.message} self={order.dispatcher === user.id && user.role !== "admin"}/> : <p>This transfer is no longer listed.</p>}>
    {!rows.length && <p>{data.orders.length ? "No matching transfers." : "No transfers yet. Move stock between locations with a transfer order."}</p>}
    {rows.map(o => {
      const transit = o.position.reduce((n, p) => n + p.inTransit, 0);
      return <button key={o.id} aria-pressed={selected === o.id} onClick={() => select(o.id)}>
        <span><small>{o.no} · {o.createdBy}</small><strong>{place(o.fromLocation)} → {place(o.toLocation)}</strong>
          <small>{o.lines.map(l => num(l.quantity) + " " + (item(l.itemId)?.name ?? "")).join(", ")}</small></span>
        <span><span className="lc-status" data-state={state(o.status)}>{o.status}</span>
          {transit > 0 && <small>{qty(transit)} in transit</small>}</span>
      </button>;
    })}
  </Shell>;
}

function TransferDetail({ order, data, act, busy, error, self }: {
  order: TransferData["orders"][number]; data: TransferData; act: Act; busy: boolean; error?: string; self: boolean;
}) {
  const item = (id: string) => data.items.find(i => i.id === id);
  const [note, setNote] = useState("");
  const open = order.position.filter(p => p.inTransit > 0);
  const [received, setReceived] = useState<Record<string, string>>(() => Object.fromEntries(open.map(p => [p.itemId + "/" + p.lot, String(p.inTransit / 1000)])));
  const manager = data.role === "manager", operator = manager || data.role === "operator";
  const base = { id: order.id, revision: order.revision };
  const chosen = () => open.map(p => ({ itemId: p.itemId, lot: p.lot, quantity: received[p.itemId + "/" + p.lot] ?? "" })).filter(l => l.quantity && Number(l.quantity) > 0);
  return <>
    <small>{order.no} · {order.status} · {order.createdBy}</small>
    <h2>{order.fromLocation} → {order.toLocation}</h2>
    <p>{order.reason}</p>
    <Table label="Requested" head={["Item", "Unit", "Quantity"]} rows={order.lines.map(l => [item(l.itemId)?.name ?? "", item(l.itemId)?.unit ?? "", num(l.quantity)])}/>
    {order.position.length > 0 && <><h2>Reconciliation</h2>
      <Table label="Reconciliation" head={["Item", "Lot", "Dispatched", "Received", "Rejected", "Written off", "In transit"]}
        rows={order.position.map(p => [item(p.itemId)?.name ?? "", p.lot || "—", qty(p.dispatched), qty(p.received), qty(p.rejected), qty(p.writtenOff),
          open.includes(p) && operator && !self ? <input aria-label={"Quantity to confirm for lot " + (p.lot || "none")} inputMode="decimal" className="sp-qty"
            value={received[p.itemId + "/" + p.lot] ?? ""} onChange={e => setReceived({ ...received, [p.itemId + "/" + p.lot]: e.target.value })}/> : qty(p.inTransit)])}/></>}
    <History legs={order.legs}/>
    {order.status === "Draft" && operator && <div className="ws-bar">
      {manager && <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Dispatch" })}>Dispatch</Button>}
      <Button disabled={busy} onClick={() => act({ ...base, action: "Cancel" })}>Cancel transfer</Button>
    </div>}
    {order.status === "In transit" && operator && <>
      {self ? <p>You dispatched this transfer. Someone at {order.toLocation} confirms what arrives.</p> : <small>Enter what arrived in the In transit column.</small>}
      <label>Note or reason<textarea rows={2} maxLength={250} value={note} onChange={e => setNote(e.target.value)}/></label>
      <div className="ws-bar">
        {!self && <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Receive", note, lines: chosen() })}>Confirm receipt</Button>}
        {!self && <Button disabled={busy} onClick={() => act({ ...base, action: "Reject", note, lines: chosen() })}>Reject back to {order.fromLocation}</Button>}
        {manager && <Button disabled={busy} onClick={() => act({ ...base, action: "Write off", note })}>Write off the rest</Button>}
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </>;
}

// ---------- Department supplies ----------

export function Supplies() {
  const user = useUser();
  const params = useSearchParams();
  const { query, mutation } = useLedger<SupplyData>("/api/supplies");
  const [view, setView] = useState(params.get("view") ?? "Open");
  const [selected, select] = useState(params.get("id") ?? "");
  const [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading requisitions…</p>;
  const store = ["manager", "operator"].includes(data.role);
  const item = (id: string) => data.items.find(i => i.id === id);
  const dept = (code: string) => data.departments.find(d => d.code === code)?.name ?? code;
  type Row = SupplyData["requisitions"][number];
  const decides = (r: Row) => r.requester !== user.id && (user.role === "admin" || (user.role === "head" && user.departmentCode === r.department));
  const filters: Record<string, (r: Row) => boolean> = {
    Open: r => ["Draft", "Submitted", "Approved"].includes(r.status),
    "To approve": r => r.status === "Submitted" && decides(r),
    "To issue": r => r.status === "Approved",
    Done: r => ["Issued", "Closed", "Rejected", "Cancelled"].includes(r.status),
    All: () => true,
  };
  const views = [...Object.keys(filters), ...(store || user.role === "admin" ? ["Consumption"] : [])];
  const rows = view === "Consumption" ? [] : data.requisitions.filter(filters[view] ?? filters.Open).filter(r =>
    [r.no, r.department, dept(r.department), r.status, r.reason, r.requestedBy].join(" ").toLowerCase().includes(search.toLowerCase()));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) });
  const req = data.requisitions.find(r => r.id === selected);
  const choices = data.departments.filter(d => !d.blocked && (store || user.role === "admin" || d.code === user.departmentCode));
  return <Shell title="Department supplies" filters={views} view={view} setView={v => { setView(v); select(""); }} search={search} setSearch={setSearch}
    counts={{ ...Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.requisitions.filter(f).length])), Consumption: data.consumption.length }}
    onNew={choices.length ? () => { mutation.reset(); select("new"); } : undefined} newLabel="New requisition" selected={selected} close={() => select("")}
    panel={selected === "new" ? <form onSubmit={e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      act({ action: "Save", department: f.get("department"), location: f.get("location"), reason: f.get("reason"), lines: readLines(f) });
    }}>
      <label>Department<select name="department" required defaultValue={user.departmentCode ?? ""}><option disabled value="">Choose a department</option>
        {choices.map(d => <option key={d.code} value={d.code}>{d.code} · {d.name}</option>)}</select></label>
      <label>From store<select name="location" defaultValue="MAIN">{data.locations.map(l => <option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}</select></label>
      <label>Purpose<input name="reason" required maxLength={250} placeholder="For example: Ward 3 weekly dressings"/></label>
      <Lines items={data.items}/>
      <small>Quantities are in each item&apos;s base unit. Your department head approves before the store issues.</small>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
      <Button type="submit" appearance="primary" disabled={mutation.isPending}>Save draft</Button>
    </form> : req ? <RequisitionDetail key={req.id + req.revision} req={req} data={data} act={act} busy={mutation.isPending}
      error={mutation.error?.message} mine={req.requester === user.id || user.role === "admin"} decides={decides(req)} dept={dept(req.department)}/>
      : <p>This requisition is no longer listed.</p>}>
    {view === "Consumption" ? <Consumption data={data}/> : <>
      {!rows.length && <p>{data.requisitions.length ? "No matching requisitions." : "No requisitions yet. A department asks the store for supplies here."}</p>}
      {rows.map(r => <button key={r.id} aria-pressed={selected === r.id} onClick={() => select(r.id)}>
        <span><small>{r.no} · {r.requestedBy}</small><strong>{dept(r.department)} · {r.reason}</strong>
          <small>{r.lines.map(l => num(l.quantity) + " " + (item(l.itemId)?.name ?? "")).join(", ")}</small></span>
        <span><span className="lc-status" data-state={state(r.status)}>{r.status}</span><small>from {r.location}</small></span>
      </button>)}
    </>}
  </Shell>;
}

function RequisitionDetail({ req, data, act, busy, error, mine, decides, dept }: {
  req: SupplyData["requisitions"][number]; data: SupplyData; act: Act; busy: boolean; error?: string; mine: boolean; decides: boolean; dept: string;
}) {
  const item = (id: string) => data.items.find(i => i.id === id);
  const store = ["manager", "operator"].includes(data.role);
  const [note, setNote] = useState("");
  const issued = (id: string) => req.position.filter(p => p.itemId === id).reduce((n, p) => n + p.issued, 0);
  const returned = (id: string) => req.position.filter(p => p.itemId === id).reduce((n, p) => n + p.returned, 0);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => Object.fromEntries(req.lines.map(l =>
    [l.itemId, String(req.status === "Submitted" ? l.quantity : Math.max(0, (l.approved ?? 0) - issued(l.itemId) / 1000))])));
  const [backs, setBacks] = useState<Record<string, string>>({});
  const base = { id: req.id, revision: req.revision };
  const editing = (req.status === "Submitted" && decides) || (req.status === "Approved" && store);
  return <>
    <small>{req.no} · {req.status} · requested by {req.requestedBy}{req.approvedBy && " · decided by " + req.approvedBy}</small>
    <h2>{dept} · {req.reason}</h2>
    {req.decisionNote && <p>{req.decisionNote}</p>}
    <Table label="Lines" head={["Item", "Unit", "Requested", "Approved", "Issued", "Returned", ...(editing ? [req.status === "Submitted" ? "Approve" : "Issue now"] : [])]}
      rows={req.lines.map(l => [item(l.itemId)?.name ?? "", item(l.itemId)?.unit ?? "", num(l.quantity), l.approved === undefined ? "—" : num(l.approved),
        qty(issued(l.itemId)), qty(returned(l.itemId)),
        ...(editing ? [<input key="q" className="sp-qty" inputMode="decimal" aria-label={"Quantity for " + item(l.itemId)?.name}
          value={amounts[l.itemId] ?? ""} onChange={e => setAmounts({ ...amounts, [l.itemId]: e.target.value })}/>] : [])])}/>
    {req.position.length > 0 && <><h2>Lots issued</h2>
      <Table label="Lots issued" head={["Item", "Lot", "Issued", "Returned", "Value (UGX)", ...(store ? ["Take back"] : [])]}
        rows={req.position.map(p => [item(p.itemId)?.name ?? "", p.lot || "—", qty(p.issued), qty(p.returned), num(p.value / 1000),
          ...(store ? [p.issued > p.returned ? <input key="r" className="sp-qty" inputMode="decimal" aria-label={"Return for lot " + (p.lot || "none")}
            value={backs[p.itemId + "/" + p.lot] ?? ""} onChange={e => setBacks({ ...backs, [p.itemId + "/" + p.lot]: e.target.value })}/> : "—"] : [])])}/></>}
    <History legs={req.legs}/>
    <label>Note or reason<textarea rows={2} maxLength={250} value={note} onChange={e => setNote(e.target.value)}/></label>
    <div className="ws-bar">
      {req.status === "Draft" && mine && <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Submit", note })}>Submit for approval</Button>}
      {["Draft", "Submitted"].includes(req.status) && mine && <Button disabled={busy} onClick={() => act({ ...base, action: "Cancel", note })}>Cancel requisition</Button>}
      {req.status === "Submitted" && decides && <>
        <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Approve", note,
          lines: req.lines.map(l => ({ itemId: l.itemId, approved: amounts[l.itemId] ?? "0" })) })}>Approve</Button>
        <Button disabled={busy} onClick={() => act({ ...base, action: "Reject", note })}>Reject</Button></>}
      {req.status === "Approved" && store && <>
        <Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Issue", note,
          lines: req.lines.map(l => ({ itemId: l.itemId, quantity: amounts[l.itemId] ?? "" })).filter(l => Number(l.quantity) > 0) })}>Issue</Button>
        {data.role === "manager" && <Button disabled={busy} onClick={() => act({ ...base, action: "Close", note })}>Close the rest</Button>}</>}
      {store && Object.values(backs).some(v => Number(v) > 0) && <Button disabled={busy} onClick={() => act({ ...base, action: "Return", note,
        lines: req.position.map(p => ({ itemId: p.itemId, lot: p.lot, quantity: backs[p.itemId + "/" + p.lot] ?? "" })).filter(l => Number(l.quantity) > 0) })}>
        Take back returns</Button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </>;
}

function Consumption({ data }: { data: SupplyData }) {
  const item = (id: string) => data.items.find(i => i.id === id);
  if (!data.consumption.length) return <p>Nothing has been issued to a department yet.</p>;
  return <div className="ws-detail">
    <small>Net issues to each department at cost: value issued less value returned.</small>
    <Table label="Consumption by cost centre" head={["Department", "Cost centre", "Items (issued / returned)", "Net value (UGX)"]}
      rows={data.consumption.map(c => [c.name, c.costCenter || "—",
        c.quantity.map(q => (item(q.itemId)?.name ?? "") + " " + num(q.issued) + " / " + num(q.returned)).join("; "), num(c.value)])}/>
  </div>;
}
