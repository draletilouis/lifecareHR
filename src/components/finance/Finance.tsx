"use client";
import {useState} from "react";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {ArrowLeft20Regular,Add20Regular,ArrowClockwise20Regular,ArrowDownload20Regular} from "@fluentui/react-icons";
import {canLeaveCard} from "../cardGuard";
import {useUser} from "../AppShell";
import {ActionBar} from "../ActionBar";
import {request} from "@/lib/api";
import {canPurchase,canSell,canSeeStock} from "@/shared/modules";
import {kampalaToday} from "@/shared/validate";
import {funds,kinds,views,type Entry} from "@/shared/finance";
import {Grid,Filters,num,download} from "../inventory/common";
import {amount,book,reports,type Books} from "./book";
import {Personal} from "../payroll/Payroll";
import {OperationsPage} from "./OperationsPage";
import {Journal} from "./Journal";
import "../inventory/inventory.css";
import "./finance.css";

export function Finance(){
  const params=useSearchParams(),router=useRouter(),user=useUser(),qc=useQueryClient();
  const tab=params.get("view")||"accounts";
  const view=Object.hasOwn(views,tab)?tab as keyof typeof views:"accounts";
  const groups=[
    {name:"Accounts",pages:["accounts","ledger","aging","periods"]},
    {name:"Banking",pages:user.modules.includes("payroll")?["cash","bank","payments"]:["cash","bank"]},
    {name:"Assets",pages:["assets"]},
    {name:"Tax",pages:user.modules.includes("tax")?["tax","filing"]:["tax"]},
    {name:"Reports",pages:["reports"]},
  ];
  const group=groups.find(g=>g.pages.includes(view))??groups[0];
  const special=view==="payments"||view==="assets"||view==="bank"||view==="filing";
  const [q,search]=useState(""),[from,start]=useState(""),[to,end]=useState("");
  const [action,edit]=useState(""),[entry,show]=useState<Entry>(),[message,notice]=useState("");
  const [selection,select]=useState({tab:"",value:""});
  const filter=selection.tab===view?selection.value:view==="reports"?reports[0]:view==="aging"?"Receivables":"";
  const key=["finance",user.tenantId,user.id,user.moduleRevision];
  const result=useQuery({queryKey:key,queryFn:()=>request<Books>("/api/finance"),refetchOnWindowFocus:false});
  const data=result.data;
  function go(next:string,code=""){
    mutation.reset();show(undefined);search("");notice("");select({tab:next,value:code||(next==="reports"?reports[0]:next==="aging"?"Receivables":"")});
    router.push("/p/finance?view="+next);
  }
  const mutation=useMutation({
    mutationFn:(body:Record<string,unknown>)=>request<{no:string}>("/api/finance",{method:"POST",body:JSON.stringify(body)}),
    onError:()=>{void qc.invalidateQueries({queryKey:key});},
    onSuccess:async({no},body)=>{
      await Promise.all([key,["list","changeLog"]].map(queryKey=>qc.invalidateQueries({queryKey})));
      if(body.action==="TaxSetup"){
        await Promise.all(["sales","purchases","inventory"].map(k=>qc.invalidateQueries({queryKey:[k]})));
        notice("Tax setup saved.");
        return;
      }
      if(special&&!action){
        const labels:Record<string,string>={Asset:"Acquisition posted",Depreciate:"Depreciation posted",Bank:"Statement reconciled",Record:"Portal receipt recorded",File:"Provider accepted filing"};
        notice(labels[String(body.action)]+" · "+no);
        return;
      }
      edit("");go(action==="Close"?"periods":action==="Account"?"accounts":"ledger");
      start("");end("");
      notice(action==="Close"?"Books closed through "+no+".":action==="Account"?"Account "+no+" created.":"Posted "+no+".");
    }
  });
  if(result.error) return <p role="alert" className="iv">{result.error.message}</p>;
  if(!data) return <p className="iv">Loading accounts…</p>;
  const admin=user.role==="admin",write=admin||user.financeRole==="post";
  const tax=user.modules.includes("tax");
  const report=view==="reports",periods=view==="periods",aging=view==="aging",cash=view==="cash",ledger=view==="ledger";
  const asOf=aging||report&&[reports[0],reports[2]].includes(filter);
  const through=to||kampalaToday(),invalid=!asOf&&!periods&&from>through;
  const journal=ledger?params.get("journal"):null;
  const {head,rows,summary}=book(journal?{...data,entries:data.entries.filter(e=>e.journalId===journal)}:data,view,asOf?"":from,through,filter,q);
  const accounts=data.accounts;
  const canLink=(href:string)=>href.startsWith("/p/sales")?canSell(user):href.startsWith("/p/purchases")?canPurchase(user):canSeeStock(user);
  const options=report?reports:aging?["Receivables","Payables"]:view==="accounts"?kinds:[];
  const open=(mode:string)=>{notice("");mutation.reset();edit(mode);};
  return <div className="iv fn" inert={mutation.isPending}>
    <header className="iv-header"><h1>Finance</h1>
      {!action&&!entry&&!special&&<ActionBar label="Finance actions" groups={[
        [{key:"journal",primary:true,caption:"New journal",icon:<Add20Regular/>,hidden:!write,onClick:()=>open("Journal")},
         {key:"expense",menu:"Actions",caption:"Record expense",icon:<Add20Regular/>,hidden:!write,onClick:()=>open("Expense")},
         {key:"account",menu:"Actions",caption:"New account",icon:<Add20Regular/>,hidden:!write,onClick:()=>open("Account")}],
        [...groups.flatMap(g => g.pages).filter(v => v !== view).map(v=>({key:v,caption:views[v as keyof typeof views],menu:"Related" as const,onClick:()=>go(v)})),
         {key:"export",menu:"Reports",hidden:special,caption:"Export CSV",icon:<ArrowDownload20Regular/>,disabled:invalid,onClick:()=>download("finance-"+view,[head,...rows.map(r=>r.cells)])},
         {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,onClick:()=>void result.refetch()}]
      ]}/>}
      {(special||entry&&!action)&&<ActionBar label="Finance navigation" groups={[[
        {key:"back",caption:"Back to "+views[view],icon:<ArrowLeft20Regular/>,hidden:!entry||!!action,onClick:()=>show(undefined)},
        {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,hidden:!special,onClick:()=>void result.refetch()}
      ]]}/>}
    </header>
    {!action&&!entry&&<>
      <nav aria-label="Finance sections">{groups.map(g=><button key={g.name} aria-pressed={g===group}
        onClick={()=>{if(!special||canLeaveCard()) go(g.pages[0]);}}>{g.name}</button>)}</nav>
      {group.pages.length>1&&<div className="fn-pages" role="group" aria-label={group.name}>
        {group.pages.map(k=><button key={k} className="iv-link" aria-current={view===k?"page":undefined}
          onClick={()=>{if(!special||canLeaveCard())go(k);}}>{views[k as keyof typeof views]}</button>)}
      </div>}
    </>}
    {message&&<div role="status">{message}</div>}
    {mutation.error&&<div role="alert">{mutation.error.message}</div>}
    <section className="iv-body">
      {view==="payments"?<Personal payment/>:special?<OperationsPage key={view} view={view} data={data} write={write} save={body=>mutation.mutateAsync(body).then(()=>true,()=>false)}/>:
      action?<Journal action={action} accounts={accounts} tax={tax} no={entry?.no} save={body=>mutation.mutate(body)} cancel={()=>open("")}/>:
      entry?<><div className="iv-bar"><h2>{entry.source} · {entry.no}</h2>
        {entry.href&&canLink(entry.href)&&<Link href={entry.href}>Open source document</Link>}
        {write&&entry.manual&&["Journal","Expense","Cash receipt","Fund transfer"].includes(entry.source)&&!entry.reverses&&!data.entries.some(e=>e.manual&&e.reverses===entry.no)&&
          <button onClick={()=>open("Reverse")}>Reverse journal</button>}</div>
        <p>{entry.day} · {entry.description} · {entry.actor} {entry.reference&&" · "+entry.reference} {entry.reverses&&" · Reverses "+entry.reverses}</p>
        <Grid name="Posting details" head={["No.","Account","Debit","Credit"]} rows={entry.lines.map(l=>[l.code,accounts.find(a=>a.code===l.code)?.name,
          l.amount>0?amount(l.amount):"",l.amount<0?amount(-l.amount):""])}/>
        <p>Total debits and credits · UGX {amount(entry.lines.reduce((n,l)=>n+Math.max(l.amount,0),0))}</p></>:
      <>
        <div className="iv-bar iv-search">
          {periods?<><h2>Accounting periods</h2>{admin&&<button onClick={()=>open("Close")}>Close period</button>}</>:
          <>
            {!report&&view!=="tax"&&<label>Search<input type="search" placeholder="Search…" value={q} onChange={e=>search(e.target.value)}/></label>}
            {!!options.length&&<label>{report?"Report":aging?"Show":"Category"}<select value={filter} onChange={e=>select({tab:view,value:e.target.value})}>
              {view==="accounts"&&<option value="">All categories</option>}{options.map(o=><option key={o}>{o}</option>)}</select></label>}
            <Filters active={[from,to,(ledger||cash)&&filter].filter(Boolean).length}>
              {(ledger||cash)&&<label>Account<select value={filter} onChange={e=>select({tab:view,value:e.target.value})}>
                <option value="">All accounts</option>{accounts.filter(a=>!cash||funds.includes(a.code)).map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>}
              {!asOf&&<label>From<input type="date" value={from} onChange={e=>start(e.target.value)}/></label>}
              <label>{asOf?"As of":"Through"}<input type="date" value={through} onChange={e=>end(e.target.value)}/></label>
            </Filters>
            {(q||from||to||((ledger||cash||view==="accounts")&&filter))&&<button onClick={()=>{start("");end("");go(view);}}>Clear filters</button>}
          </>}
        </div>
        {journal&&<p>Entries for the selected document · <button className="iv-link" onClick={()=>go("ledger")}>Show all entries</button></p>}
        {invalid?<p role="alert">End date must be on or after the start date.</p>:<>
          <Grid key={view+filter} name={report?filter:views[view]} head={head} rows={rows.map(r=>r.cells.map((v,i)=>{
            if(typeof v==="number") return num(v);
            if(i===0&&r.href&&canLink(r.href)) return <Link href={r.href}>{v}</Link>;
            if(i===0&&(r.code||r.entry)) return <button className="iv-link" onClick={()=>{
              if(r.entry) show(r.entry);
              else{if(asOf)start("");go("ledger",r.code);}
            }}>{v}</button>;
            return v;
          }))} empty={periods?"No closed periods.":aging?"No outstanding invoices.":"No matching entries."}/>
          <p className="fn-summary">{summary}</p>
          {view==="tax"&&<><p>Closing balances include manual journal adjustments. Record remittances in a journal against the payment account.</p>
            <div className="iv-bar">{tax&&canSell(user)&&<Link href="/p/sales?view=tax">Sales VAT register</Link>}
            {tax&&canSeeStock(user)&&<Link href="/p/inventory?view=tax">Purchase VAT &amp; setup</Link>}</div></>}
          {report&&<small>Amounts in UGX · {asOf?"As of "+through:(from||"Beginning")+" through "+through}</small>}
        </>}
      </>}
    </section>
  </div>;
}
