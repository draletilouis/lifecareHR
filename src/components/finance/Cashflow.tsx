"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@fluentui/react-components";
import { useUser } from "../AppShell";
import { ActionBar } from "../ActionBar";
import { Edit20Regular, ArrowClockwise20Regular } from "@fluentui/react-icons";
import { Table } from "../Supplies";
import { request } from "@/lib/api";
import { budgetReport, forecast, monthOf, type Budget } from "@/shared/cashflow";
import { kampalaToday } from "@/shared/validate";
import type { Books } from "./book";
import "../workspace.css";
import "../supplies.css";

const ugx = (thousandths: number) => (thousandths / 1000).toLocaleString("en-GB", { maximumFractionDigits: 0 });

// Budgets against actuals, and where cash is heading from today's funds.
export function Cashflow() {
  const user = useUser(), qc = useQueryClient();
  const key = ["finance", user.tenantId, user.id, user.moduleRevision];
  const books = useQuery({ queryKey: key, queryFn: () => request<Books>("/api/finance"), refetchInterval: 60000 });
  const plan = useQuery({ queryKey: ["finance", "budgets"], queryFn: () => request<Budget[]>("/api/cashflow") });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => request<{ month: string }>("/api/cashflow", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["finance", "budgets"] }); },
  });
  const today = kampalaToday();
  const [month, setMonth] = useState(monthOf(today));
  const [editing, edit] = useState(false);
  const data = books.data, budgets = plan.data;
  const error = books.error ?? plan.error;
  if (error) return <p className="workspace" role="alert">{error.message}</p>;
  if (!data || !budgets) return <p className="workspace">Loading cash flow…</p>;
  const write = user.role === "admin" || user.financeRole === "post";
  const report = budgetReport(data.entries, data.accounts, budgets, month);
  const months = forecast(data.entries, data.accounts, data.bills, budgets, today);
  const accounts = data.accounts.filter(a => ["Income", "Expense"].includes(a.kind));
  const sum = (kind: string, field: "budget" | "actual") => report.filter(r => r.kind === kind).reduce((n, r) => n + r[field], 0);
  return <div className="workspace">
    <div className="ws-bar"><h1>Cash flow</h1>
      <ActionBar label="Cash flow actions" groups={[[
        {key:"edit", caption:"Edit budget", primary:true, hidden:!write || editing, icon:<Edit20Regular/>, onClick:()=>{mutation.reset();edit(true);}},
        {key:"refresh",caption:"Refresh",disabled:editing,icon:<ArrowClockwise20Regular/>,onClick:()=>{void books.refetch();void plan.refetch();}}
      ]]}/>
    </div>
    <section className="ws-panel">
      <div className="ws-bar"><h2>Forecast</h2><small>From today&apos;s cash and bank balances, open invoices by due date (overdue in the first month) and budget not yet spent or earned.</small></div>
      <Table label="Cash forecast" head={["Month", "Opening", "Receivables due", "Budgeted income", "Payables due", "Budgeted spending", "Closing"]}
        rows={months.map(m => [m.month, ugx(m.opening), ugx(m.receipts), ugx(m.income), ugx(m.payments), ugx(m.spending),
          m.closing < 0 ? <strong key="c" className="iv-short">{ugx(m.closing)}</strong> : ugx(m.closing)])}/>
    </section>
    <section className="ws-panel">
      <div className="ws-bar"><h2>Budget against actual</h2>
        <label>Month<input type="month" value={month} onChange={e => { setMonth(e.target.value || monthOf(today)); edit(false); }}/></label>
      </div>
      {editing ? <form onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget);
        mutation.mutate({ month, lines: accounts.map(a => ({ code: a.code, amount: String(f.get(a.code) ?? "") })) }, { onSuccess: () => edit(false) });
      }}>
        <Table label="Budget" head={["Account", "Name", "Budget (UGX)"]} rows={accounts.map(a => [a.code, a.name,
          <input key={a.code} name={a.code} className="sp-qty" inputMode="decimal" pattern="\d{1,11}(\.\d{1,3})?" aria-label={"Budget for " + a.name}
            defaultValue={(budgets.find(b => b.code === a.code && b.month === month)?.amount ?? 0) / 1000 || ""}/>])}/>
        {mutation.error && <p role="alert">{mutation.error.message}</p>}
        <div className="ws-bar"><Button type="submit" appearance="primary" disabled={mutation.isPending}>Save budget for {month}</Button>
          <Button onClick={() => edit(false)}>Cancel</Button></div>
      </form> : <>
        {!report.length ? <p>No budget or activity in {month}.{write && " Edit the budget to plan income and spending."}</p> :
          <Table label="Budget against actual" head={["Account", "Name", "Kind", "Budget", "Actual", "Variance"]}
            rows={report.map(r => [r.code, r.name, r.kind, ugx(r.budget), ugx(r.actual),
              r.variance < 0 ? <strong key="v" className="iv-short">{ugx(r.variance)}</strong> : ugx(r.variance)])}/>}
        <small>Income {ugx(sum("Income", "actual"))} of {ugx(sum("Income", "budget"))} budgeted · Spending {ugx(sum("Expense", "actual"))} of {ugx(sum("Expense", "budget"))} budgeted. A negative variance is unfavourable.</small>
      </>}
    </section>
  </div>;
}
