"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { Shell } from "../Supplies";
import { moneyPattern, plural, useRegister, values, whole } from "../useRegister";
import { methods } from "@/shared/purchases";
import { charged, checkTotal, inKitchen, stations, type CheckLine } from "@/shared/restaurant";
import { kampalaToday } from "@/shared/validate";
import type { readRestaurant } from "@/server/restaurant";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readRestaurant>>;
type Row = Data["checks"][number];
type Dish = Data["menu"][number];
type Act = (body: Record<string, unknown>, done?: () => void) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const LATE = 20;

export function Restaurant() {
  const params = useSearchParams();
  // The kitchen needs new orders quickly.
  const { query, mutation } = useRegister<Data>("restaurant", ["sales", "inventory", "finance"], 10000);
  const [view, setView] = useState(params.get("view") ?? "Open checks"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  const [now, setNow] = useState(0);
  useEffect(() => { const tick = () => setNow(Date.now()); tick(); const t = setInterval(tick, 30000); return () => clearInterval(t); }, []);
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading restaurant…</p>;
  const filters: Record<string, (c: Row) => boolean> = {
    "Open checks": c => c.status === "Open" && c.kind === "Table", "Bulk orders": c => c.status === "Open" && c.kind === "Bulk",
    Settled: c => c.status === "Settled", Cancelled: c => c.status === "Cancelled",
  };
  const match = (...parts: string[]) => parts.join(" ").toLowerCase().includes(search.toLowerCase());
  const queue = data.checks.filter(c => c.status === "Open").flatMap(c => c.lines.filter(l => l.status === "Sent" || l.status === "Ready").map(line => ({ check: c, line })))
    .filter(({ check, line }) => match(check.no, check.label, line.name, line.station)).sort((a, b) => a.line.sentAt.localeCompare(b.line.sentAt));
  const rows = data.checks.filter(filters[view] ?? (() => false)).filter(c => match(c.no, c.label, c.customer, c.waiter, c.sale?.invoice ?? ""));
  const menu = data.menu.filter(m => match(m.name, m.category, m.station));
  const act: Act = (body, done) => mutation.mutate(body, { onSuccess: ({ id }) => { if (view !== "Kitchen") select(id); done?.(); } });
  const shared = { data, act, busy: mutation.isPending };
  const check = data.checks.find(c => c.id === selected), dish = data.menu.find(m => m.id === selected);
  const onMenu = view === "Menu", late = (l: CheckLine) => l.status === "Sent" && now - Date.parse(l.sentAt) > LATE * 60000;
  return <Shell title="Restaurant" refresh={() => void query.refetch()} filters={["Open checks", "Bulk orders", "Kitchen", "Settled", "Cancelled", "Menu"]} view={view} setView={v => { setView(v); select(""); }}
    counts={{ ...Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.checks.filter(f).length])), Kitchen: data.checks.filter(c => c.status === "Open").flatMap(c => c.lines).filter(l => l.status === "Sent").length, Menu: data.menu.filter(m => !m.blocked).length }}
    search={search} setSearch={setSearch} onNew={view === "Kitchen" || (onMenu ? !data.manager : !data.write) ? undefined : () => select("new")} newLabel={onMenu ? "New menu item" : "New check"} selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}
      {selected === "new" ? onMenu ? <DishForm key="new" {...shared}/> : <Open {...shared} bulk={view === "Bulk orders"}/> : dish ? <DishForm key={dish.id + dish.revision} dish={dish} {...shared}/> : check ? <Detail key={check.id} c={check} {...shared}/> : <p>This record is no longer listed.</p>}</>}>
    {view === "Kitchen" ? <>{mutation.error && <p role="alert">{mutation.error.message}</p>}{!queue.length && <p>The kitchen queue is empty.</p>}
      <div className="rg-kitchen">{queue.map(({ check: c, line: l }) => <article key={l.key} className={"rg-ticket" + (late(l) ? " late" : "")} aria-label={l.quantity + " " + l.name}>
        <small>{c.no} · {c.label} · {l.station}</small><strong>{l.quantity} × {l.name}</strong>{l.note && <span>{l.note}</span>}
        {l.refires > 0 && <span className="late">Refire {l.refires}: {l.reason}</span>}
        <small>{now ? Math.max(0, Math.floor((now - Date.parse(l.sentAt)) / 60000)) + " min" : ""}{late(l) && " · late"}</small>
        {data.write && <Button appearance={l.status === "Sent" ? "primary" : "secondary"} disabled={mutation.isPending} onClick={() => act({ id: c.id, revision: c.revision, action: l.status === "Sent" ? "Ready" : "Serve", key: l.key })}>{l.status === "Sent" ? "Ready" : "Served"}</Button>}
      </article>)}</div></> : onMenu ? <>
      {!menu.length && <p>{data.menu.length ? "No matching menu items." : "The menu is empty. Add dishes, or put stock items such as bottled drinks on the menu."}</p>}
      {menu.map(m => <button key={m.id} aria-pressed={selected === m.id} onClick={() => select(m.id)}><span><small>{m.category} · {m.station}</small><strong>{m.name}</strong><small>{m.kind === "Dish" ? "Dish" : "Stock item"}</small></span>
        <span>{m.blocked && <span className="lc-status" data-state="terminated">Off the menu</span>}<small>UGX {whole(m.price)}</small></span></button>)}
    </> : <>{!rows.length && <p>{data.checks.length ? "No matching checks." : data.menu.length ? "No checks yet. Open one for a table or a bulk order." : "Start with the Menu view, then open a check."}</p>}
      {rows.map(c => <button key={c.id} aria-pressed={selected === c.id} onClick={() => select(c.id)}><span><small>{c.no} · {c.waiter}{c.dueOn && " · needed " + c.dueOn}</small><strong>{c.label}</strong><small>{c.customer || "Walk-in"} · {plural(charged(c.lines).length, "line")}</small></span>
        <span><span className="lc-status" data-state={c.status === "Settled" ? "active" : c.status === "Cancelled" ? "terminated" : "draft"}>{c.status === "Open" && inKitchen(c.lines).length ? "In preparation" : c.status}</span><small>UGX {whole(checkTotal(c.lines))}</small></span></button>)}</>}
  </Shell>;
}

function Open({ data, act, busy, bulk }: Panel & { bulk: boolean }) {
  const [kind, setKind] = useState(bulk ? "Bulk" : "Table");
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Open", ...values(e.currentTarget) }); }}>
    <label>Type<select name="kind" value={kind} onChange={e => setKind(e.target.value)}><option value="Table">Table check</option><option value="Bulk">Bulk order</option></select></label>
    <label>{kind === "Table" ? "Table or guest" : "Event or delivery"}<input name="label" required maxLength={80}/></label>
    <label>Customer<select name="customerId" required={kind === "Bulk"} defaultValue=""><option value="">{kind === "Bulk" ? "Choose" : "Walk-in"}</option>{data.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {kind === "Bulk" && <label>Needed on<input name="dueOn" type="date" required min={kampalaToday()}/></label>}
    <label>Store for stock items<select name="location">{data.locations.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
    <Button type="submit" appearance="primary" disabled={busy}>Open check</Button>
  </form>;
}

function DishForm({ dish, data, act, busy }: Panel & { dish?: Dish }) {
  const [kind, setKind] = useState(dish?.kind ?? "Dish"), free = data.stock.filter(s => !data.menu.some(m => m.refId === s.id));
  if (dish && !data.manager) return <><h2>{dish.name}</h2><p>{dish.category} · {dish.station} · UGX {whole(dish.price)}</p></>;
  return <form onSubmit={e => { e.preventDefault(); const f = values(e.currentTarget); act({ action: "Menu", ...dish && { id: dish.id, revision: dish.revision }, ...f, blocked: f.blocked === "on" }); }}>
    {!dish && <label>Type<select name="kind" value={kind} onChange={e => setKind(e.target.value)}><option value="Dish">Dish made here</option><option value="Stock">Stock item, such as a bottled drink</option></select></label>}
    {kind === "Dish" ? <label>Name<input name="name" required maxLength={120} defaultValue={dish?.name}/></label> : dish ? <h2>{dish.name}</h2> :
      <label>Stock item<select name="refId" required defaultValue=""><option value="" disabled>Choose</option>{free.map(s => <option key={s.id} value={s.id}>{s.no} · {s.name} ({s.unit})</option>)}</select></label>}
    <div className="rg-pair"><label>Category<input name="category" required maxLength={60} defaultValue={dish?.category} list="menu-categories"/></label>
      <datalist id="menu-categories">{[...new Set(data.menu.map(m => m.category))].map(c => <option key={c}>{c}</option>)}</datalist>
      <label>Prepared at<select name="station" defaultValue={dish?.station ?? (kind === "Dish" ? "Kitchen" : "Counter")} key={kind}>{stations.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Price (UGX, tax included)<input name="price" required inputMode="numeric" pattern="\d{1,9}" defaultValue={dish?.price}/></label></div>
    <label className="rg-check"><input type="checkbox" name="blocked" defaultChecked={dish?.blocked}/>Off the menu</label>
    <Button type="submit" appearance="primary" disabled={busy}>Save</Button>
    <small>Counter items are handed over at once. Kitchen and bar items join the queue.</small>
  </form>;
}

function Detail({ c, data, act, busy }: Panel & { c: Row }) {
  const base = { id: c.id, revision: c.revision }, open = c.status === "Open" && data.write, menu = data.menu.filter(m => !m.blocked);
  const [lines, set] = useState([{ key: 0, menuId: "", quantity: "1", note: "" }]), [mode, setMode] = useState("Paid"), [method, setMethod] = useState("Cash");
  const patch = (key: number, change: object) => set(lines.map(l => l.key === key ? { ...l, ...change } : l));
  const move = (action: string, l: CheckLine) => {
    const needs = action === "Refire" || (action === "Void" && l.status !== "New");
    const reason = needs ? window.prompt(action === "Void" ? "Why is " + l.name + " voided?" : "Why is " + l.name + " made again?")?.trim() : "";
    if (!needs || reason) act({ ...base, action, key: l.key, reason });
  };
  return <>
    <small>{c.no} · {c.kind === "Bulk" ? "Bulk order needed " + c.dueOn : "Table check"} · {c.waiter}</small><h2>{c.label}</h2>
    <p>{c.customer || "Walk-in"} · <strong>UGX {whole(checkTotal(c.lines))}</strong>{c.closedBy && " · " + c.status + " by " + c.closedBy}</p>
    {c.sale && <p>{c.sale.invoice ? "Invoice" : "Proforma"} <a href={"/p/sales?view=" + (c.sale.invoice ? "invoices" : "orders") + "&id=" + c.sale.id}>{c.sale.invoice ?? c.sale.no}</a> · {c.sale.status}</p>}
    {c.lines.map(l => <div key={l.key} className="rg-row"><div className={l.status === "Void" ? "rg-void" : ""}><strong>{l.quantity} × {l.name}</strong><small>{l.status} · UGX {whole(l.quantity * l.price)}{l.note && " · " + l.note}{l.refires > 0 && " · refired " + l.refires}{l.reason && " · " + l.reason}</small></div>
      {open && <div>{l.status === "Sent" && <Button size="small" disabled={busy} onClick={() => move("Ready", l)}>Ready</Button>}{l.status === "Ready" && <Button size="small" disabled={busy} onClick={() => move("Serve", l)}>Served</Button>}
        {["Ready", "Served"].includes(l.status) && l.station !== "Counter" && <Button size="small" disabled={busy} onClick={() => move("Refire", l)}>Refire</Button>}
        {l.status !== "Void" && (data.manager || l.status === "New") && <Button size="small" disabled={busy} onClick={() => move("Void", l)}>Void</Button>}</div>}</div>)}
    {open && <>
      {c.lines.some(l => l.status === "New") && <p><Button appearance="primary" disabled={busy} onClick={() => act({ ...base, action: "Send" })}>Send order</Button></p>}
      <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Add", lines: lines.map(({ menuId, quantity, note }) => ({ menuId, quantity, note })) }, () => set([{ key: Date.now(), menuId: "", quantity: "1", note: "" }])); }}>
        <fieldset className="rg-lines"><legend>Add items</legend>{lines.map((l, n) => <div key={l.key} className="rg-line menu">
          <select required aria-label={"Menu item " + (n + 1)} value={l.menuId} onChange={e => patch(l.key, { menuId: e.target.value })}><option value="" disabled>Choose</option>{menu.map(m => <option key={m.id} value={m.id}>{m.name} · {whole(m.price)}</option>)}</select>
          <input required aria-label={"Quantity " + (n + 1)} type="number" min={1} max={9999} value={l.quantity} onChange={e => patch(l.key, { quantity: e.target.value })}/>
          <input aria-label={"Note " + (n + 1)} placeholder="Note" maxLength={200} value={l.note} onChange={e => patch(l.key, { note: e.target.value })}/>
          <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove line " + (n + 1)} disabled={lines.length === 1} onClick={() => set(lines.filter(x => x !== l))}/></div>)}
          <Button size="small" icon={<Add20Regular/>} onClick={() => set([...lines, { key: Math.max(...lines.map(l => l.key)) + 1, menuId: "", quantity: "1", note: "" }])}>Another item</Button></fieldset>
        <Button type="submit" disabled={busy || !menu.length}>Add to check</Button></form>
      {c.kind === "Bulk" && charged(c.lines).length > 0 && <p><Button disabled={busy} onClick={() => act({ ...base, action: "Proforma" })}>{c.sale?.status === "Quote" ? "Update proforma" : "Create proforma"}</Button></p>}
      {data.manager && charged(c.lines).length > 0 && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Settle", ...values(e.currentTarget) }); }}><h2>Settle</h2>
        {inKitchen(c.lines).length > 0 ? <p>{plural(inKitchen(c.lines).length, "line")} not ready yet.</p> : <>
          <div className="rg-pair"><label>Payment<select name="mode" value={mode} onChange={e => setMode(e.target.value)}><option value="Paid">Paid in full</option>{c.customerId && <><option value="Partial">Part paid</option><option value="Credit">On account</option></>}</select></label>
            {mode === "Partial" && <label>Amount paid (UGX)<input name="amount" required inputMode="decimal" pattern={moneyPattern}/></label>}
            {mode !== "Credit" && <><label>Method<select name="method" value={method} onChange={e => setMethod(e.target.value)}>{methods.map(m => <option key={m}>{m}</option>)}</select></label><label>Payment reference<input name="paymentRef" maxLength={100} required={method !== "Cash"}/></label></>}</div>
          <Button type="submit" appearance="primary" disabled={busy}>Settle and invoice</Button></>}</form>}
      {!data.manager && charged(c.lines).length > 0 && <small>A Sales manager settles the check, because that posts an invoice.</small>}
      {!charged(c.lines).some(l => l.status !== "New") && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Cancel", ...values(e.currentTarget) }); }}>
        <label>Reason to cancel<input name="reason" required maxLength={200}/></label><Button type="submit" disabled={busy}>Cancel check</Button></form>}
    </>}
  </>;
}
