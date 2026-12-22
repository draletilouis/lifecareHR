"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@fluentui/react-components";
import { Lines, readLines, Shell, Table } from "../Supplies";
import { moment, useRegister } from "../useRegister";
import { lineOpen } from "@/shared/enterprise";
import type { readConsignments } from "@/server/consignments";
import "../workspace.css";
import "../supplies.css";
import "../register.css";

type Data = Awaited<ReturnType<typeof readConsignments>>;
type Row = Data["consignments"][number];
type Act = (body: Record<string, unknown>) => void;
const qty = (n: number) => (n / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const waiting = (c: Row) => c.outgoing ? c.status === "Returning" : c.usable && c.status === "In transit";

export function LinkedTransfers() {
  const params = useSearchParams(), { query, mutation } = useRegister<Data>("linked-transfers", ["/api/transfers", "inventory"]);
  const [view, setView] = useState("Open"), [selected, select] = useState(params.get("id") ?? ""), [search, setSearch] = useState("");
  useEffect(() => { mutation.reset(); }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading linked transfers…</p>;
  const filters: Record<string, (c: Row) => boolean> = { Open: c => ["In transit", "Returning"].includes(c.status), "Waiting for us": waiting, Incoming: c => !c.outgoing, Outgoing: c => c.outgoing, All: () => true };
  const rows = data.consignments.filter(filters[view]).filter(c => [c.no, c.other, c.reason, ...c.lines.map(l => l.name)].join(" ").toLowerCase().includes(search.toLowerCase()));
  const act: Act = body => mutation.mutate(body, { onSuccess: ({ id }) => select(id) }), c = data.consignments.find(x => x.id === selected);
  return <Shell title="Linked transfers" refresh={() => void query.refetch()} filters={Object.keys(filters)} view={view} setView={setView} search={search} setSearch={setSearch}
    counts={Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, data.consignments.filter(f).length]))} onNew={data.role === "manager" && data.partners.length ? () => select("new") : undefined} newLabel="Send stock" selected={selected} close={() => select("")}
    panel={<>{mutation.error && <p role="alert">{mutation.error.message}</p>}
      {selected === "new" ? <form onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); act({ action: "Send", linkId: f.get("linkId"), location: f.get("location"), reason: f.get("reason"), lines: readLines(f) }); }}>
        <label>To<select name="linkId" required>{data.partners.map(p => <option key={p.linkId} value={p.linkId}>{p.name}</option>)}</select></label>
        <label>From<select name="location" required>{data.locations.map(l => <option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}</select></label>
        <label>Reason<input name="reason" required maxLength={250}/></label><Lines items={data.items}/>
        <small>The stock leaves your store now. Until they receive it, account 1480 shows its value.</small>
        <Button type="submit" appearance="primary" disabled={mutation.isPending}>Send</Button></form>
        : c ? <Detail key={c.id + c.revision} c={c} data={data} act={act} busy={mutation.isPending}/> : <p>This transfer is no longer listed.</p>}</>}>
    {!rows.length && <p>{data.consignments.length ? "No matching transfers." : data.partners.length ? "Nothing sent or received yet." : "No linked organisation shares transfers yet. An administrator sets that up under Linked organisations."}</p>}
    {rows.map(x => <button key={x.id} aria-pressed={selected === x.id} onClick={() => select(x.id)}>
      <span><small>{x.no} · {x.outgoing ? "Outgoing" : "Incoming"}</small><strong>{x.other}</strong><small>{x.lines.map(l => qty(l.quantity) + " " + l.name).join(", ")}</small></span>
      <span><span className="lc-status" data-state={["Completed", "Received"].includes(x.status) ? "active" : "draft"}>{x.status}</span>{waiting(x) && <small>Waiting for us</small>}</span></button>)}
  </Shell>;
}

function Detail({ c, data, act, busy }: { c: Row; data: Data; act: Act; busy: boolean }) {
  const open = c.lines.map((l, index) => ({ l, index })).filter(({ l }) => lineOpen(l) > 0), able = ["manager", "operator"].includes(data.role), base = { id: c.id, revision: c.revision };
  // Suggest the item with the same name or number. The person receiving decides.
  const guess = (l: Row["lines"][number]) => data.items.find(i => !i.blocked && (i.name.toLowerCase() === l.name.toLowerCase() || i.no === l.no) && i.unit.toLowerCase() === l.unit.toLowerCase())?.id ?? "";
  const fits = (l: Row["lines"][number]) => data.items.filter(i => !i.blocked && i.unit.toLowerCase() === l.unit.toLowerCase());
  const receiving = !c.outgoing && c.usable && c.status === "In transit" && able, home = c.outgoing && open.length > 0 && able;
  return <>
    <small>{c.no} · {c.outgoing ? "to" : "from"} {c.other}</small><h2>{c.status}</h2><p>{c.reason}</p>
    <Table label="Goods" head={["Item", "Lot", "Sent", "Received", "Returned", "Lost", "On the way"]} rows={c.lines.map(l => [l.name, l.lot ? l.lot + " · " + l.expiry : "—", qty(l.quantity) + " " + l.unit, qty(l.received), qty(l.returned), qty(l.lost), qty(lineOpen(l))])}/>
    {receiving && <form onSubmit={e => {
      e.preventDefault(); const f = new FormData(e.currentTarget), action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"), note = f.get("note");
      act(action === "Reject" ? { ...base, action, note } : { ...base, action, note, location: f.get("location"), lines: open.map(({ index }) => ({ index, itemId: f.get("item" + index), quantity: f.get("qty" + index) })).filter(l => Number(l.quantity) > 0) });
    }}>
      <label>Into<select name="location">{data.locations.map(l => <option key={l.code} value={l.code}>{l.code} · {l.name}</option>)}</select></label>
      {open.map(({ l, index }) => <fieldset key={index} className="rg-lines"><legend>{l.name}{l.lot && " · lot " + l.lot}</legend><div className="rg-pair">
        <label>Your item<select name={"item" + index} defaultValue={guess(l)}><option value="">Choose</option>{fits(l).map(i => <option key={i.id} value={i.id}>{i.no} · {i.name} ({i.unit})</option>)}</select>{!fits(l).length && <small>None of your items is counted in {l.unit}. Add one in Inventory first.</small>}</label>
        <label>Received<input name={"qty" + index} inputMode="decimal" pattern="\d{1,9}(\.\d{1,3})?" defaultValue={lineOpen(l) / 1000}/></label></div></fieldset>)}
      <label>Note<input name="note" maxLength={250} placeholder="Needed to reject"/></label>
      <div className="ws-bar"><Button type="submit" value="Receive" appearance="primary" disabled={busy}>Receive</Button><Button type="submit" value="Reject" disabled={busy}>Reject the rest</Button></div>
    </form>}
    {home && <form onSubmit={e => { e.preventDefault(); const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value"); act({ ...base, action, note: new FormData(e.currentTarget).get("note") }); }}>
      {!c.usable && <p>The link ended. Bring back what is still on the way, or write it off.</p>}
      <label>Reason<input name="note" required maxLength={250}/></label>
      <div className="ws-bar"><Button type="submit" value="Take back" appearance={c.status === "Returning" ? "primary" : "secondary"} disabled={busy}>Take back into {c.location}</Button>
        {data.role === "manager" && <Button type="submit" value="Write off" disabled={busy}>Write off as lost</Button>}</div></form>}
    <h2>History</h2>{[...c.history].reverse().map((h, i) => <div key={i} className="ws-event"><small>{moment(h.at)} · {h.action} · {h.by}, {h.organisation}{h.journal && " · " + h.journal}</small>{h.note && <p>{h.note}</p>}</div>)}
  </>;
}
