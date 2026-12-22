"use client";
import {useRef,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Add20Regular,ArrowLeft20Regular,ArrowClockwise20Regular,ArrowDownload20Regular,Box20Regular} from "@fluentui/react-icons";
import {request} from "@/lib/api";
import {stockAccess} from "@/shared/modules";
import {kampalaToday} from "@/shared/validate";
import {useUser} from "../AppShell";
import {canLeaveCard,useCardGuard} from "../cardGuard";
import {ActionBar} from "../ActionBar";
import {badge,Grid,search,download,type Save} from "../inventory/common";
import {billing,amount,type Data,type Open,type View} from "./common";
import {OrderCard} from "./OrderCard";
import {InvoiceCard,VendorCard} from "./Accounts";
import "../inventory/inventory.css";
import "./purchases.css";

const pages={orders:"Purchase orders",vendors:"Vendors",invoices:"Posted invoices"};
export function Purchases(){
  const user=useUser();
  const router=useRouter(),params=useSearchParams(),qc=useQueryClient();
  const view:View=params.get("view")==="vendors"?"vendors":params.get("view")==="invoices"?"invoices":"orders";
  const id=params.get("id")||"";
  const [q,query]=useState("");
  const [filter,select]=useState("");
  const [message,notice]=useState("");
  const completing=useRef(false);
  const [dirty,edit]=useState(false);
  useCardGuard(dirty);
  const manager=stockAccess(user)==="manager",write=manager||stockAccess(user)==="operator";
  const key=["purchases",user.tenantId,user.id,user.moduleRevision];
  const result=useQuery({queryKey:key,queryFn:()=>request<Data>("/api/purchases"),refetchOnWindowFocus:false});
  const mutation=useMutation({mutationFn:(body:Record<string,unknown>)=>request<{id:string}>("/api/purchases",{method:"POST",body:JSON.stringify(body)})});
  const open:Open=(next,record="",extra={})=>{
    if(!completing.current && dirty&&!canLeaveCard()) return;
    if(view!==next){query("");select("");}
    edit(false);notice("");mutation.reset();
    router.push("/p/purchases?"+new URLSearchParams({view:next,...(record?{id:record}:{}),...extra}));
  };
  const save:Save=(body,done)=>mutation.mutate(body,{onSuccess:async r=>{
    edit(false);
    await Promise.all([key,["finance"],["sales"],["inventory"],["stock-cues"],["list","changeLog"]].map(queryKey=>qc.invalidateQueries({queryKey})));
    completing.current=true;
    try{done(r.id);}finally{completing.current=false;}
    notice(body.action==="Receive"?"Receipt and invoice posted. Inventory updated.":body.action==="Reverse"?"Invoice and receipt reversed.":body.action==="Payment"?"Payment recorded.":"Changes saved.");
  }});
  if(result.error) return <p className="iv" role="alert">{result.error.message}</p>;
  const data=result.data;
  if(!data) return <p className="iv">Loading purchases…</p>;
  const props={data,open,save,manager,write,discard:()=>{if(dirty&&!canLeaveCard()) return false;edit(false);mutation.reset();return true;}};
  const order=data.orders.find(o=>o.id===id),invoice=data.invoices.find(i=>i.id===id),vendor=data.vendors.find(v=>v.id===id);
  const today=kampalaToday();
  const incoming=data.orders.filter(o=>["Released","Partial"].includes(o.status));
  const bills=data.invoices.map(i=>({...i,...billing(data,i)}));
  const total=bills.reduce((sum,i)=>sum+i.balance,0);
  const overdue=bills.filter(i=>i.state==="Overdue");
  const statuses=view==="orders"?["To receive","Late","Quote","Draft","Released","Partial","Received","Closed","Cancelled"]:view==="invoices"?["Outstanding","Open","Part paid","Overdue","Paid","Reversed"]:["Active","Blocked"];
  const head=view==="orders"?["No.","Vendor","Status","Expected","Location","Vendor reference","Total (UGX)","Created by"]:view==="vendors"?["No.","Vendor","Contact","Phone","Terms","Outstanding","Status"]:["Invoice","Vendor","Status","Posting date","Due date","Total (UGX)","Outstanding","Receipt"];
  const rows=view==="orders"?data.orders.filter(o=>search(q,o.no,o.vendor,o.reference,o.location,o.createdBy,...o.lines.map(l=>data.items.find(i=>i.id===l.itemId)?.name))
    &&(!filter||o.status===filter||(filter==="To receive"&&incoming.includes(o))||(filter==="Late"&&incoming.includes(o)&&o.expected&&o.expected<today)))
    .map(o=>({id:o.id,cells:[o.no,o.vendor,o.status,o.expected||"—",o.location,o.reference,o.gross/1000,o.createdBy]})):
    view==="vendors"?data.vendors.filter(v=>search(q,v.name,v.no,v.email,v.phone,v.tin,v.contact)&&(!filter||filter===(v.blocked?"Blocked":"Active")))
    .map(v=>({id:v.id,cells:[v.no,v.name,v.contact,v.phone,v.terms+" days",bills.filter(i=>i.vendorId===v.id).reduce((s,i)=>s+i.balance,0)/1000,v.blocked?"Blocked":"Active"]})):
    bills.filter(i=>search(q,i.vendor,i.reference,i.journal.no,...i.payments.map(p=>p.reference))&&(!filter||filter===i.state||(filter==="Outstanding"&&i.balance>0)))
    .map(i=>({id:i.id,cells:[i.reference,i.vendor,i.state,i.posted,i.due,i.gross/1000,i.balance/1000,i.journal.no]}));
  const show=(tab:View,status:string)=>{open(tab);select(status);query("");};
  const card=view==="orders"&&(order||(id==="new"&&write))?<OrderCard key={params.toString()+order?.revision} {...props} order={order}/>:
    view==="vendors"&&(vendor||(id==="new"&&manager))?<VendorCard key={id+vendor?.revision} {...props} vendor={vendor}/>:
    view==="invoices"&&invoice?<InvoiceCard key={params.toString()+invoice.revision} {...props} invoice={invoice}/>:<p role="alert">Record unavailable. Return to the list.</p>;
  return <div className="iv po" inert={mutation.isPending}>
    <header className="iv-header">
      <h1>Purchases</h1>
      <ActionBar label="Purchase actions" groups={id?[[{key:"back",caption:"Back to "+pages[view].toLowerCase(),icon:<ArrowLeft20Regular/>,onClick:()=>open(view)}]]:[
        [{key:"new",primary:true,caption:"New order",icon:<Add20Regular/>,hidden:!write,onClick:()=>open("orders","new")},
        {key:"vendor",menu:"Actions",caption:"New vendor",icon:<Add20Regular/>,hidden:!manager,onClick:()=>open("vendors","new")},
        {key:"reorder",menu:"Actions",caption:"From replenishment",icon:<Box20Regular/>,hidden:!write||view!=="orders",onClick:()=>open("orders","new",{reorder:"1"})}],
        [...(Object.keys(pages) as View[]).filter(v => v !== view).map(v => ({key:v, caption:pages[v], menu:"Related" as const, onClick:()=>show(v,"")})),
         {key:"export",menu:"Reports",caption:"Export CSV",icon:<ArrowDownload20Regular/>,onClick:()=>download("purchase-"+view,[head,...rows.map(r=>r.cells)])},
        {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,onClick:()=>void result.refetch()}]
      ]}/>
      {dirty&&<span className="lc-unsaved">Unsaved changes</span>}
    </header>
    {!id && <>
      <nav aria-label="Purchase pages">{(Object.keys(pages) as View[]).map(v=><button key={v} aria-pressed={v===view} onClick={()=>show(v,"")}>{pages[v]}</button>)}</nav>
    </>}
    {message&&!dirty&&<div role="status">{message}</div>}
    {mutation.error&&<div role="alert" ref={el=>{el?.scrollIntoView({block:"nearest"});}}>{mutation.error.message}</div>}
    <section className="iv-body" onChangeCapture={e=>{if(e.target instanceof Element&&e.target.closest("form"))edit(true);}}
      onClickCapture={e=>{if(e.target instanceof Element&&e.target.closest("[data-edit]")) edit(true);}}>
      {id?card:<>
        <div className="iv-bar">
          <input type="search" placeholder={"Search "+pages[view].toLowerCase()} aria-label="Search purchases" value={q} onChange={e=>query(e.target.value)}/>
          <select aria-label="Status filter" value={filter} onChange={e=>select(e.target.value)}><option value="">All statuses</option>{statuses.map(s=><option key={s}>{s}</option>)}</select>
          {(filter||q)&&<button onClick={()=>show(view,"")}>Clear filters</button>}
        </div>
        {view==="invoices"&&<p>Outstanding across all vendors · UGX {amount(total)} · {overdue.length} overdue</p>}
        <Grid name={pages[view]} head={head} rows={rows.map(row=>row.cells.map((v,j)=>j<2?<button className="iv-link" onClick={()=>open(view,row.id)}>{v}</button>:
          head[j]==="Status"?badge(String(v),["Received","Paid","Active"].includes(String(v))?"green":["Overdue","Blocked"].includes(String(v))?"red":["Partial","Released"].includes(String(v))?"gold":""):
          typeof v==="number"?amount(Math.round(v*1000)):v))}
          empty={filter||q?"No matching records.":view==="orders"?"Create an order, release it, then receive and invoice the delivered quantities.":view==="vendors"?"Add a vendor to start purchasing.":"Posted deliveries will appear here."}/>
        {!data.vendors.length&&manager&&view==="orders"&&<button className="iv-primary" onClick={()=>open("vendors","new")}>Add your first vendor</button>}
      </>}
    </section>
  </div>;
}
