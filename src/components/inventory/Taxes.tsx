"use client";
import Link from "next/link";
import { ActionBar } from "../ActionBar";
import { Settings20Regular,ArrowDownload20Regular,ArrowLeft20Regular } from "@fluentui/react-icons";
import { useState } from "react";
import { splitVat,taxTotals,treatments,type TaxConfig,type ReceiptTax,type VatLine } from "@/shared/tax";
import type { StockLine } from "@/shared/inventory";
import { Filters,Grid,num,download,formValues,type InventoryData,type Save } from "./common";
import { useUser } from "../AppShell";

export const codes=(config:TaxConfig)=>Object.entries(treatments).map(([key,label])=>
  <option key={key} value={key}>{label}{key==="VAT-STD"?" · "+config.rate+"%":""}</option>);
const ugx=(value:number)=>num(value/1000);

export function LineSummary({lines,rate}:{lines:VatLine[];rate:number}) {
  let totals;
  try {totals=taxTotals(lines,rate);} catch {return <p role="alert">Check amounts and withholding rate.</p>;}
  return <>
    <dl className="iv-totals" aria-label="Receipt totals in UGX">
      <div><dt>Net</dt><dd>{ugx(totals.net)}</dd></div>
      <div><dt>VAT</dt><dd>{ugx(totals.vat)}</dd></div>
      <div><dt>Gross</dt><dd>{ugx(totals.gross)}</dd></div>
      {rate>0 && <div><dt>Withholding</dt><dd>{ugx(totals.withheld)}</dd></div>}
      <div><dt>Supplier amount (UGX)</dt><dd>{ugx(totals.payable)}</dd></div>
    </dl>
    <details className="iv-tab"><summary>VAT details <small>Recoverable {ugx(totals.credit)} · Stock cost {ugx(totals.stock)}</small></summary>
    <Grid name="Receipt tax lines" head={["Line","Treatment","Rate","Net","VAT","Recoverable","Stock cost","Gross"]}
      rows={lines.map((l,i)=>[i+1,treatments[l.code],l.rate+"%",ugx(l.net),ugx(l.vat),ugx(l.credit),ugx(l.stock),ugx(l.gross)])}/>
    </details>
  </>;
}

export function Preview({data,lines,inclusive,rate}:{data:InventoryData;lines:StockLine[];inclusive:boolean;rate:number}) {
  const config=data.tax!;
  const calculated:VatLine[]=[];
  for (const l of lines) {
    const item=data.items.find(i=>i.id===l.itemId);
    if (!item) return null;
    try {
      const amount=Math.round(l.quantity*1000)*(l.unit===item.unit?1:item.factor)*l.cost;
      calculated.push(splitVat(amount,l.taxCode||item.taxCode||config.defaultCode,config.rate,inclusive,config.registered && (l.recoverable??config.recoverable)));
    } catch {return <p>Enter valid quantities and costs to preview VAT.</p>;}
  }
  return <LineSummary lines={calculated} rate={rate}/>;
}

export function Snapshot({tax}:{tax:ReceiptTax}) {
  return <>
    <p>{tax.supplier} {tax.supplierTin && " · TIN "+tax.supplierTin} · {tax.inclusive?"VAT included":"VAT added"}
      {tax.withholdingRate>0 && " · Paid on receipt · WHT "+tax.withholdingRate+"% "+tax.certificate}</p>
    <LineSummary lines={tax.lines} rate={tax.withholdingRate}/>
  </>;
}

export function TaxSetup({config:c,save}:{config:TaxConfig;save:Save}) {
  const [registered,setRegistered]=useState(c.registered);
  return <form data-edit onSubmit={e=>{
    e.preventDefault();
    const f=formValues(e.currentTarget);
    save({...f,action:"TaxSetup",revision:c.revision,registered,
      recoverable:!!f.recoverable,inclusive:!!f.inclusive,salesInclusive:!!f.salesInclusive},()=>{});
  }}>
    <fieldset>
      <legend>Organisation tax setup</legend>
      <label className="iv-check"><input type="checkbox" checked={registered} onChange={e=>setRegistered(e.target.checked)}/>VAT registered</label>
      <label>Organisation TIN<input name="tin" maxLength={100} required={registered} defaultValue={c.tin}/></label>
      <label>VAT registration no.<input name="registration" maxLength={100} defaultValue={c.registration}/></label>
      <label>Standard VAT (%)<input type="number" name="rate" min=".01" max="100" step=".01" required defaultValue={c.rate}/></label>
      <label>Default VAT treatment<select name="defaultCode" defaultValue={c.defaultCode}>{codes(c)}</select></label>
      <label>Withholding preset (%)<input type="number" name="withholdingRate" min="0" max="100" step=".01" required defaultValue={c.withholdingRate}/></label>
      <label className="iv-check"><input type="checkbox" name="inclusive" defaultChecked={c.inclusive}/>Receipt costs include VAT</label>
      <label className="iv-check"><input type="checkbox" name="salesInclusive" defaultChecked={c.salesInclusive}/>Selling prices include VAT</label>
      <label className="iv-check"><input type="checkbox" disabled={!registered} name="recoverable" defaultChecked={c.recoverable}/>Default to recoverable input VAT</label>
    </fieldset>
    <p>Apply recovery only to eligible purchases. Non-recoverable VAT stays in stock cost. Withholding is optional on each fully paid receipt. Confirm eligibility and rates before posting.</p>
    <button className="iv-primary">Save tax setup</button>
  </form>;
}

export function useTaxFilters(){
  const [query,search]=useState("");
  const [from,start]=useState("");
  const [to,end]=useState("");
  const [treatment,filter]=useState("");
  return {query,search,from,start,to,end,treatment,filter};
}

export function TaxPage({data,config,save,open,leave,filters}:{filters:ReturnType<typeof useTaxFilters>;leave:()=>boolean;data:InventoryData;config:TaxConfig;save:Save;open:(view:string,id:string)=>void}) {
  const user=useUser();
  const [setup,setSetup]=useState(false);
  const {query,search,from,start,to,end,treatment,filter}=filters;
  const reversedDates=!!to && from>to;
  const documents=new Map(data.journals.map(j=>[j.id,j]));
  const seen=new Set<string>();
  const rows=data.entries.flatMap(e=>{
    const doc=documents.get(e.journalId);
    const key=e.journalId+e.kind;
    if (!doc?.tax || seen.has(key) || (from && e.postingDate<from) || (to && e.postingDate>to)) return [];
    if (![doc.no,doc.reference,doc.tax.supplier,doc.tax.supplierTin,doc.tax.certificate].join(" ").toLowerCase().includes(query.trim().toLowerCase())) return [];
    seen.add(key);
    const sign=e.kind==="Reversal"?-1:1;
    const tax=doc.tax;
    const lines=tax.lines.filter(l=>!treatment || l.code===treatment);
    if (!lines.length) return [];
    const totals=taxTotals(lines,treatment?0:tax.withholdingRate);
    return [{id:doc.id,date:e.postingDate,no:doc.no,kind:e.kind,ref:doc.reference,tax,sign,lines,totals}];
  });
  const sum=(field:keyof ReceiptTax["totals"])=>rows.reduce((s,r)=>s+r.sign*r.totals[field],0);
  const head=["Date","Document","Type","Invoice","Supplier","Supplier TIN","Net","VAT","Recoverable","Stock cost","Gross",...treatment?[]:["WHT","Supplier amount","Certificate"]];
  const values=rows.map(r=>[r.date,r.no,r.kind,r.ref,r.tax.supplier,r.tax.supplierTin,
    ...[r.totals.net,r.totals.vat,r.totals.credit,r.totals.stock,r.totals.gross,...treatment?[]:[r.totals.withheld,r.totals.payable]].map(n=>n?r.sign*n/1000:0),
    ...treatment?[]:[r.tax.certificate]]);
  if (setup && user.role==="admin") return <>
    <ActionBar label="Tax setup actions" groups={[[{key:"back",caption:"Back to register",icon:<ArrowLeft20Regular/>,onClick:()=>{if(leave()) setSetup(false);}}]]}/>
    <TaxSetup key={config.revision} config={config} save={(body,done)=>save(body,id=>{setSetup(false);done(id);})}/>
  </>;
  const columns=[0,1,4,3,2,6,7,8,10,...(treatment?[]:[11,12])];
  return <>
    <div className="iv-bar"><h2>Purchase tax register</h2>
      {user.modules.includes("sales") && <Link href="/p/sales?view=tax">Sales VAT register</Link>}
      <ActionBar label="Register actions" groups={[[{key:"setup",caption:"Tax setup",hidden:user.role!=="admin",icon:<Settings20Regular/>,onClick:()=>setSetup(true)},
        {key:"export",caption:"Export tax register",disabled:reversedDates,icon:<ArrowDownload20Regular/>,onClick:()=>download("purchase-taxes",[head,...values])}]]}/>
    </div>
    <div className="iv-bar iv-search">
      <label>Search<input type="search" placeholder="Supplier, invoice or journal" value={query} onChange={e=>search(e.target.value)}/></label>
      <Filters active={[from,to,treatment].filter(Boolean).length}>
      <label>From<input type="date" value={from} onChange={e=>start(e.target.value)}/></label>
      <label>Through<input type="date" value={to} onChange={e=>end(e.target.value)}/></label>
      <label>Treatment<select value={treatment} onChange={e=>filter(e.target.value)}><option value="">All treatments</option>{codes(config)}</select></label>
      </Filters>
      {(query||from||to||treatment) && <button onClick={()=>{search("");start("");end("");filter("");}}>Clear filters</button>}
    </div>
    {reversedDates && <p role="alert">Choose an end date on or after the start date.</p>}
    <dl className="iv-totals">
      <div><dt>Input VAT (UGX)</dt><dd>{ugx(sum("vat"))}</dd></div>
      <div><dt>Recoverable</dt><dd>{ugx(sum("credit"))}</dd></div>
      <div><dt>Non-recoverable</dt><dd>{ugx(sum("vat")-sum("credit"))}</dd></div>
      {!treatment && <div><dt>Withholding</dt><dd>{ugx(sum("withheld"))}</dd></div>}
    </dl>
    <Grid name="Purchase taxes" head={columns.map(j=>head[j])} empty={query||from||to||treatment?"No matching entries.":"Post a receipt to see it here. Select New journal to begin."} rows={values.map((r,i)=>columns.map(j=>
      j===1?<button className="iv-link" onClick={()=>open("journals",rows[i].id)}>{r[j]}</button>:typeof r[j]==="number"?num(r[j]):r[j]))}/>
    <p>{config.registered?"VAT registered":"VAT registration off"} · {config.rate}% standard rate · {treatments[config.defaultCode]} by default</p>
    <small>{treatment?"Select All treatments to see withholding. ":""}Includes posted receipts and reversals only. Export for supplier TINs, certificates and stock costs.</small>
  </>;
}
