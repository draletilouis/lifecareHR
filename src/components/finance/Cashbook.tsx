"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fluentui/react-components";
import { useUser } from "../AppShell";
import { ActionBar } from "../ActionBar";
import { ArrowClockwise20Regular, Add20Regular } from "@fluentui/react-icons";
import { Table } from "../Supplies";
import { request } from "@/lib/api";
import { controlled, funds, taxAccounts } from "@/shared/finance";
import { kampalaToday } from "@/shared/validate";
import type { Books } from "./book";
import "../workspace.css";
import "../supplies.css";

const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 3 });
type Kind = "Receipt" | "Expense" | "Transfer";
const forms: Record<Kind, { title: string; other: string }> = {
  Receipt: { title: "Receive money", other: "Received for" },
  Expense: { title: "Pay out", other: "Paid for" },
  Transfer: { title: "Move between accounts", other: "From account" },
};

// Cash and bank accounts with running balances. Every line here is a Finance G/L entry on a fund account.
export function Cashbook() {
  const user = useUser(), qc = useQueryClient();
  const key = ["finance", user.tenantId, user.id, user.moduleRevision];
  const query = useQuery({ queryKey: key, queryFn: () => request<Books>("/api/finance"), refetchInterval: 30000 });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<{ no: string }>("/api/finance", { method: "POST", body: JSON.stringify(body) }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["finance"] }); },
  });
  const [fund, setFund] = useState("1000");
  const [form, setForm] = useState<Kind | "">("");
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const data = query.data;
  if (query.error) return <p className="workspace" role="alert">{query.error.message}</p>;
  if (!data) return <p className="workspace">Loading cashbook…</p>;
  const write = user.role === "admin" || user.financeRole === "post";
  const name = (code: string) => data.accounts.find(a => a.code === code)?.name ?? code;
  const balance = (code: string, through = "9999-12-31") => data.entries.filter(e => e.day <= through)
    .reduce((n, e) => n + e.lines.filter(l => l.code === code).reduce((m, l) => m + l.amount, 0), 0);
  // Oldest first, so each line shows the balance after it.
  const moves = data.entries.filter(e => e.lines.some(l => l.code === fund))
    .sort((a, b) => a.day.localeCompare(b.day) || a.no.localeCompare(b.no));
  let running = 0;
  const lines = moves.map(e => {
    const amount = e.lines.filter(l => l.code === fund).reduce((n, l) => n + l.amount, 0);
    running += amount;
    const other = e.lines.filter(l => l.code !== fund).map(l => name(l.code)).join(", ");
    return { e, amount, running, other };
  }).filter(l => (!from || l.e.day >= from) && (!to || l.e.day <= to)).reverse();
  const choices = form === "Transfer" ? data.accounts.filter(a => funds.includes(a.code) && a.code !== fund) :
    form === "Expense" ? data.accounts.filter(a => a.kind === "Expense" && !controlled.includes(a.code)) :
    data.accounts.filter(a => ["Income", "Liability", "Equity"].includes(a.kind) && !controlled.includes(a.code) && !taxAccounts.includes(a.code));
  return <div className="workspace">
    <div className="ws-bar"><h1>Cashbook</h1>
      <ActionBar label="Cashbook actions" groups={[[
        ...(write ? (Object.keys(forms) as Kind[]).map(k => ({
          key: k, caption: forms[k].title, icon: <Add20Regular/>, primary: k === "Receipt",
          onClick: () => {mutation.reset(); setForm(k);}
        })) : []),
        {key:"refresh", caption:"Refresh", icon:<ArrowClockwise20Regular/>, onClick:()=>void query.refetch()}
      ]]}/>
    </div>
    <div className="cb-funds" role="group" aria-label="Cash and bank accounts">
      {funds.map(code => <button key={code} aria-pressed={fund === code} onClick={() => setFund(code)}>
        <small>{code}</small><strong>{name(code)}</strong><span>UGX {ugx(balance(code))}</span></button>)}
    </div>
    <div className={form ? "ws-split" : ""}>
      <section className="ws-panel">
        <div className="ws-bar ws-filters">
          <label>From<input type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
          <label>Through<input type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
          {(from || to) && <Button appearance="subtle" onClick={()=>{setFrom("");setTo("");}}>Clear filters</Button>}
          <small>Opening UGX {ugx(from ? balance(fund, prevDay(from)) : 0)} · Closing UGX {ugx(balance(fund, to || "9999-12-31"))}</small>
        </div>
        {!lines.length ? <p>No movements on {name(fund)} yet.</p> :
          <Table label={name(fund) + " movements"} head={["Date", "Document", "Source", "Description", "Account", "Received", "Paid", "Balance"]}
            rows={lines.map(l => [l.e.day, l.e.no, l.e.source, l.e.description, l.other,
              l.amount > 0 ? ugx(l.amount) : "", l.amount < 0 ? ugx(-l.amount) : "", ugx(l.running)])}/>}
      </section>
      {form && <aside className="ws-panel ws-detail">
        <div className="ws-bar"><strong>{forms[form].title}</strong><Button size="small" onClick={() => setForm("")}>Close panel</Button></div>
        <form key={form + fund} onSubmit={e => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const other = String(f.get("other"));
          // A transfer moves money from the chosen account into the one on screen.
          mutation.mutate({ id: crypto.randomUUID(), action: form, day: f.get("day"), description: f.get("description"), reference: f.get("reference"),
            amount: f.get("amount"), bank: fund, code: other }, { onSuccess: () => setForm("") });
        }}>
          <p>{form === "Expense" ? "From" : "Into"} <strong>{fund} · {name(fund)}</strong></p>
          <label>{forms[form].other}<select name="other" required defaultValue=""><option disabled value="">Choose an account</option>
            {choices.map(a => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
          <label>Date<input name="day" type="date" required max={kampalaToday()} defaultValue={kampalaToday()}/></label>
          <label>Amount (UGX)<input name="amount" required inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?"/></label>
          <label>Description<input name="description" required maxLength={100}/></label>
          <label>Reference<input name="reference" maxLength={100}/></label>
          {mutation.error && <p role="alert">{mutation.error.message}</p>}
          <Button type="submit" appearance="primary" disabled={mutation.isPending}>Post</Button>
        </form>
      </aside>}
    </div>
    <small>Sales collections, supplier payments, payroll and expense claims appear here when posted. Reverse a manual entry from Finance, G/L entries.</small>
  </div>;
}

function prevDay(day: string) {
  return new Date(Date.parse(day + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
}
