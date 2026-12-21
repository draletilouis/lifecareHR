"use client";
import {Add16Regular} from "@fluentui/react-icons";
import {canFinance} from "@/shared/modules";
import Link from "next/link";
import { codes, Preview, Snapshot } from "./Taxes";
import { useState } from "react";
import { kampalaToday } from "@/shared/validate";
import { expired,autoLot, inbound, kinds, type Balance, type Journal, type StockLine } from "@/shared/inventory";
import { useUser } from "../AppShell";
import { Attachments } from "../FactBoxes";
import { badge, formValues, Grid, itemNo, money, num, units, type InventoryData, type Save } from "./common";

interface Props {
  data:InventoryData;
  lots:Balance[];
  doc?:Journal;
  manager:boolean;
  save:Save;
  open:(view:string,id?:string)=>void;
  initial?:string;
}

function Editor({data,lots,doc,save,open,initial}:Props) {
  const [kind,type] = useState(doc?.kind??"Receipt");
  const [location,place] = useState(doc?.location??"MAIN");
  const today=kampalaToday();
  const config=kind==="Receipt"?data.tax:null;
  const [inclusive,setInclusive]=useState(doc?.tax?.inclusive??data.tax?.inclusive??true);
  const [withhold,setWithhold]=useState(!!doc?.tax?.withholdingRate);
  const [rate,setRate]=useState(String(doc?.tax?.withholdingRate||data.tax?.withholdingRate||0));
  const blank = (itemId=""):StockLine=>{
    const item = data.items.find(i=>i.id===itemId);
    return {itemId,quantity:1,unit:item?.unit??"",lot:"",expiry:"",cost:item?.cost??0,taxCode:item?.taxCode||data.tax?.defaultCode,recoverable:data.tax?.recoverable};
  };
  const [lines,change] = useState(doc?.lines??[blank(initial)]);
  const patch = (i:number,v:Partial<StockLine>)=>change(lines.map((line,n)=>n===i?{...line,...v}:line));
  const costed = inbound(kind) || kind==="Count";
  const items = data.items.filter(i=>!i.blocked);
  const find = (line:StockLine)=>lots.find(b=>b.itemId===line.itemId && b.location===location && b.lot===line.lot.toUpperCase().trim());
  const [scan,setScan] = useState("");
  const [problem,setProblem] = useState("");
  function addByCode() {
    const key=scan.trim().toUpperCase();
    const item=items.find(i=>i.no===key||i.barcode?.toUpperCase()===key);
    if (!item) {setProblem("No active item matches that SKU or barcode.");return;}
    const existing=lines.findIndex(l=>l.itemId===item.id && !l.lot && l.unit===item.unit);
    const empty=lines.findIndex(l=>!l.itemId);
    if (existing>=0) patch(existing,{quantity:lines[existing].quantity+1});
    else if (empty>=0) patch(empty,blank(item.id));
    else change([...lines,blank(item.id)]);
    setScan("");setProblem("");
  }
  return <form data-edit onSubmit={e=>{
    e.preventDefault();
    const body = {...formValues(e.currentTarget),kind,location,id:doc?.id,revision:doc?.revision,action:"Draft",
      ...(config?{taxRevision:config.revision,inclusive,withhold,paid:withhold,withholdingRate:Number(rate)}:{}),
      lines:lines.map(l=>({...l,expected:find(l)?.entryNo??0}))};
    save(body,id=>open("journals",id));
  }}>
    <div className="iv-bar iv-save"><h2>{doc?"Edit "+doc.no:"New item journal"}</h2>
      <button className="iv-primary">Save draft</button></div>
    <fieldset>
      <legend>General</legend>
      <label>Journal type<select value={kind} onChange={e=>type(e.target.value)}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
      <label>Location<select value={location} onChange={e=>place(e.target.value)}>{units(data,"Location")}</select></label>
      {kind==="Transfer" && <label>Transfer to<select name="destination" required defaultValue={doc?.destination??""}>
        <option value="">Select destination</option>{units(data,"Location")}</select></label>}
      <label>External reference<input name="reference" required={!!config && (withhold || lines.some(l=>config.registered && (l.recoverable??config.recoverable) && (l.taxCode||items.find(i=>i.id===l.itemId)?.taxCode||config.defaultCode)==="VAT-STD"))} maxLength={100} defaultValue={doc?.reference} placeholder={config?"Supplier invoice no.":"Delivery note or request"}/></label>
      <label>Reason<input required name="reason" defaultValue={doc?.reason} maxLength={250}/></label>
    </fieldset>
    {data.tax && <details className="iv-tab" hidden={!config}>
      <summary>Supplier &amp; tax <small>{inclusive?"VAT included":"VAT added"}{withhold?" · Withholding "+rate+"%":""}</small></summary>
      <fieldset disabled={!config}>
      <label>Supplier<input name="supplier" required={withhold} maxLength={100} defaultValue={doc?.tax?.supplier}/></label>
      <label>Supplier TIN<input name="supplierTin" maxLength={100} defaultValue={doc?.tax?.supplierTin}/></label>
      <label className="iv-check"><input type="checkbox" checked={inclusive} onChange={e=>setInclusive(e.target.checked)}/>Unit costs include VAT</label>
      <label className="iv-check"><input type="checkbox" checked={withhold} onChange={e=>setWithhold(e.target.checked)}/>Paid in full at receipt · apply withholding</label>
      {withhold && <>
        <label>Withholding on net (%)<input type="number" min=".01" max="100" step=".01" required value={rate} onChange={e=>setRate(e.target.value)}/></label>
        <label>Certificate reference<input name="certificate" maxLength={100} defaultValue={doc?.tax?.certificate}/></label>
      </>}
    </fieldset></details>}
    <div className="iv-bar"><h3>Lines</h3>
      <input placeholder="Scan barcode or type SKU" aria-label="Scan barcode or type SKU" value={scan} onChange={e=>setScan(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();addByCode();}}}/>
      <button type="button" data-edit onClick={addByCode}>Add by code</button>
      <button type="button" data-edit onClick={()=>change([...lines,blank()])}><Add16Regular aria-hidden/> Add line</button>
    </div>
    {problem && <p role="alert">{problem}</p>}
    <p>{kind==="Count"?"Enter the actual count, including zero. Saving a draft records the current ledger position.":
      autoLot(kind)?"Leave the lot blank to take the earliest unexpired stock first. Transfers post both locations together.":
      costed?"Enter cost per base unit, even when receiving packs.":"Use the exact lot number for tracked stock. The ledger supplies the cost."}</p>
    <div className="iv-lines">
    {lines.map((line,i)=>{
      const item = items.find(it=>it.id===line.itemId);
      const choices=lots.filter(b=>b.itemId===line.itemId && b.location===location && b.balance>0 &&
        (!autoLot(kind) || !expired(b.expiry,today)));
      const qty=line.quantity*(line.unit===item?.pack?item.factor:1);
      const selected=find(line);
      const available=line.lot?(autoLot(kind) && selected && expired(selected.expiry,today)?0:selected?.balance??0):choices.reduce((n,b)=>n+b.balance,0);
      return <div key={i} className="iv-line">
        <div className="iv-bar"><strong>Line {i+1}</strong>
          {item && <small>{num(available/1000)} {item.unit} {autoLot(kind)?"available":"on hand"}
            {Number.isFinite(qty) && <> · {num(qty)} {item.unit} entered
            {kind==="Count"?" · Difference "+num(qty-available/1000):costed && Number.isFinite(line.cost)?" · UGX "+num(qty*line.cost):""}</>}
            {autoLot(kind) && Math.round(qty*1000)>available && <strong className="iv-short"> · Short by {num(qty-available/1000)} {item.unit}</strong>}</small>}
          <button className="lc-remove" data-edit disabled={lines.length===1} type="button" onClick={()=>change(lines.filter((_,n)=>n!==i))}>Remove line</button></div>
        <div className="iv-fields">
          <label>Item<select required value={line.itemId} onChange={e=>patch(i,blank(e.target.value))}>
            <option value="">Choose an item</option>{items.map(it=><option key={it.id} value={it.id}>{it.no} · {it.name}</option>)}</select></label>
          <label>Unit<select required value={line.unit} onChange={e=>patch(i,{unit:e.target.value})}>
            <option>{item?.unit}</option>{item?.pack && <option value={item.pack}>{item.pack} × {item.factor}</option>}</select></label>
          <label>{kind==="Count"?"Counted quantity":"Quantity"}<input type="number" min={kind==="Count"?0:0.001} step=".001" required
            value={Number.isNaN(line.quantity)?"":line.quantity} onChange={e=>patch(i,{quantity:e.target.valueAsNumber})}/></label>
          {costed && <label>Unit cost (UGX)<input type="number" min="0" required value={Number.isNaN(line.cost)?"":line.cost}
            onChange={e=>patch(i,{cost:e.target.valueAsNumber})}/></label>}
          {config && <>
            <label className="iv-treatment">VAT treatment<select value={line.taxCode||item?.taxCode||config.defaultCode} onChange={e=>patch(i,{taxCode:e.target.value})}>{codes(config)}</select></label>
            {config.registered && (line.taxCode||item?.taxCode||config.defaultCode)==="VAT-STD" &&
              <label className="iv-check"><input type="checkbox" checked={line.recoverable??config.recoverable} onChange={e=>patch(i,{recoverable:e.target.checked})}/>Recover input VAT</label>}
          </>}
          {item?.tracked && <>
            <label>Lot no.<input required={!autoLot(kind)} list={"lots-"+i} value={line.lot} maxLength={64}
              placeholder={autoLot(kind)?"Automatic":""} onChange={e=>{
                const lot=e.target.value;
                patch(i,{lot,expiry:lots.find(b=>b.itemId===item.id && b.lot===lot.toUpperCase())?.expiry??""});
              }}/></label>
            <datalist id={"lots-"+i}>{choices.map(b=><option key={b.lot} value={b.lot}>{b.expiry} · {b.balance/1000}</option>)}</datalist>
            {costed && <label>Expiry date<input type="date" required={inbound(kind)} value={line.expiry} onChange={e=>patch(i,{expiry:e.target.value})}/></label>}
          </>}
        </div>
      </div>;
    })}
    </div>
    {config && <Preview data={data} lines={lines} inclusive={inclusive} rate={withhold?Number(rate):0}/>}
  </form>;
}

export function JournalCard(props:Props & {operator:boolean}) {
  const {data,doc,manager,operator,save,open} = props;
  const user=useUser();
  const [editing,edit]=useState(false);
  const [action,setAction]=useState("");
  if (!doc || editing) return <Editor {...props} save={(body,cb)=>save(body,id=>{edit(false);cb(id);})}/>;
  const mine=doc.creator===user.id;
  const editable=doc.status==="Draft" && (manager || (mine && operator));
  const buttons:string[]=[];
  const stale=doc.kind==="Receipt" && (data.tax?.revision??null)!==(doc.tax?.revision??null);
  if (editable && !stale) buttons.push("Submit","Cancel");
  if (editable && stale) buttons.push("Cancel");
  if (manager && !stale && (doc.status==="Draft" || (doc.status==="Pending" && !mine))) buttons.unshift("Post");
  if (manager && doc.status==="Pending") buttons.push("Return");
  const invoice=data.purchases[doc.id];
  const sale=data.salesByJournal[doc.id];
  if (manager && !invoice && !sale && doc.status==="Posted") buttons.push("Reverse");
  const entries=data.entries.filter(e=>e.journalId===doc.id);
  return <>
    <div className="iv-bar"><h2>{doc.no} · {doc.kind} {badge(doc.status)}</h2>
      {editable && <button onClick={()=>edit(true)}>Edit lines</button>}
      {buttons.map(b=><button key={b} className={b==="Post"?"iv-primary":""} onClick={()=>setAction(b)}>{b}</button>)}
    </div>
    {entries.length>0&&doc.kind!=="Transfer"&&canFinance(user)&&<p><Link href={"/p/finance?view=ledger&journal="+doc.id}>G/L entries</Link></p>}
    {sale && <p>{sale==="disabled"?"This issue is managed through Sales.":<Link href={"/p/sales?view=invoices&id="+sale}>Open sales invoice</Link>}</p>}
    {invoice && <p>{invoice==="disabled"?"This receipt is managed through Purchases.":<Link href={"/p/purchases?view=invoices&id="+invoice}>Open purchase invoice</Link>}</p>}
    <p><strong>{doc.location}{doc.destination && " → "+doc.destination}</strong> · {doc.reason} · {doc.reference || "No external reference"}</p>
    <p>Created by {doc.createdBy} · {new Date(doc.createdAt).toLocaleString("en-GB")}
      {doc.processedBy && " · Last action by "+doc.processedBy} {doc.comment}</p>
    {action && <form className="iv-confirm" onSubmit={e=>{
      e.preventDefault();save({...formValues(e.currentTarget),action,id:doc.id,revision:doc.revision},()=>setAction(""));
    }}>
      <strong>{action} {doc.no}?</strong>
      <p>{action==="Submit"?"A manager other than the requester must approve a submitted journal.":action==="Reverse"?
        "Create opposite ledger entries. Later movements on these lots must be corrected first.":action==="Post"?
        "This updates stock and locks the journal. Any correction will need a separate entry.":"Record a reason for the change."}</p>
      <div className="iv-bar"><input name="comment" placeholder="Comment or reason" maxLength={250} required={["Cancel","Return","Reverse"].includes(action)}/>
        <button className="iv-primary">Confirm {action.toLowerCase()}</button>
        <button type="button" onClick={()=>setAction("")}>Back</button></div>
    </form>}
    <Grid name="Journal lines" head={["Item","Description","Quantity","Unit","Lot","Expiry","Cost / base unit"]} rows={doc.lines.map(l=>{
      const item=data.items.find(i=>i.id===l.itemId);
      return [item?.no,item?.name,num(l.quantity),l.unit,l.lot||(item?.tracked?"Automatic":"—"),l.expiry||"—",
        inbound(doc.kind)||doc.kind==="Count"?money(l.cost):"Ledger"];
    })}/>
    {doc.tax && <Snapshot tax={doc.tax}/>}
    {stale && ["Pending","Draft"].includes(doc.status) &&
      <p role="alert">Tax setup changed. {doc.status==="Pending"?"Return this journal to draft for review.":"Choose Edit lines, review the tax and save again."}</p>}
    {entries.length>0 && <><h3>Posted entries</h3>
      <Grid name="Posted entries" head={["Date","Type","Item","Location","Lot","Change","Value (UGX)","Posted by"]}
        rows={entries.map(e=>[e.postingDate,e.kind,itemNo(data.items,e.itemId),e.location,e.lot,num(e.quantity/1000),num(e.value/1000),e.postedBy])}/></>}
    <Attachments key={doc.id+doc.status} table={{id:"stockJournal",caption:"Journal",keyField:"no",fields:[]}} row={{id:doc.id}} editable={editable}/>
  </>;
}
