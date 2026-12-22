"use client";
import {useState,useRef} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {Add20Regular,ArrowClockwise20Regular,ArrowDownload20Regular,ArrowLeft20Regular} from "@fluentui/react-icons";
import Link from "next/link";
import {ActionBar} from "../ActionBar";
import {useUser} from "../AppShell";
import {useCardGuard,canLeaveCard} from "../cardGuard";
import {request} from "@/lib/api";
import {stockAccess} from "@/shared/modules";
import {balance,saleStatus} from "@/shared/sales";
import {kampalaToday} from "@/shared/validate";
import {Grid,Filters,download,search,num,badge} from "../inventory/common";
import {type Data,type View,type Props} from "./common";
import {CustomerCard,Document} from "./Cards";
import {ServiceCard,DiscountLimits} from "./Services";
import "../inventory/inventory.css";
import "./sales.css";

const pages={orders:"Orders & quotes",customers:"Customers",services:"Services",invoices:"Posted invoices",returns:"Returns",tax:"Sales VAT"};
export function Sales(){
  const user=useUser(),router=useRouter(),params=useSearchParams(),qc=useQueryClient();
  const tab=params.get("view")||"orders";
  const view=Object.hasOwn(pages,tab)&&(tab!=="tax"||user.modules.includes("tax"))&&(tab!=="services"||user.modules.includes("services"))?tab as View:"orders";
  const id=params.get("id")||"";
  const manager=stockAccess(user)==="manager",write=manager||stockAccess(user)==="operator";
  const [dirty,edit]=useState(false),[message,notice]=useState("");
  const [q,query]=useState(""),[filter,select]=useState(""),[from,start]=useState(""),[to,end]=useState("");
  const done=useRef(false);
  useCardGuard(dirty);
  const key=["sales",user.tenantId,user.id,user.moduleRevision];
  const result=useQuery({queryKey:key,queryFn:()=>request<Data>("/api/sales"),refetchOnWindowFocus:false});
  const mutation=useMutation({mutationFn:(body:Record<string,unknown>)=>request<{id:string}>("/api/sales",{method:"POST",body:JSON.stringify(body)}),
    onSuccess:async()=>{
      await Promise.all([key,["finance"],["inventory"],["purchases"],["stock-cues"],["list","changeLog"]].map(queryKey=>qc.invalidateQueries({queryKey})));
    }
  });
  const discard=()=>{
    if(!done.current&&dirty&&!canLeaveCard()) return false;
    edit(false);notice("");mutation.reset();return true;
  };
  const clear=()=>{query("");select("");start("");end("");};
  const open:Props["open"]=(next,record,customer)=>{
    if(!discard()) return;
    if(next!==view) clear();
    router.push("/p/sales?"+new URLSearchParams({view:next,...record?{id:record}:{},...customer?{customer}:{}}));
  };
  const save:Props["save"]=(body,after)=>mutation.mutate(body,{onSuccess:async r=>{
    edit(false);
    done.current=true;
    try{after(r.id);}finally{done.current=false;}
    notice(body.action==="Return"?"Return requested. Another manager approves it.":body.action==="ApproveReturn"?"Return posted.":body.action==="RejectReturn"?"Return rejected.":body.action==="Post"?"Invoice posted and stock issued.":body.action==="Credit"?"Credit note posted and stock restored.":body.action==="Collect"?"Payment recorded.":"Changes saved.");
  }});
  const data=result.data;
  if(result.error) return <p className="iv" role="alert">{result.error.message}</p>;
  if(!data) return <p className="iv">Loading sales…</p>;
  const props={data,manager,write,open,save,discard};
  const today=kampalaToday(),client=data.clients.find(c=>c.id===id),doc=data.documents.find(s=>s.id===id),svc=data.services.find(s=>s.id===id);
  const dated=view==="tax"||view==="invoices";
  const statuses=view==="customers"||view==="services"?["Active","Blocked"]:view==="returns"?["Requested","Posted","Rejected"]:view==="orders"?["Quote","Draft","Released","Cancelled"]:view==="tax"?["Invoice","Credit note"]:["Outstanding","Open","Part paid","Overdue","Paid","Credited"];
  const head=view==="services"?["No.","Service","Category","Price (UGX)","Status"]:view==="returns"?["Return","Invoice","Status","Customer","Requested by","Credit","Refund","Restocked","Decided by"]:
    view==="customers"?["No.","Customer","Phone","Price list","Terms","Credit limit","Outstanding","Status"]:
    view==="orders"?["No.","Customer","Status","Location","Reference","Lines","Total (UGX)","Prepared by"]:
    view==="invoices"?["Invoice","Customer","Status","Posting date","Due","Total (UGX)","Outstanding","Credit note","Posted by"]:
    ["Document","Customer","Type","Posting date","Customer TIN","Net","VAT","Gross","WHT","Certificate"];
  const datedMatch=(date:string)=>(!from||date>=from)&&(!to||date<=to);
  const rows:{id:string;cells:(string|number)[]}[]=view==="services"?data.services.filter(v=>search(q,v.no,v.name,v.category))
    .map(v=>({id:v.id,cells:[v.no,v.name,v.category,v.price,v.blocked?"Blocked":"Active"]})):
    view==="returns"?data.returns.flatMap(r=>{
      const sale=data.documents.find(d=>d.id===r.saleId);
      return sale&&search(q,r.no,sale.invoice,sale.customer,r.reason,r.requestedBy)?[{id:sale.id,cells:[r.no,sale.invoice!,r.status,sale.customer,r.requestedBy,r.credit/1000,r.refund/1000,r.cost/1000,r.approvedBy]}]:[];
    }):
    view==="customers"?data.clients.filter(c=>search(q,c.name,c.no,c.phone,c.email,c.tin))
    .map(c=>({id:c.id,cells:[c.no,c.name,c.phone,c.wholesale?"Wholesale":"Retail",c.terms+" days",c.creditLimit/1000,
      data.documents.filter(s=>s.customerId===c.id).reduce((n,s)=>n+balance(s),0)/1000,c.blocked?"Blocked":"Active"]})):
    data.documents.filter(s=>search(q,s.no,s.invoice,s.credit,s.customer,s.reference,s.tax?.customerTin,s.tax?.certificate,...s.lines.map(l=>l.name+" "+l.no)))
    .flatMap(s=>{
      if(view==="orders") return s.invoice?[]:[{id:s.id,cells:[s.no,s.customer,s.status,s.location,s.reference,s.lines.length,s.gross/1000,s.createdBy]}];
      if(!s.invoice) return [];
      if(view==="invoices") return datedMatch(s.posted)?[{id:s.id,cells:[s.invoice,s.customer,saleStatus(s,today),s.posted,s.due,s.gross/1000,balance(s)/1000,s.credit||"",s.postedBy]}]:[];
      const tax=s.tax;
      if(!tax) return [];
      return [1,-1].filter(sign=>sign===1?datedMatch(s.posted):s.credit&&datedMatch(s.credited)).map(sign=>({
        id:s.id,cells:[sign===1?s.invoice!:s.credit!,s.customer,sign===1?"Invoice":"Credit note",sign===1?s.posted:s.credited,tax.customerTin,
          ...[tax.totals.net,tax.totals.vat,tax.totals.gross,tax.totals.withheld].map(n=>n?sign*n/1000:0),tax.certificate]
      }));
    });
  const shown=rows.filter(r=>!filter||(filter==="Outstanding"?Number(r.cells[6])>0:r.cells[view==="customers"?7:view==="services"?4:2]===filter));
  const sum=(index:number)=>num(shown.reduce((n,row)=>n+Math.round(Number(row.cells[index])*1000),0)/1000);
  const missing=<p role="alert">Record unavailable. Return to the list.</p>;
  return <div className="iv sl" inert={mutation.isPending}>
    <header className="iv-header">
      <h1>Sales</h1>
      <ActionBar label="Sales actions" groups={id?[[{key:"back",caption:"Back to "+pages[view].toLowerCase(),icon:<ArrowLeft20Regular/>,onClick:()=>open(view)}]]:[
        [{key:"new",primary:true,caption:"New sale",icon:<Add20Regular/>,hidden:!write,onClick:()=>open("orders","new")},
         {key:"client",menu:"Actions",caption:"New customer",icon:<Add20Regular/>,hidden:!manager,onClick:()=>open("customers","new")},
         {key:"service",menu:"Actions",caption:"New service",icon:<Add20Regular/>,hidden:!manager||!user.modules.includes("services"),onClick:()=>open("services","new")}],
        [...(Object.keys(pages) as View[]).filter(v => v !== view && (v !== "tax" || data.tax) && (v !== "services" || user.modules.includes("services"))).map(v => ({key:v, caption:pages[v], menu:"Related" as const, onClick:()=>open(v)})),
         {key:"export",menu:"Reports",caption:"Export CSV",icon:<ArrowDownload20Regular/>,onClick:()=>download("sales-"+view,[head,...shown.map(r=>r.cells)])},
         {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,onClick:()=>void result.refetch()}]
      ]}/>
      {dirty&&<span className="lc-unsaved">Unsaved changes</span>}
    </header>
    {!id&&<nav aria-label="Sales pages">{(Object.keys(pages) as View[]).filter(v=>(v!=="tax"||data.tax)&&(v!=="services"||user.modules.includes("services"))).map(v=>
      <button key={v} aria-pressed={v===view} onClick={()=>open(v)}>{pages[v]}</button>)}</nav>}
    {message&&!dirty&&<div role="status">{message}</div>}
    {mutation.error&&<div role="alert" ref={el=>{el?.scrollIntoView({block:"nearest"});}}>{mutation.error.message}</div>}
    <section className="iv-body" onChangeCapture={e=>{if(e.target instanceof Element&&e.target.closest("form"))edit(true);}}
      onClickCapture={e=>{if(e.target instanceof Element&&e.target.closest("[data-edit]"))edit(true);}}>
      {id?view==="services"?(svc||id==="new"&&manager?<ServiceCard key={id+svc?.revision} {...props} service={svc}/>:missing):view==="returns"?missing:view==="customers"?(client||id==="new"&&manager?<CustomerCard key={id+client?.revision} {...props} client={client}/>:missing):
        doc||id==="new"&&write?<Document key={params.toString()+doc?.revision} {...props} doc={doc}/>:missing:<>
        <div className="iv-bar iv-search">
          <input type="search" placeholder="Search sales…" aria-label="Search sales" value={q} onChange={e=>query(e.target.value)}/>
          <Filters key={view} active={[filter,from,to].filter(Boolean).length}>
            <select aria-label="Status filter" value={filter} onChange={e=>select(e.target.value)}>
              <option value="">All {view==="tax"?"documents":"statuses"}</option>{statuses.map(s=><option key={s}>{s}</option>)}</select>
            {dated&&<><label>From<input type="date" value={from} onChange={e=>start(e.target.value)}/></label>
              <label>Through<input type="date" value={to} onChange={e=>end(e.target.value)}/></label></>}
          </Filters>
          {(q||filter||from||to)&&<button onClick={clear}>Clear filters</button>}
          {view==="tax"&&<Link href="/p/inventory?view=tax">Purchase VAT &amp; setup</Link>}
        </div>
        {to&&from>to&&<p role="alert">End date must be on or after the start date.</p>}
        <Grid name={pages[view]} head={head} empty={q||filter||from||to?"No matching records.":view==="services"?"Add services such as consultations or deliveries to sell them alongside stock.":view==="returns"?"Return items from a posted invoice.":view==="orders"?"Start a new sale to prepare an order or quote.":view==="customers"?"Add a customer to offer credit or wholesale pricing.":"Posted transactions will appear here."}
          rows={shown.map(r=>r.cells.map((v,j)=>j<2?<button className="iv-link" onClick={()=>open(view==="returns"?"invoices":view,r.id)}>{v}</button>:
            head[j]==="Status"?badge(String(v),["Paid","Active","Posted"].includes(String(v))?"green":["Blocked","Overdue","Rejected"].includes(String(v))?"red":["Released","Part paid","Requested"].includes(String(v))?"gold":""):typeof v==="number"?num(v):v))}/>
        <p>{shown.length} {shown.length===1?"record":"records"} {view==="tax"?" · Net UGX "+sum(5)+" · Output VAT "+sum(6)+" · Withholding "+sum(8):
          view==="invoices"||view==="customers"?" · Outstanding UGX "+sum(6):""}</p>
        {view==="orders"&&<DiscountLimits {...props}/>}
        {view==="tax"&&<small>Invoices and credit notes posted with Tax management enabled. Amounts are in UGX.</small>}
      </>}
    </section>
  </div>;
}
