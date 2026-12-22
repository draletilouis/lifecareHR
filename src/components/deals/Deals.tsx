"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Add20Regular, Delete20Regular } from "@fluentui/react-icons";
import { useUser } from "../AppShell";
import { Shell, Table } from "../Supplies";
import { moment, moneyPattern, plural, ugx, useRegister, values } from "../useRegister";
import { activityKinds, dealCost, dealForecast, dealKinds, followUp, stageChance, stages, weighted, winRate } from "@/shared/deals";
import { kampalaToday } from "@/shared/validate";
import type { readDeals } from "@/server/deals";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readDeals>>;
type Row = Data["deals"][number];
type Act = (body: Record<string, unknown>) => void;
interface Panel { data: Data; act: Act; busy: boolean }
const tone = (d: Row) => d.status === "Won" ? "active" : d.status === "Lost" ? "terminated" : "draft";

export function Deals() {
  const params = useSearchParams(), today = kampalaToday();
  const { query, mutation } = useRegister<Data>("deals", ["sales"]);
  const [view, setView] = useState("Open"), [stage, setStage] = useState("");
  const [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading deals…</p>;
  const open = data.deals.filter(d => d.status === "Open");
  const filters: Record<string, (d: Row) => boolean> = {
    Open: d => d.status === "Open", "Follow-up due": d => !!followUp(d) && followUp(d) <= today, Tenders: d => d.kind === "Tender" && d.status === "Open",
    Won: d => d.status === "Won", Lost: d => d.status === "Lost", All: () => true, Forecast: () => false,
  };
  const rows = data.deals.filter(filters[view] ?? filters.Open).filter(d => !(view === "Open" && stage) || d.stage === stage)
    .filter(d => [d.no, d.title, d.customer, d.ownerName, d.tender?.reference, d.sale?.no, d.sale?.invoice].join(" ").toLowerCase().includes(search.toLowerCase()));
  const deal = data.deals.find(d => d.id === selected);
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => { if (body.action !== "Target") select(id); } });
  const shared = { data, act, busy: mutation.isPending };
  const counts = Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "Forecast").map(([k, f]) => [k, data.deals.filter(f).length]));
  return <Shell title="Deals" refresh={() => void query.refetch()} filters={Object.keys(filters)} view={view} setView={v => { setView(v); setStage(""); }} counts={counts}
    search={search} setSearch={setSearch} onNew={data.write ? () => select("new") : undefined} newLabel="New deal" selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}
      {selected === "new" ? <DealForm {...shared}/> : deal ? <Detail key={deal.id + deal.revision} d={deal} {...shared}/> : <p>This deal is no longer listed.</p>}</>}>
    {view === "Forecast" ? <div className="rg-body">{!selected && mutation.error && <p role="alert">{mutation.error.message}</p>}<Forecast {...shared}/></div> : <>
      {view === "Open" && open.length > 0 && <div className="cb-funds" style={{ padding: "14px 18px 0" }}>{stages.map(s => {
        const list = open.filter(d => d.stage === s);
        return <button key={s} aria-pressed={stage === s} onClick={() => setStage(stage === s ? "" : s)}><small>{s} · {list.length}</small><span>UGX {ugx(list.reduce((n, d) => n + d.value, 0))}</span></button>;
      })}</div>}
      {!rows.length && <p>{data.deals.length ? "No matching deals." : "No deals yet. Add one when a customer shows interest or a tender opens."}</p>}
      {rows.map(d => <button key={d.id} aria-pressed={selected === d.id} onClick={() => select(d.id)}>
        <span><small>{d.no} · {d.kind} · {d.ownerName}</small><strong>{d.title}</strong><small>{d.customer} · closes {d.closeOn}{followUp(d) && " · follow up " + followUp(d)}</small></span>
        <span><span className="lc-status" data-state={tone(d)}>{d.status === "Open" ? d.stage : d.status}</span><small>UGX {ugx(d.value)}</small></span>
      </button>)}</>}
  </Shell>;
}

function DealForm({ d, data, act, busy }: Panel & { d?: Row }) {
  const user = useUser(), [kind, setKind] = useState(d?.kind ?? "Deal"), [stage, setStage] = useState(d?.stage ?? "Lead");
  const [chance, setChance] = useState(d?.probability ?? stageChance.Lead);
  return <form onSubmit={e => { e.preventDefault(); act({ action: "Save", ...d && { id: d.id, revision: d.revision }, ...values(e.currentTarget) }); }}>
    <label>Title<input name="title" required maxLength={160} defaultValue={d?.title}/></label>
    <label>Customer<select name="customerId" required defaultValue={d?.customerId ?? ""}><option value="" disabled>Choose</option>{data.customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <div className="rg-pair">
      <label>Type<select name="kind" value={kind} onChange={e => setKind(e.target.value)}>{dealKinds.map(k => <option key={k}>{k}</option>)}</select></label>
      <label>Stage<select name="stage" value={stage} onChange={e => { setStage(e.target.value); setChance(stageChance[e.target.value]); }}>{stages.map(s => <option key={s}>{s}</option>)}</select></label>
      <label>Value (UGX)<input name="value" required inputMode="decimal" pattern={moneyPattern} defaultValue={d ? d.value / 1000 : ""}/></label>
      <label>Chance of winning %<input name="probability" type="number" min={0} max={100} required value={chance} onChange={e => setChance(Number(e.target.value))}/></label>
      <label>Expected close<input name="closeOn" type="date" required defaultValue={d?.closeOn}/></label>
      {data.manager && <label>Owner<select name="owner" defaultValue={d?.owner ?? user.id}>{data.owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
    </div>
    {kind === "Tender" && <fieldset className="rg-lines"><legend>Tender</legend>
      <label>Tender reference<input name="reference" required maxLength={100} defaultValue={d?.tender?.reference}/></label>
      <div className="rg-pair"><label>Bid deadline<input name="deadline" type="date" required defaultValue={d?.tender?.deadline}/></label>
        <label>Bid fee (UGX)<input name="bidFee" inputMode="decimal" pattern={moneyPattern} defaultValue={(d?.tender?.bidFee ?? 0) / 1000}/></label>
        <label>Bid security (UGX)<input name="bidSecurity" inputMode="decimal" pattern={moneyPattern} defaultValue={(d?.tender?.bidSecurity ?? 0) / 1000}/></label></div>
    </fieldset>}
    <Button type="submit" appearance="primary" disabled={busy}>Save</Button>
  </form>;
}

function Detail({ d, data, act, busy }: Panel & { d: Row }) {
  const base = { id: d.id, revision: d.revision }, open = d.status === "Open", quoteOpen = !d.sale || ["Quote", "Draft", "Cancelled"].includes(d.sale.status);
  return <>
    <small>{d.no} · {d.kind} · {d.ownerName}</small><h2>{d.title}</h2>
    <p>{d.customer} · UGX {ugx(d.value)} · {open ? d.probability + "% chance, expected UGX " + ugx(weighted(d)) + ", closes " + d.closeOn : d.status + " on " + d.closedOn}{d.reason && "\n" + d.reason}</p>
    {d.tender && <p>Tender {d.tender.reference} · deadline {d.tender.deadline} · bid fee UGX {ugx(d.tender.bidFee)} · security UGX {ugx(d.tender.bidSecurity)}</p>}
    {d.sale && <p>{d.sale.status === "Quote" ? "Quote" : d.sale.invoice ? "Invoice" : "Sales order"} <a href={"/p/sales?view=" + (d.sale.invoice ? "invoices" : "orders") + "&id=" + d.sale.id}>{d.sale.invoice ?? d.sale.no}</a> · {d.sale.status} · UGX {ugx(d.sale.gross)}</p>}
    {data.write && open && <>
      <div className="rg-stages" role="group" aria-label="Stage">{stages.map(s => <Button key={s} size="small" appearance={s === d.stage ? "primary" : "secondary"} aria-pressed={s === d.stage} disabled={busy || s === d.stage} onClick={() => act({ ...base, action: "Stage", stage: s })}>{s}</Button>)}</div>
      <form className="ws-bar" onSubmit={e => {
        e.preventDefault();
        const won = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "Win";
        act({ ...base, action: won ? "Win" : "Lose", reason: values(e.currentTarget).reason });
      }}>
        <label style={{ flex: 1 }}>Win or loss reason<input name="reason" maxLength={250} placeholder="Required when lost"/></label>
        {(data.manager || d.sale?.status !== "Quote") && <Button type="submit" value="Win" appearance="primary" disabled={busy}>{d.sale?.status === "Quote" ? "Win and make order" : "Win"}</Button>}
        <Button type="submit" value="Lose" disabled={busy}>Lose</Button>
      </form>
      {!data.manager && d.sale?.status === "Quote" && <small>A Sales manager wins this deal, because that turns the quote into an order.</small>}
      <details><summary>Edit details</summary><DealForm d={d} data={data} act={act} busy={busy}/></details>
      {quoteOpen && <details><summary>{d.sale && d.sale.status !== "Cancelled" ? "Change the quote" : "Create a quote"}</summary><Quote d={d} data={data} act={act} busy={busy}/></details>}
    </>}
    {data.write && !open && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Reopen", ...values(e.currentTarget) }); }}>
      <label>Reason to reopen<input name="reason" required maxLength={250}/></label><Button type="submit" disabled={busy}>Reopen deal</Button></form>}
    <h2>Activities</h2>
    {!d.activities.length && <p>No activities yet.</p>}
    {[...d.activities].reverse().map((a, i) => <div key={i} className="ws-event"><small>{moment(a.at)} · {a.kind} · {a.by}{a.nextOn && " · follow up " + a.nextOn}</small><p>{a.note}</p></div>)}
    {data.write && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Activity", ...values(e.currentTarget) }); }}>
      <div className="rg-pair"><label>Activity<select name="kind">{activityKinds.map(k => <option key={k}>{k}</option>)}</select></label><label>Next follow-up<input name="nextOn" type="date" min={kampalaToday()}/></label></div>
      <label>What happened<textarea name="note" required maxLength={1000} rows={2}/></label><Button type="submit" disabled={busy}>Add activity</Button></form>}
    <h2>Costs · UGX {ugx(dealCost(d))}</h2>
    {d.costs.length > 0 && <Table label="Costs" head={["Date", "Description", "Amount", "By"]} rows={d.costs.map(c => [c.day, c.description, ugx(c.amount), c.by])}/>}
    {data.write && <form onSubmit={e => { e.preventDefault(); act({ ...base, action: "Cost", ...values(e.currentTarget) }); }}>
      <div className="rg-pair"><label>Date<input name="day" type="date" required max={kampalaToday()} defaultValue={kampalaToday()}/></label><label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern={moneyPattern}/></label></div>
      <label>Description<input name="description" required maxLength={250}/></label><Button type="submit" disabled={busy}>Add cost</Button>
      <small>For judging the deal. Pay it through Expense claims or Purchases, which post to Finance.</small></form>}
  </>;
}

interface Draft { key: number; itemId: string; quantity: string; price: string; discount: string }
function Quote({ d, data, act, busy }: Panel & { d: Row }) {
  const [lines, set] = useState<Draft[]>(() => d.sale?.lines.map((l, i) => ({ key: i, itemId: l.itemId, quantity: String(l.quantity), price: String(l.price), discount: String(l.discount) })) ?? [{ key: 0, itemId: "", quantity: "1", price: "", discount: "0" }]);
  const patch = (key: number, change: Partial<Draft>) => set(lines.map(l => l.key === key ? { ...l, ...change } : l));
  const chosen = (id: string) => data.items.find(i => i.id === id);
  // A pack line made in Sales keeps its unit.
  const unitOf = (l: Draft) => d.sale?.lines.find(x => x.itemId === l.itemId)?.unit ?? chosen(l.itemId)?.unit;
  return <form onSubmit={e => {
    e.preventDefault(); const f = values(e.currentTarget);
    act({ id: d.id, revision: d.revision, action: "Quote", location: f.location, overrideReason: f.overrideReason,
      lines: lines.map(({ itemId, quantity, price, discount }, i) => ({ itemId, quantity, price, discount: discount || "0", unit: unitOf(lines[i]), service: chosen(itemId)?.service ?? false })) });
  }}>
    <label>Location<select name="location" defaultValue={d.sale?.location ?? data.locations[0]?.code}>{data.locations.map(l => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label>
    <fieldset className="rg-lines"><legend>Items · quantity · unit price · discount</legend>
      {lines.map((l, n) => <div key={l.key} className="rg-line">
        <select required aria-label={"Item " + (n + 1)} value={l.itemId} onChange={e => patch(l.key, { itemId: e.target.value, price: String(chosen(e.target.value)?.price ?? "") })}><option value="" disabled>Choose</option>
          {data.items.map(i => <option key={i.id} value={i.id}>{i.no} · {i.name}</option>)}</select>
        <input required aria-label={"Quantity " + (n + 1)} inputMode="decimal" pattern="\d{1,9}(\.\d{1,3})?" value={l.quantity} onChange={e => patch(l.key, { quantity: e.target.value })}/>
        <input required aria-label={"Price " + (n + 1)} inputMode="numeric" pattern="\d{1,11}" value={l.price} onChange={e => patch(l.key, { price: e.target.value })}/>
        <input aria-label={"Discount " + (n + 1)} inputMode="numeric" pattern="\d{1,11}" value={l.discount} onChange={e => patch(l.key, { discount: e.target.value })}/>
        <Button size="small" icon={<Delete20Regular/>} aria-label={"Remove line " + (n + 1)} disabled={lines.length === 1} onClick={() => set(lines.filter(x => x !== l))}/>
      </div>)}
      <Button size="small" icon={<Add20Regular/>} onClick={() => set([...lines, { key: Math.max(...lines.map(l => l.key)) + 1, itemId: "", quantity: "1", price: "", discount: "0" }])}>Add line</Button>
    </fieldset>
    <label>Reason for a discount above the limit<input name="overrideReason" maxLength={250}/></label>
    <Button type="submit" appearance="primary" disabled={busy}>Save quote</Button>
  </form>;
}

function Forecast({ data, act, busy }: Panel) {
  const months = dealForecast(data.deals, data.targets, kampalaToday()), rate = winRate(data.deals), open = data.deals.filter(d => d.status === "Open");
  return <>
    <p>{plural(open.length, "open deal")} worth UGX {ugx(open.reduce((n, d) => n + d.value, 0))}, expected UGX {ugx(open.reduce((n, d) => n + weighted(d), 0))}. {rate === null ? "No closed deals yet." : rate + "% of closed deals were won."}</p>
    <Table label="Forecast" head={["Month", "Target", "Won", "Open", "Expected", "Against target"]} rows={months.map(m => [m.month, ugx(m.target), ugx(m.won), ugx(m.open), ugx(m.expected), m.target ? Math.round((m.won + m.expected) * 100 / m.target) + "%" : "–"])}/>
    <small>Expected is each open deal&apos;s value times its chance of winning. A deal past its closing date counts in this month.</small>
    {data.manager && <form onSubmit={e => { e.preventDefault(); act({ action: "Target", ...values(e.currentTarget) }); }}><h2>Set a target</h2>
      <div className="rg-pair"><label>Person<select name="owner">{data.owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        <label>Month<input name="month" type="month" required defaultValue={kampalaToday().slice(0, 7)} pattern="\d{4}-\d\d"/></label><label>Target (UGX)<input name="amount" required inputMode="decimal" pattern={moneyPattern}/></label></div>
      <Button type="submit" disabled={busy}>Save target</Button></form>}
    {data.targets.length > 0 && <Table label="Targets" head={["Month", "Person", "Target"]} rows={data.targets.map(t => [t.month, t.ownerName, ugx(t.amount)])}/>}
  </>;
}
