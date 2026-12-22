"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@fluentui/react-components";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { request } from "@/lib/api";
import { RegisterHeader } from "../RegisterHeader";
import { Table } from "../Supplies";
import { moment, plural, ugx, useRegister, values } from "../useRegister";
import { across, areaName, areas, consolidated, sharedStock, type OrgColumn, type OrgFigures } from "@/shared/enterprise";
import { kampalaToday } from "@/shared/validate";
import { methods } from "@/shared/purchases";
import type { readLinks } from "@/server/links";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readLinks>>;
type Row = Data["links"][number];
type Act = (body: Record<string, unknown>, done?: (r: { id: string; code?: string; invoice?: string; gross?: number }) => void) => void;
interface Shop { locations: { code: string; name: string }[]; items: { id: string; no: string; name: string; unit: string; price: number; service: boolean; available: Record<string, number> }[]; recent: { invoice: string | null; posted: string; gross: number; postedBy: string }[] }
const views = ["Overview", "Stock", "Statements", "Open invoices", "Ledger", "Approvals", "Alerts", "Activity", "Central sales", "Links"];
const amount = (n: number | null | undefined) => typeof n === "number" ? ugx(n) : "Not shared";
const qty = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 3 });

export function Enterprise() {
  const today = kampalaToday();
  const { query, mutation } = useRegister<Data, { id: string; code?: string; invoice?: string; gross?: number }>("enterprise", ["enterprise-figures", "enterprise-shop"]);
  const [view, setView] = useState("Overview"), [search, setSearch] = useState(""), [notice, setNotice] = useState("");
  const [from, setFrom] = useState(today.slice(0, 8) + "01"), [to, setTo] = useState(today);
  const figures = useQuery({ queryKey: ["enterprise-figures", from, to], queryFn: () => request<{ orgs: OrgColumn[] }>("/api/enterprise?view=figures&from=" + from + "&to=" + to), enabled: view !== "Links" && !!from && !!to && from <= to, refetchInterval: 60000 });
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading linked organisations…</p>;
  const act: Act = (body, done) => { setNotice(""); mutation.mutate(body, { onSuccess: r => done?.(r) }); };
  const orgs = figures.data?.orgs ?? [], word = search.trim().toLowerCase(), hit = (...v: (string | number)[]) => v.join(" ").toLowerCase().includes(word);
  const shops = data.links.filter(l => !l.given && l.state === "Active" && l.level === "operate" && l.grants.includes("shop"));
  const shared = { act, busy: mutation.isPending, orgs, hit };
  const dated = !["Links", "Central sales", "Approvals", "Alerts", "Stock", "Activity"].includes(view);
  return <div className="workspace">
    <RegisterHeader title="Linked organisations" search={search} setSearch={setSearch} newLabel="" filters={views} view={view} setView={v => { setView(v); setNotice(""); mutation.reset(); }}
      counts={{ Approvals: orgs.reduce((n, o) => n + (o.figures?.approvals?.length ?? 0), 0), Links: data.links.filter(l => l.state === "Active").length }} refresh={() => { void query.refetch(); void figures.refetch(); }}/>
    {dated && <div className="ws-bar" style={{ justifyContent: "flex-start", gap: 16 }}><label>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)}/></label></div>}
    {mutation.error && <p role="alert">{mutation.error.message}</p>}{notice && <p role="status">{notice}</p>}
    <section className="ws-panel"><div className="rg-body">
      {view === "Links" ? <Links data={data} act={act} busy={mutation.isPending} hit={hit}/>
        : figures.error ? <p role="alert">{figures.error.message}</p> : !figures.data ? <p>Loading figures…</p>
        : view === "Central sales" ? shops.length ? <Sell shops={shops} act={act} busy={mutation.isPending} notice={setNotice}/> : <p>No shop lets you sell for it. The other organisation shares Central sales, and your administrator allows you to act there under Links.</p>
        : <View view={view} {...shared} operate={id => data.links.find(l => l.id === id)?.level === "operate"}/>}
    </div></section>
  </div>;
}

function View({ view, orgs, hit, act, busy, operate }: { view: string; orgs: OrgColumn[]; hit: (...v: (string | number)[]) => boolean; act: Act; busy: boolean; operate: (id: string) => boolean }) {
  const each = <T,>(pick: (f: OrgFigures) => T[] | null) => orgs.flatMap(o => (o.figures && pick(o.figures) || []).map(r => ({ org: o, r })));
  if (view === "Overview") {
    const lines: [string, (f: OrgFigures) => number | null | undefined][] = [["Net sales", f => f.finance?.sales], ["Net profit", f => f.finance?.profit], ["Cash and bank", f => f.finance?.funds], ["Owed by customers", f => f.finance?.receivable], ["Of that, overdue", f => f.finance?.overdue], ["Owed to suppliers", f => f.finance?.payable], ["Stock value", f => f.stock?.value]];
    const counts: [string, (f: OrgFigures) => number | null | undefined][] = [["Items to reorder", f => f.stock?.low], ["Lots expired or expiring", f => f.stock?.expiring], ["Claims to approve", f => f.approvals?.length]];
    const rows = lines.filter(([name]) => hit(name)).map(([name, pick]) => [name, "UGX", ...orgs.map(o => amount(o.figures && pick(o.figures))), amount(across(orgs, pick))]);
    return <><Table label="Comparison" head={["Figure", "Unit", ...orgs.map(o => o.name), "Together"]} rows={[...rows, ...counts.filter(([name]) => hit(name)).map(([name, pick]) => [name, "", ...orgs.map(o => (o.figures && pick(o.figures)) ?? "Not shared"), across(orgs, pick) ?? "Not shared"])]}/>
      <small>{orgs.length === 1 ? "No linked organisation yet. Join one under Links with the code they give you." : "Together adds up only what is shared. Sales and profit cover the dates above; the rest is as at the last date or today."}</small></>;
  }
  if (view === "Stock") {
    const { orgs: sharing, rows } = sharedStock(orgs), list = rows.filter(r => hit(r.name));
    return list.length ? <><Table label="Stock across organisations" head={["Item", "Unit", ...sharing.map(o => o.name), "Together", "Value UGX"]} rows={list.map(r => [r.name, r.unit, ...r.quantities.map(q => q === null ? "–" : qty(q)), qty(r.quantities.reduce<number>((a, b) => a + (b ?? 0), 0)), ugx(r.value)])}/>
      <small>Items with the same name and unit share a line.</small></> : <p>No stock to show.</p>;
  }
  if (view === "Statements") {
    const block = (title: string, figure: "period" | "balance", kinds: string[]) => {
      const { orgs: sharing, rows } = consolidated(orgs, figure, kinds), sign = (kind: string) => ["Income", "Liability", "Equity"].includes(kind) ? -1 : 1;
      return <><h2>{title}</h2>{rows.length ? <Table label={title} head={["Account", "Name", ...sharing.map(o => o.name), "Together"]} rows={rows.filter(r => hit(r.code, r.name)).map(r => [r.code, r.name, ...r.amounts.map(a => ugx(a * sign(r.kind))), ugx(r.total * sign(r.kind))])}/> : <p>Nothing posted.</p>}</>;
    };
    return <>{block("Profit & loss", "period", ["Income", "Expense"])}{block("Balance sheet", "balance", ["Asset", "Liability", "Equity"])}
      <small>Account 1480 holds stock sent between linked organisations. It cancels out in Together once both share Finance and the goods have arrived.</small></>;
  }
  if (view === "Open invoices") {
    const list = each(f => f.finance?.bills ?? null).filter(({ org, r }) => hit(org.name, r.party, r.no, r.side));
    return list.length ? <Table label="Open invoices" head={["Organisation", "Party", "Side", "Document", "Due", "Age in days", "Open UGX"]} rows={list.map(({ org, r }) => [org.name, r.party, r.side, r.no, r.due, r.bucket, ugx(r.open)])}/> : <p>No open invoices.</p>;
  }
  if (view === "Ledger") {
    const list = each(f => f.finance?.entries ?? null).filter(({ org, r }) => hit(org.name, r.no, r.source, r.description)).sort((a, b) => b.r.day.localeCompare(a.r.day));
    return list.length ? <><Table label="Ledger entries" head={["Organisation", "Description", "Date", "Document", "Source", "Amount UGX"]} rows={list.map(({ org, r }) => [org.name, r.description, r.day, r.no, r.source, ugx(r.amount)])}/><small>The latest 200 entries of each organisation in these dates.</small></> : <p>No entries in these dates.</p>;
  }
  if (view === "Approvals") {
    const list = each(f => f.approvals).filter(({ org, r }) => hit(org.name, r.no, r.claimant, r.description));
    if (!list.length) return <p>No expense claims are waiting.</p>;
    return <>{list.map(({ org, r }) => <div key={r.id} className="rg-row"><div><strong>{org.name} · {r.claimant} · UGX {ugx(r.amount)}</strong><small>{r.no} · {r.day} · {r.description}</small></div>
      {org.own ? <div><a href={"/p/expenses?id=" + r.id}>Open</a></div> : operate(org.id) ? <form onSubmit={e => {
        e.preventDefault(); const decision = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        act({ action: "Decide", id: org.id, claimId: r.id, revision: r.revision, decision, note: values(e.currentTarget).note });
      }} className="ws-bar"><input name="note" maxLength={250} aria-label={"Note for " + r.no} placeholder="Note, needed to reject"/>
        <Button type="submit" value="Approve" appearance="primary" disabled={busy}>Approve</Button><Button type="submit" value="Reject" disabled={busy}>Reject</Button></form> : <small>View only</small>}</div>)}</>;
  }
  if (view === "Alerts") {
    const low = each(f => f.stock?.items.filter(i => i.low) ?? null).filter(({ org, r }) => hit(org.name, r.name)), lots = each(f => f.stock?.lots ?? null).filter(({ org, r }) => hit(org.name, r.item, r.lot));
    const late = each(f => f.finance?.bills.filter(b => b.bucket !== "Current") ?? null).filter(({ org, r }) => hit(org.name, r.party, r.no));
    return <><h2>Reorder</h2>{low.length ? <Table label="Reorder" head={["Organisation", "Item", "Usable"]} rows={low.map(({ org, r }) => [org.name, r.name, qty(r.available) + " " + r.unit])}/> : <p>Nothing to reorder.</p>}
      <h2>Expired or expiring within 30 days</h2>{lots.length ? <Table label="Expiring lots" head={["Organisation", "Item", "Lot", "Expires", "Quantity"]} rows={lots.map(({ org, r }) => [org.name, r.item, r.lot, r.expiry, qty(r.quantity)])}/> : <p>No lots are close to expiry.</p>}
      <h2>Overdue invoices</h2>{late.length ? <Table label="Overdue invoices" head={["Organisation", "Party", "Document", "Due", "Open UGX"]} rows={late.map(({ org, r }) => [org.name, r.party, r.no, r.due, ugx(r.open)])}/> : <p>Nothing is overdue.</p>}</>;
  }
  const list = each(f => f.activity).filter(({ org, r }) => hit(org.name, r.who, r.what, r.field)).sort((a, b) => b.r.at.localeCompare(a.r.at));
  return list.length ? <>{list.map(({ org, r }, i) => <div key={i} className="ws-event"><small>{moment(r.at)} · {org.name} · {r.who}</small><p>{r.what} · {r.field}{r.to && " · " + r.to.slice(0, 160)}</p></div>)}</> : <p>No shared activity.</p>;
}

function Grants({ chosen }: { chosen: string[] }) {
  return <fieldset className="rg-lines"><legend>What they may use</legend>{areas.map(a => <label key={a.id} className="rg-check"><input type="checkbox" name="grants" value={a.id} defaultChecked={chosen.includes(a.id)}/><span><strong>{a.name}</strong><small> {a.description}</small></span></label>)}</fieldset>;
}
const picked = (form: HTMLFormElement) => new FormData(form).getAll("grants");

function Links({ data, act, busy, hit }: { data: Data; act: Act; busy: boolean; hit: (...v: string[]) => boolean }) {
  const [code, setCode] = useState("");
  const shown = data.links.filter(l => hit(l.name, l.state));
  return <>
    {data.admin && <div className="rg-pair">
      <details><summary>Share with another organisation</summary><form onSubmit={e => { e.preventDefault(); act({ action: "Offer", grants: picked(e.currentTarget) }, r => setCode(r.code ?? "")); }}>
        <Grants chosen={[]}/><Button type="submit" appearance="primary" disabled={busy}>Create a code</Button><small>Give the code to their administrator yourself. It works once, for seven days.</small></form></details>
      <details><summary>Join with a code</summary><form onSubmit={e => { e.preventDefault(); const form = e.currentTarget; act({ action: "Join", code: values(form).code }, () => form.reset()); }}>
        <label>Code<input name="code" required maxLength={80} autoComplete="off"/></label><Button type="submit" appearance="primary" disabled={busy}>Join</Button><small>You will see what they chose to share. They see nothing of yours unless you share too.</small></form></details>
    </div>}
    {code && <div role="status"><p>Copy this code now. It is not shown again.</p><p className="rg-code">{code}</p><Button size="small" onClick={() => setCode("")}>Done</Button></div>}
    {[["You can open", shown.filter(l => !l.given)], ["You share with", shown.filter(l => l.given)]].map(([title, list]) => <div key={title as string}><h2>{title as string}</h2>
      {!(list as Row[]).length && <p>None.</p>}{(list as Row[]).map(l => <LinkRow key={l.id + l.revision} l={l} data={data} act={act} busy={busy}/>)}</div>)}
  </>;
}

function LinkRow({ l, data, act, busy }: { l: Row; data: Data; act: Act; busy: boolean }) {
  const live = l.state === "Active", open = live || l.state === "Paused" || l.state === "Offered";
  return <article className="rg-row" style={{ display: "block" }} aria-label={l.name || "Unused code"}>
    <div className="ws-bar"><strong>{l.name || "Code not used yet"}</strong><span className="lc-status" data-state={live ? "active" : l.state === "Offered" ? "draft" : "terminated"}>{l.state}</span></div>
    <small>{l.grants.map(areaName).join(", ")}{l.since ? " · since " + moment(l.since) : " · until " + l.expiresOn}{l.problem && " · " + l.problem}</small>
    {l.people.length > 0 && <small>{l.given ? "Their people: " : "People: "}{l.people.map(p => p.name + (p.level === "operate" ? " (can act)" : "")).join(", ")}</small>}
    {data.admin && open && <details><summary>Manage</summary>
      {l.given && l.state !== "Paused" && <form onSubmit={e => { e.preventDefault(); act({ action: "Grants", id: l.id, revision: l.revision, grants: picked(e.currentTarget) }); }}><Grants chosen={l.grants}/><Button type="submit" disabled={busy}>Save what is shared</Button></form>}
      {!l.given && live && <form onSubmit={e => { e.preventDefault(); act({ action: "Access", id: l.id, ...values(e.currentTarget) }); }}><div className="rg-pair">
        <label>Person<select name="userId" required defaultValue=""><option value="" disabled>Choose</option>{data.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Can<select name="level"><option value="view">View</option><option value="operate">View and act</option><option value="">Nothing</option></select></label></div>
        <Button type="submit" disabled={busy}>Save access</Button><small>Administrators can always view. Selling or approving there needs View and act, for administrators too.</small></form>}
      <form onSubmit={e => { e.preventDefault(); act({ action: "End", id: l.id, revision: l.revision, ...values(e.currentTarget) }); }}><label>Reason to end this link<input name="reason" required maxLength={250}/></label>
        <Button type="submit" disabled={busy}>End link</Button><small>Their records, totals and actions disappear for the other side at once. Both organisations keep their own records.</small></form>
    </details>}
  </article>;
}

function Sell({ shops, act, busy, notice }: { shops: Row[]; act: Act; busy: boolean; notice: (s: string) => void }) {
  const [link, setLink] = useState(shops[0].id), [location, setLocation] = useState(""), [lines, set] = useState([{ key: 0, itemId: "", quantity: "1" }]), [method, setMethod] = useState("Cash");
  // One key per sale, so pressing the button twice or retrying after a lost connection cannot sell twice.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const shop = useQuery({ queryKey: ["enterprise-shop", link], queryFn: () => request<Shop>("/api/enterprise?view=shop&link=" + link) });
  if (shop.error) return <p role="alert">{shop.error.message}</p>;
  if (!shop.data) return <p>Loading the shop…</p>;
  const { items, locations, recent } = shop.data, place = location || locations[0]?.code, find = (id: string) => items.find(i => i.id === id);
  const sum = lines.reduce((n, l) => n + (find(l.itemId)?.price ?? 0) * (Number(l.quantity) || 0), 0);
  return <>
    <form onSubmit={e => { e.preventDefault(); const f = values(e.currentTarget);
      act({ action: "Sell", id: link, key, location: place, method, paymentRef: f.paymentRef ?? "", lines: lines.map(l => ({ itemId: l.itemId, quantity: l.quantity, service: find(l.itemId)?.service ?? false })) },
        r => { notice("Sold on invoice " + r.invoice + " for UGX " + ugx(r.gross ?? 0) + "."); set([{ key: 0, itemId: "", quantity: "1" }]); setKey(crypto.randomUUID()); }); }}>
      <div className="rg-pair"><label>Organisation<select value={link} onChange={e => { setLink(e.target.value); setLocation(""); set([{ key: 0, itemId: "", quantity: "1" }]); }}>{shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Location<select value={place} onChange={e => setLocation(e.target.value)}>{locations.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label></div>
      <fieldset className="rg-lines"><legend>Items and quantity</legend>{lines.map((l, n) => { const item = find(l.itemId); return <div key={l.key} className="rg-line">
        <select required aria-label={"Item " + (n + 1)} value={l.itemId} onChange={e => set(lines.map(x => x === l ? { ...x, itemId: e.target.value } : x))}><option value="" disabled>Choose</option>{items.map(i => <option key={i.id} value={i.id}>{i.name}{i.service ? "" : " · " + qty(i.available[place] ?? 0) + " " + i.unit}</option>)}</select>
        <input required aria-label={"Quantity " + (n + 1)} inputMode="decimal" pattern="\d{1,9}(\.\d{1,3})?" value={l.quantity} onChange={e => set(lines.map(x => x === l ? { ...x, quantity: e.target.value } : x))}/>
        <span>{item ? item.price.toLocaleString("en-GB") : ""}</span>
        <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove line " + (n + 1)} disabled={lines.length === 1} onClick={() => set(lines.filter(x => x !== l))}/></div>; })}
        <Button size="small" icon={<Add20Regular/>} onClick={() => set([...lines, { key: Math.max(...lines.map(l => l.key)) + 1, itemId: "", quantity: "1" }])}>Add line</Button></fieldset>
      <div className="rg-pair"><label>Paid by<select value={method} onChange={e => setMethod(e.target.value)}>{methods.map(m => <option key={m}>{m}</option>)}</select></label>
        {method !== "Cash" && <label>Payment reference<input name="paymentRef" required maxLength={100}/></label>}</div>
      <p><strong>UGX {sum.toLocaleString("en-GB")}</strong> before any tax the shop adds to its prices</p>
      <Button type="submit" appearance="primary" disabled={busy}>Complete sale</Button>
    </form>
    <h2>Recent central sales · {plural(recent.length, "sale")}</h2>
    {recent.length > 0 && <Table label="Recent central sales" head={["Invoice", "Sold by", "Date", "UGX"]} rows={recent.map(r => [r.invoice ?? "", r.postedBy, r.posted, ugx(r.gross)])}/>}
  </>;
}
