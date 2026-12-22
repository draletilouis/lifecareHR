"use client";
import { canLeaveCard } from "./cardGuard";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogBody,
  DialogSurface,
  Input,
  makeStyles,
  mergeClasses,
  Text,
  tokens,
} from "@fluentui/react-components";
import { Search20Regular, DocumentTable20Regular, Add20Regular } from "@fluentui/react-icons";
import { accessTo, navHref, canInsert, newRecordHref, pages, tables } from "@/shared/meta";
import { views } from "@/shared/finance";
import { moduleRole, payrollAccess, available, canFinance, canSell, canPurchase, canSeeStock } from "@/shared/modules";
import { useUser } from "./AppShell";

const useStyles = makeStyles({
  surface: { maxWidth: "560px", padding: "16px", alignSelf: "start", marginTop: "10vh" },
  list: { listStyle: "none", margin: "8px 0 0", padding: 0, maxHeight: "50vh", overflowY: "auto" },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 10px",
    borderRadius: tokens.borderRadiusMedium,
    cursor: "pointer",
  },
  active: { backgroundColor: tokens.colorBrandBackground2 },
  hint: { color: tokens.colorNeutralForeground3, marginLeft: "auto", fontSize: tokens.fontSizeBase200 },
});

interface Target {
  caption: string;
  hint: string;
  href: string;
  kind: "page" | "new";
}

/** Business Central's "Tell me what you want to do" (Alt+Q): jump to any page or action by typing. */
export function TellMe({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const s = useStyles();
  const user = useUser();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);

  const targets = useMemo<Target[]>(() => {
    const out: Target[] = [];
    if (user.role === "admin") out.push({caption: "Organisation modules", hint: "Setup", href: "/p/modules", kind: "page"});
    for(const [page,caption] of [["leave","Leave requests, balances and ledger"],["attendance","Attendance · clock in and daily register"],["roster","Duty roster and shift swaps"]])
      if(user.modules.includes(page)&&(user.employeeNo||["admin","hr"].includes(user.role)))out.push({caption,hint:"People",href:"/p/"+page,kind:"page"});
    if(["prepare","approve"].includes(payrollAccess(user))) for(const [view,caption] of Object.entries({runs:"Payroll · Pay runs",profiles:"Employee pay",inputs:"Monthly payroll inputs",loans:"Employee loan schedules",attendance:"Payroll time adjustments",reports:"Payroll reports"}))
      out.push({caption,hint:"People",href:"/p/payroll?view="+view,kind:"page"});
    if(user.modules.includes("payroll")&&user.employeeNo) out.push({caption:"My payslips",hint:"Work",href:"/p/payslips",kind:"page"});
    if(canFinance(user)) for(const [view,caption] of Object.entries(views)) if((view!=="filing"||user.modules.includes("tax"))&&(view!=="payments"||user.modules.includes("payroll")))
      out.push({caption:view==="reports"?"Trial balance, profit & loss, balance sheet and cash flow":view==="ledger"?"General journal, expenses & G/L entries":caption,hint:"Finance",href:"/p/finance?view="+view,kind:"page"});
    if (canSell(user)) {
      for (const [view,caption] of Object.entries({orders:"Sales orders & quotes",customers:"Customers & balances",returns:"Sales returns",...(user.modules.includes("services")?{services:"Services"}:{}),invoices:"Sales invoices, payments & credit notes",...(user.modules.includes("tax")?{tax:"Sales VAT register"}:{})}))
        out.push({caption,hint:"Sales",href:"/p/sales?view="+view,kind:"page"});
    }
    if (canPurchase(user)) {
      for(const [view,caption] of Object.entries({orders:"Purchase orders & quotes",vendors:"Vendors & suppliers",invoices:"Purchase invoices & payments"}))
        out.push({caption,hint:"Purchases",href:"/p/purchases?view="+view,kind:"page"});
    }
    if (canSeeStock(user)) {
      if (user.modules.includes("tax")) out.push({caption:"Taxes – VAT and withholding register",hint:"Inventory",href:"/p/inventory?view=tax",kind:"page"});
      for (const [view,caption] of Object.entries({items:"Inventory – Items",journals:"Item journals & transfers",lots:"Availability, batches & expiry",ledger:"Item ledger entries",reports:"Inventory valuation & replenishment",setup:"Inventory setup"}))
        out.push({caption, hint:"Inventory", href:"/p/inventory?view="+view, kind:"page"});
    }
    if (user.modules.includes("tasks")) out.push({caption: "Tasks & Inquiries", hint: "Work", href: "/p/tasks", kind: "page"});
    for (const p of Object.values(pages)) {
      if (!available(user.modules, p.table)) continue;
      const t = tables[p.table];
      if (p.kind !== "list" || !accessTo(user.role, t.id)) continue;
      out.push({ caption: p.caption, hint: "List", href: `/p/${p.id}`, kind: "page" });
      if (p.cardPage && canInsert(user.role, t)) {
        out.push({ caption: p.newCaption ?? `New ${t.caption.toLowerCase()}`, hint: "Action", href: newRecordHref(p), kind: "new" });
      }
    }
    const known = new Set(out.map(t => t.href));
    for (const area of moduleRole(user).areas) {
      for (const item of [...area.items, ...(area.setup ?? []), ...(area.reports ?? [])]) {
        const href = navHref(item);
        if (known.has(href)) continue;
        known.add(href);
        out.push({ caption: item.caption, hint: area.caption, href, kind: "page" });
      }
    }
    return out;
  }, [user]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return targets.filter((t) => words.every((w) => t.caption.toLowerCase().includes(w)));
  }, [q, targets]);

  useEffect(() => {
    if (open) document.getElementById("tell-option-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, results, open]);

  function go(t: Target | undefined) {
    if (!t || !canLeaveCard()) return;
    onOpenChange(false);
    setQ("");
    setActive(0);
    router.push(t.href);
  }

  return (
    <Dialog open={open} onOpenChange={(_e, d) => onOpenChange(d.open)}>
      <DialogSurface className={s.surface} aria-label="Tell me what you want to do">
        <DialogBody style={{ display: "block" }}>
          <Input
            autoFocus
            role="combobox"
            aria-label="Tell me what you want to do"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls="tell-results"
            aria-activedescendant={results[active] ? "tell-option-" + active : undefined}
            style={{ width: "100%" }}
            contentBefore={<Search20Regular />}
            placeholder="Tell me what you want to do"
            value={q}
            onChange={(_e, d) => {
              setQ(d.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.max(0, Math.min(a + 1, results.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                go(results[active]);
              }
            }}
          />
          <ul id="tell-results" className={s.list} role="listbox" aria-label="Results">
            {results.map((t, i) => (
              <li
                key={t.href}
                role="option" id={"tell-option-" + i}
                aria-selected={i === active}
                className={mergeClasses(s.item, i === active && s.active)}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(t)}
              >
                {t.kind === "new" ? <Add20Regular /> : <DocumentTable20Regular />}
                <Text>{t.caption}</Text>
                <span className={s.hint}>{t.hint}</span>
              </li>
            ))}
            {results.length === 0 && (
              <li className={s.item}>
                <Text>No pages or actions match “{q}”.</Text>
              </li>
            )}
          </ul>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
