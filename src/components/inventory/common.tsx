"use client";
import { useState, type ReactNode } from "react";
import Papa from "papaparse";
import type { readInventory } from "@/server/inventory";
import type { Item } from "@/shared/inventory";

export type InventoryData = Awaited<ReturnType<typeof readInventory>>;
export type Save = (body: Record<string,unknown>,done:(id:string)=>void)=>void;
export const num = (n:number) => n.toLocaleString("en-GB",{maximumFractionDigits:3});
export const money = (n:number) => n.toLocaleString("en-GB",{maximumFractionDigits:0});
export const formValues = (form:HTMLFormElement) => Object.fromEntries(new FormData(form));
export const units = (data:Pick<InventoryData,"setup">,kind:string) => data.setup.filter(s=>s.kind===kind).map(s=>
  <option key={s.id} value={s.code}>{s.code} · {s.name}</option>);
export const itemNo = (items:Item[],id:string) => items.find(i=>i.id===id)?.no ?? "";
export function download(name:string, rows:(string|number)[][]) {
  const url = URL.createObjectURL(new Blob(["\ufeff",Papa.unparse(rows,{escapeFormulae:true})],{type:"text/csv;charset=utf-8"}));
  const a = document.createElement("a");
  a.href=url; a.download=name+".csv"; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export function Filters({active,children}:{active:number;children:ReactNode}) {
  const [expanded,setExpanded]=useState(false);
  return <>
    <button className="iv-filter-toggle" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>Filters{active?" ("+active+")":""}</button>
    <div className={expanded?"iv-filters expanded":"iv-filters"}>{children}</div>
  </>;
}

export function Grid({head,rows,empty="No matching entries.",name}:{head:string[];rows:ReactNode[][];empty?:string;name:string}) {
  const numeric=head.map(h=>/^(On hand|Available|Avg\. cost|Stock value|Retail price|Reorder point|Target|Suggested qty|Est\. cost.*|Value.*|Quantity|Balance|Cost \/ base unit|Change|Net|VAT|Recoverable|Stock cost|Gross|WHT|Supplier amount|Rate|Lines|Total \(UGX\)|Paid|Payable|Outstanding|Ordered|Received|Remaining|Credit limit|Discount|WHT|Price|Unit price|Debit|Credit|Depreciation|Book value|Charge|Accumulated|Net VAT|Output VAT|Input VAT|Base pay|Allowances|Deductions|Net pay|Net change|Employer cost|Opening|Movement|Closing|Amount)$/.test(h)?"iv-number":undefined);
  const [limit,show] = useState(60);
  return <>
    <div className="iv-scroll"><table aria-label={name} onKeyDown={e=>{
      if(!(e.target instanceof HTMLButtonElement) || !["ArrowDown","ArrowUp"].includes(e.key)) return;
      const row=e.target.closest("tr");
      const next=e.key==="ArrowDown"?row?.nextElementSibling:row?.previousElementSibling;
      const target=next?.querySelector<HTMLButtonElement>("button.iv-link");
      if(target){e.preventDefault();target.focus();}
    }}>
      <thead><tr>{head.map((h,i)=><th scope="col" className={numeric[i]} key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.slice(0,limit).map((r,i)=><tr key={i}>{r.map((cell,j)=><td className={numeric[j]} key={j}>{cell}</td>)}</tr>)}</tbody>
    </table></div>
    {!rows.length && <p className="iv-empty">{empty}</p>}
    {rows.length>limit && <button type="button" onClick={()=>show(limit+60)}>Show more · {rows.length-limit} remaining</button>}
  </>;
}

export const search = (q:string,...values:unknown[])=>values.join(" ").toLowerCase().includes(q.trim().toLowerCase());
export const badge = (text:string,style="")=><span className={"iv-badge "+style}>{text}</span>;
