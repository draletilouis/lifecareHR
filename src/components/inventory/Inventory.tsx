"use client";
import Link from "next/link";
import { ActionBar } from "../ActionBar";
import { Add20Regular,ArrowClockwise20Regular,ArrowDownload20Regular,ArrowUpload20Regular,ArrowLeft20Regular } from "@fluentui/react-icons";
import { canLeaveCard,useCardGuard } from "../cardGuard";
import { useRef,useState } from "react";
import { useRouter,useSearchParams } from "next/navigation";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { request } from "@/lib/api";
import { useUser } from "../AppShell";
import { stockAccess } from "@/shared/modules";
import { balances,expired,nearExpiry,summarise,views } from "@/shared/inventory";
import { kampalaToday } from "@/shared/validate";
import { TaxPage,useTaxFilters } from "./Taxes";
import { ItemCard,ImportItems,Setup } from "./Items";
import { JournalCard } from "./Journal";
import { badge,download,Filters,Grid,money,num,search,units,type InventoryData,type Save } from "./common";
import "./inventory.css";

export function Inventory() {
  const user=useUser();
  const router=useRouter();
  const params=useSearchParams();
  const taxFilters=useTaxFilters();
  const qc=useQueryClient();
  const [dirty,markDirty]=useState(false);
  const completing=useRef(false);
  useCardGuard(dirty);
  const leave=()=>{
    if (!completing.current && (mutation.isPending || (dirty && !canLeaveCard()))) return false;
    markDirty(false);
    return true;
  };
  const [q,query]=useState("");
  const [location,place]=useState("");
  const [category,group]=useState("");
  const [from,start]=useState("");
  const [to,end]=useState("");
  const [message,notice]=useState("");
  const [sort,order]=useState("Description");
  const role=stockAccess(user);
  const manager=role==="manager", operator=role==="operator" || manager;
  const requested=params.get("view")??"items";
  const allowed=(name:string)=>Object.hasOwn(views,name) && (name!=="tax" || user.modules.includes("tax"));
  const view=allowed(requested)||(requested==="newJournal" && operator)||(requested==="import" && manager)?requested:"items";
  const id=params.get("id")??"";
  const filter=params.get("filter")??"";
  const key=["inventory",user.tenantId,user.id];
  const result=useQuery({queryKey:key,queryFn:()=>request<InventoryData>("/api/inventory"),refetchOnWindowFocus:false});
  const mutation=useMutation({mutationFn:(body:Record<string,unknown>)=>request<{id:string}>("/api/inventory",{method:"POST",body:JSON.stringify(body)})});
  function open(tab:string,record="",status="") {
    if (!leave()) return;
    const drill=!!record && (tab==="items"||tab==="journals");
    if(!drill){query("");group("");place("");start("");end("");}
    notice("");mutation.reset();
    const sp=new URLSearchParams({view:tab});
    if(drill && card && tab===view && record===id && completing.current) return;
    if(drill && !card) {
      sp.set("source",view);
      if(filter) sp.set("sourceFilter",filter);
      if(id) sp.set("sourceId",id);
    }
    if(record) sp.set("id",record);
    if(status) sp.set("filter",status);
    router.push("/p/inventory?"+sp.toString());
  }
  const save:Save=(body,done)=>{
    notice("");
    mutation.mutate(body,{onSuccess:async r=>{
      await qc.invalidateQueries({queryKey:key});
      void qc.invalidateQueries({queryKey:["stock-cues"]});
      void qc.invalidateQueries({queryKey:["finance"]});
      void qc.invalidateQueries({queryKey:["sales"]});
      void qc.invalidateQueries({queryKey:["purchases"]});
      void qc.invalidateQueries({queryKey:["list","changeLog"]});
      completing.current=true;
      markDirty(false);
      try {done(r.id);} finally {completing.current=false;}
      notice(body.action==="Post"?"Journal posted. Stock and value updated.":body.action==="Draft"?"Draft saved. Stock changes only when posted.":"Changes saved.");
    },onError:()=>window.scrollTo(0,0)});
  };
  if(result.error) return <p className="iv" role="alert">{result.error.message}</p>;
  const data=result.data;
  if(!data) return <p className="iv">Loading inventory…</p>;
  const today=kampalaToday();
  const lots=balances(data.entries);
  const all=summarise(data.items,lots,today);
  const byId=new Map(all.map(i=>[i.id,i]));
  const match=(itemId:string)=>!category || byId.get(itemId)?.category===category;
  const item=byId.get(id);
  const doc=data.journals.find(j=>j.id===id);
  const card=!!id && ["items","journals"].includes(view) || view==="newJournal" || view==="import";
  const parent=view==="newJournal"?"journals":view==="import"?"items":view;
  const source=params.get("source")??"";
  const origin=allowed(source)?source as keyof typeof views:null;
  function back(){
    if(!origin) return open(parent);
    if(!leave()) return;
    const sp=new URLSearchParams({view:origin});
    if(params.get("sourceFilter")) sp.set("filter",params.get("sourceFilter")!);
    if(params.get("sourceId")) sp.set("id",params.get("sourceId")!);
    notice("");mutation.reset();
    router.push("/p/inventory?"+sp);
  }
  const liveLots=lots.filter(b=>b.balance>0);
  const alerts=liveLots.filter(b=>nearExpiry(b.expiry,today)||expired(b.expiry,today));
  const pending=data.journals.filter(j=>["Pending","Draft"].includes(j.status));
  const link=(label:string,tab:string,record:string)=><button type="button" className="iv-link" onClick={()=>open(tab,record)}>{label}</button>;
  const lines=summarise(data.items,lots.filter(b=>!location||b.location===location),today)
    .filter(i=>match(i.id) && search(q,i.no,i.barcode,i.name,i.category,i.supplier))
    .filter(i=>view==="reports"||filter==="low"?i.low:filter==="blocked"?i.blocked:filter==="out"?!i.stock:filter==="unusable"?!!i.stock&&!i.available: true)
    .sort((a,b)=>sort==="Value"?b.value-a.value:sort==="Available"?a.available-b.available:sort==="Item no."?a.no.localeCompare(b.no):a.name.localeCompare(b.name));
  const batches=liveLots.filter(b=>match(b.itemId)&&(!location||location===b.location)&&(!id || b.itemId===id))
    .filter(b=>search(q,byId.get(b.itemId)?.name,byId.get(b.itemId)?.no,b.lot,b.location,byId.get(b.itemId)?.barcode))
    .filter(b=>filter==="expiry"?alerts.includes(b):filter==="expired"?expired(b.expiry,today):filter==="tracked"?!!b.lot:true)
    .sort((a,b)=>(a.expiry||"9999").localeCompare(b.expiry||"9999"));
  const journals=data.journals.filter(j=>(!filter || (filter==="open"?pending.includes(j):j.status===filter))&&
    (!location||j.location===location||j.destination===location)&&search(q,j.no,j.kind,j.reference,j.createdBy,j.reason,...j.lines.map(l=>byId.get(l.itemId)?.name)));
  const ledger=data.entries.filter(e=>(!id||e.itemId===id)&&match(e.itemId)&&(!location||e.location===location)&&
    (!from||e.postingDate>=from)&&(!to||e.postingDate<=to)&&search(q,e.document,e.kind,e.lot,byId.get(e.itemId)?.no,byId.get(e.itemId)?.name,e.postedBy));
  const status=(i:typeof all[number])=>i.blocked?"Blocked":!i.stock?"Out of stock":!i.available?"Expired only":i.low?"Low":"In stock";
  const itemHead=["No.","Description","Category","On hand","Available","Unit","Avg. cost","Stock value","Retail price","Status"];
  const reportHead=["No.","Description","Supplier","Available","Reorder point","Target","Suggested qty","Unit","Est. cost (UGX)"];
  const lotHead=["Item","Description","Location","Lot","Expiry","Status","On hand","Unit","Value (UGX)"];
  const entryHead=["Entry","Posting date","Document","Type","Item","Description","Location","Lot","Quantity","Balance","Value (UGX)","Posted by"];
  const journalHead=["Journal","Type","From","To","Reference","Lines","Created by","Status"];
  const exported=()=>{
    if(view==="lots") download("availability",[lotHead,...batches.map(b=>[byId.get(b.itemId)!.no,byId.get(b.itemId)!.name,b.location,b.lot,b.expiry,expired(b.expiry,today)?"Expired":nearExpiry(b.expiry,today)?"Due soon":"Usable",b.balance/1000,byId.get(b.itemId)!.unit,b.valueAfter/1000])]);
    else if(view==="ledger") download("item-ledger",[entryHead,...ledger.map(e=>[e.entryNo,e.postingDate,e.document,e.kind,byId.get(e.itemId)!.no,byId.get(e.itemId)!.name,e.location,e.lot,e.quantity/1000,e.balance/1000,e.value/1000,e.postedBy])]);
    else if(view==="journals") download("journals",[journalHead,...journals.map(j=>[j.no,j.kind,j.location,j.destination,j.reference,j.lines.length,j.createdBy,j.status])]);
    else if(view==="reports") download("replenishment",[reportHead,...lines.map(i=>[i.no,i.name,i.supplier,i.available,i.reorder/1000,i.target/1000,i.suggested,i.unit,i.cost*i.suggested])]);
    else download("inventory",[[...itemHead,"Barcode","Wholesale price","Supplier"],...lines.map(i=>[i.no,i.name,i.category,i.stock,i.available,i.unit,i.stock?i.value/i.stock:0,i.value,i.price,status(i),i.barcode??"",i.wholesale,i.supplier])]);
  };
  const filters:Record<string,string[]>={items:["low","out","unusable","blocked"],lots:["expiry","expired","tracked"],journals:["open","Draft","Pending","Posted","Reversed","Cancelled"]};
  const captions:Record<string,string>={low:"At or below reorder",unusable:"Expired only",out:"Out of stock",blocked:"Blocked",expiry:"Expired or due in 30 days",expired:"Expired",tracked:"Tracked lots",open:"Open journals"};
  return <div className="iv">
    <header className="iv-header">
      <h1>Inventory</h1>
      {card?<ActionBar label="Navigation" groups={[[{key:"back",caption:origin?"Back to "+views[origin].toLowerCase():parent==="items"?"Back to items":"Back to journals",icon:<ArrowLeft20Regular/>,onClick:back}]]}/>:
        <ActionBar label="Inventory actions" groups={[
          [{key:"new",primary:true,caption:"New item",icon:<Add20Regular/>,hidden:!manager||view!=="items",onClick:()=>open("items","new")},
           {key:"journal",primary:true,caption:"New journal",icon:<Add20Regular/>,hidden:!operator||view==="setup",onClick:()=>open("newJournal")}],
          [{key:"import",menu:"Actions",caption:"Import items",icon:<ArrowUpload20Regular/>,hidden:!manager||view!=="items",onClick:()=>open("import")},
           ...Object.entries(views).filter(([v])=>v !== view && (v !== "tax" || data.tax)).map(([v,caption])=>({key:v,caption,menu:"Related" as const,onClick:()=>open(v)})),
         {key:"export",menu:"Reports",caption:"Export CSV",icon:<ArrowDownload20Regular/>,hidden:view==="tax"||view==="setup",onClick:exported},
           {key:"refresh",caption:"Refresh",icon:<ArrowClockwise20Regular/>,onClick:()=>{notice("");void result.refetch();}}]
        ]}/>}
      {dirty && <span className="lc-unsaved">Unsaved changes</span>}
    </header>
    <nav aria-label="Inventory pages">{Object.entries(views).filter(([v])=>v!=="tax" || data.tax).map(([v,label])=><button key={v} aria-pressed={parent===v} onClick={()=>open(v)}>{label}</button>)}</nav>
    {message && <div role="status">{message}</div>}
    {mutation.error && <div role="alert" ref={el=>{el?.scrollIntoView({block:"nearest"});}}>{mutation.error.message}</div>}
    <section className="iv-body" inert={mutation.isPending} onChangeCapture={e=>{
      if(e.target instanceof Element && e.target.closest("form[data-edit]")) {markDirty(true);notice("");}
    }} onClickCapture={e=>{
      if(e.target instanceof Element && e.target.closest("button[data-edit]")) {markDirty(true);notice("");}
    }}>
      {((view==="items" && id && !item && !(id==="new" && manager)) || (view==="journals" && id && !doc)) &&
        <p role="alert">Record unavailable. Go back to the list and select another record.</p>}
      {!card && view!=="tax" && view!=="setup" && <div className="iv-bar iv-search">
        <input type="search" aria-label="Search inventory" placeholder="Search or scan…" value={q} onChange={e=>query(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter" && view==="items" && lines.length===1) open("items",lines[0].id);}}/>
        <Filters key={view} active={[location,category,filter,from,to,view==="items"&&sort!=="Description"].filter(Boolean).length}>
        <select aria-label="Location filter" value={location} onChange={e=>place(e.target.value)}><option value="">All locations</option>{units(data,"Location")}</select>
        {view!=="journals" && <select aria-label="Category filter" value={category} onChange={e=>group(e.target.value)}><option value="">All categories</option>{units(data,"Category")}</select>}
        {filters[view] && <select aria-label="Status filter" value={filter} onChange={e=>router.push("/p/inventory?view="+view+"&filter="+e.target.value)}>
          <option value="">All statuses</option>{filters[view].map(v=><option key={v} value={v}>{captions[v]??v}</option>)}</select>}
        {view==="items" && <select aria-label="Sort items" value={sort} onChange={e=>order(e.target.value)}>{["Description","Item no.","Available","Value"].map(k=><option key={k}>{k}</option>)}</select>}
        {view==="ledger" && <><label>From<input type="date" value={from} onChange={e=>start(e.target.value)}/></label><label>Through<input type="date" value={to} onChange={e=>end(e.target.value)}/></label>
          {item && <button onClick={()=>open("ledger")}>{item.no} ×</button>}</>}
        </Filters>
        {(q||location||category||filter||from||to) && <button onClick={()=>open(view,id)}>Clear filters</button>}
      </div>}
      {view==="import" && manager && <ImportItems tax={!!data.tax} save={save} close={()=>open("items")}/>}
      {view==="tax" && data.tax && <TaxPage filters={taxFilters} leave={leave} data={data} config={data.tax} save={save} open={open}/>}
      {view==="setup" && <Setup data={data} manager={manager} save={save}/>}
      {view==="items" && id && (item || (manager && id==="new")) && <ItemCard key={id+item?.revision} item={item} data={data} lots={lots} manager={manager} save={save} open={open}/>}
      {((view==="journals" && doc)||(view==="newJournal" && operator)) &&
        <JournalCard key={view+id} data={data} lots={lots} doc={view==="journals"?doc:undefined} manager={manager} operator={operator} initial={id} save={save} open={open}/>}
      {view==="items" && !id && <>
        <Grid name="Inventory items" head={itemHead} empty={all.length?"No matching items.":"Create your first item, then post opening stock through an item journal."}
          rows={lines.map(i=>[link(i.no,"items",i.id),link(i.name,"items",i.id),i.category,num(i.stock),num(i.available),i.unit,
            i.stock?money(i.value/i.stock):"—",money(i.value),money(i.price),badge(status(i),i.blocked||!i.available?"red":i.low?"gold":"green")])}/>
        <p>{lines.length} items · Cost value UGX {money(lines.reduce((n,i)=>n+i.value,0))} · Retail value UGX {money(lines.reduce((n,i)=>n+i.stock*i.price,0))} · Available quantity excludes expired lots.</p>
      </>}
      {view==="reports" && <>{operator && user.modules.includes("purchases") && <Link href="/p/purchases?view=orders&id=new&reorder=1">Create purchase order from replenishment</Link>}<p>Suggested quantities replenish usable stock up to each item’s target. Estimated cost uses the default unit cost. {location && "The item thresholds are applied to this location only."}</p>
        <Grid name="Replenishment" head={reportHead} rows={lines.map(i=>[link(i.no,"items",i.id),i.name,i.supplier||"—",num(i.available),num(i.reorder/1000),num(i.target/1000),num(i.suggested),i.unit,money(i.cost*i.suggested)])}/>
        <p>Estimated cost · UGX {money(lines.reduce((n,i)=>n+i.cost*i.suggested,0))}</p></>}
      {view==="lots" && <Grid name="Stock by location" head={lotHead} rows={batches.map(b=>{
        const i=byId.get(b.itemId)!;
        return [link(i.no,"items",i.id),i.name,b.location,b.lot||"—",b.expiry||"—",expired(b.expiry,today)?badge("Expired","red"):nearExpiry(b.expiry,today)?badge("Due soon","gold"):badge("Usable","green"),num(b.balance/1000),i.unit,money(b.valueAfter/1000)];
      })}/>}
      {view==="journals" && !id && <Grid name="Item journals" head={journalHead} rows={journals.map(j=>[link(j.no,"journals",j.id),j.kind,j.location,j.destination||"—",j.reference||"—",j.lines.length,j.createdBy,badge(j.status,j.status==="Posted"?"green":j.status==="Pending"?"gold":"")])}/>}
      {view==="ledger" && <><p>Quantities are in base units. Balance shows stock after each entry for that location and lot.</p>
        <Grid name="Item ledger entries" head={entryHead} rows={ledger.map(e=>{
          const i=byId.get(e.itemId)!;
          return [e.entryNo,e.postingDate,link(e.document,"journals",e.journalId),e.kind,link(i.no,"items",i.id),i.name,e.location,e.lot||"—",num(e.quantity/1000)+" "+i.unit,num(e.balance/1000),num(e.value/1000),e.postedBy];
        })}/></>}
    </section>
  </div>;
}
