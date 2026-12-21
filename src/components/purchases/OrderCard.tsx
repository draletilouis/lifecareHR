"use client";
import {Add16Regular} from "@fluentui/react-icons";
import {useState} from "react";
import {Attachments} from "../FactBoxes";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {balances,summarise,type StockLine} from "@/shared/inventory";
import {onOrder,purchaseAmounts,remaining,type Order,dueDate} from "@/shared/purchases";
import {kampalaToday} from "@/shared/validate";
import {treatments} from "@/shared/tax";
import {codes} from "../inventory/Taxes";
import {badge,Grid,num,units,formValues} from "../inventory/common";
import {amount,billing,Totals,type Props,type Data} from "./common";
import {PaymentFields} from "./Accounts";

function Preview({lines,data,inclusive,rate=0}:{lines:StockLine[];data:Data;inclusive:boolean;rate?:number}){
  try {
    const {totals}=purchaseAmounts(lines.filter(l=>l.itemId),data.items,data.tax,inclusive,rate);
    return <Totals {...totals} taxed={!!data.tax}/>;
  } catch {return <p>Check quantities and unit costs to preview totals.</p>;}
}

function Editor({order:o,data,save,open,manager}:Props & {order?:Order}){
  const params=useSearchParams();
  const {tax,items}=data;
  const vendors=data.vendors.filter(v=>!v.blocked);
  const [vendorId,choose]=useState(o?.vendorId||params.get("vendor")||"");
  const v=vendors.find(v=>v.id===vendorId);
  const [inclusive,setInclusive]=useState(o?.tax?.inclusive??tax?.inclusive??true);
  const incoming=onOrder(data.orders,data.invoices,data.journals,items);
  const inventory=summarise(items,balances(data.entries),kampalaToday()).map(i=>{
    const due=incoming.get(i.id)??0;
    return {...i,due:due/1000,suggested:Math.max(0,Math.round(i.suggested*1000)-due)/1000};
  });
  const blank=(itemId="",quantity=1):StockLine=>{
    const item=items.find(i=>i.id===itemId);
    return {itemId,quantity,cost:item?.cost??0,unit:item?.unit??"",lot:"",expiry:"",
      taxCode:item?.taxCode||tax?.defaultCode,recoverable:tax?.recoverable};
  };
  const [lines,set]=useState(()=>{
    if(o) return o.lines;
    const proposed=params.get("reorder")?inventory.filter(i=>i.low&&i.suggested>0).map(i=>blank(i.id,i.suggested)):[];
    return proposed.length?proposed:[blank()];
  });
  const patch=(i:number,change:Partial<StockLine>)=>set(lines.map((l,n)=>i===n?{...l,...change}:l));
  if(!vendors.length) return <><h2>Choose a vendor first</h2><p>Add or unblock a vendor before creating a purchase.</p>
    {manager?<button className="iv-primary" onClick={()=>open("vendors","new")}>New vendor</button>:<p>Ask an inventory manager to add a vendor.</p>}</>;
  return <div className="iv-card">
    <form onSubmit={e=>{
      e.preventDefault();
      const f=formValues(e.currentTarget);
      save({...f,action:"Save",id:o?.id,revision:o?.revision,vendorId,quote:f.type==="Quote",lines,inclusive,taxRevision:tax?.revision},id=>open("orders",id));
    }}>
      <div className="iv-bar iv-save"><h2>{o?"Edit "+o.no:"New purchase order"}</h2>
        <button className="iv-primary">Save draft</button></div>
      <fieldset><legend>General</legend>
        <label>Vendor<select required value={vendorId} onChange={e=>choose(e.target.value)}>
          <option value="">Select a vendor</option>{vendors.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        <label>Document type<select name="type" defaultValue={o?.status==="Quote"?"Quote":"Order"}><option>Order</option><option>Quote</option></select></label>
        <label>Location<select name="location" defaultValue={o?.location??"MAIN"}>{units(data,"Location")}</select></label>
        <label>Expected receipt<input type="date" name="expected" defaultValue={o?.expected}/></label>
        <label>Vendor reference<input name="reference" maxLength={100} defaultValue={o?.reference}/></label>
        {tax&&<label className="iv-check"><input type="checkbox" checked={inclusive} onChange={e=>setInclusive(e.target.checked)}/>Prices include VAT</label>}
      </fieldset>
      {params.get("reorder")&&!inventory.some(i=>i.low&&i.suggested>0)&&<p role="status">No additional stock suggested after open orders. You can still enter items manually.</p>}
      <div className="iv-bar"><h3>Lines</h3>
        <button type="button" data-edit disabled={lines.length>=200} onClick={()=>set([...lines,blank()])}><Add16Regular aria-hidden/> Add line</button></div>
      <p>Enter the cost per base unit in UGX. {params.get("reorder")?"Suggestions cover all locations and deduct quantities already on order. Keep only this vendor’s items.":""}</p>
      {lines.map((l,i)=>{
        const item=inventory.find(it=>it.id===l.itemId);
        return <div className="po-line" key={i}>
          <div className="iv-bar"><strong>Line {i+1}</strong>
            {item&&<small>{num(item.available)} {item.unit} available · {num(item.due)} on order · {num(item.suggested)} suggested {item.supplier&&" · "+item.supplier}</small>}
            <button data-edit type="button" className="lc-remove" disabled={lines.length===1} onClick={()=>set(lines.filter((_,n)=>i!==n))}>Remove line</button></div>
          <div className="iv-fields">
            <label>Item<select required value={l.itemId} onChange={e=>patch(i,blank(e.target.value))}>
              <option value="">Select an item</option>{items.filter(it=>!it.blocked).map(it=><option key={it.id} value={it.id}>{it.no} · {it.name}</option>)}</select></label>
            <label>Unit<select required value={l.unit} onChange={e=>patch(i,{unit:e.target.value})}>
              <option>{item?.unit}</option>{item?.pack&&<option value={item.pack}>{item.pack} × {item.factor}</option>}</select></label>
            <label>Quantity<input type="number" required min=".001" step=".001" value={Number.isFinite(l.quantity)?l.quantity:""} onChange={e=>patch(i,{quantity:e.target.valueAsNumber})}/></label>
            <label>Unit cost (UGX)<input type="number" min="0" required value={Number.isFinite(l.cost)?l.cost:""} onChange={e=>patch(i,{cost:e.target.valueAsNumber})}/></label>
            {tax&&<><label>VAT treatment<select value={l.taxCode||tax.defaultCode} onChange={e=>patch(i,{taxCode:e.target.value})}>{codes(tax)}</select></label>
              {tax.registered&&(l.taxCode||tax.defaultCode)==="VAT-STD"&&<label className="iv-check"><input type="checkbox" checked={l.recoverable??tax.recoverable} onChange={e=>patch(i,{recoverable:e.target.checked})}/>Recover input VAT</label>}</>}
          </div>
        </div>;
      })}
      <Preview lines={lines} data={data} inclusive={inclusive}/>
      <details className="iv-tab"><summary>Delivery instructions & notes</summary>
        <label>Notes<textarea name="notes" maxLength={1000} defaultValue={o?.notes} rows={3}/></label></details>
    </form>
    <aside><h3>{v?.name||"Vendor details"}</h3>
      {v?<><p>{v.contact} {v.phone}</p><p>{v.terms} days to pay</p>
        <p>Outstanding · UGX {amount(data.invoices.filter(i=>i.vendorId===v.id).reduce((s,i)=>s+billing(data,i).balance,0))}</p></>:<p>Select a vendor to see terms and outstanding invoices.</p>}
      <h3>Next steps</h3><p>Save for review. A manager releases the order and records deliveries when they arrive.</p>
      <Link href="/p/inventory" target="_blank">Open inventory</Link>
    </aside>
  </div>;
}

function Receive({data,order:o,save,open}:Props & {order:Order}){
  const {tax}=data;
  const vendor=data.vendors.find(v=>v.id===o.vendorId)!;
  const left=remaining(o,data.invoices,data.journals);
  const [lines,set]=useState(()=>left.map(l=>({...l,taxCode:l.taxCode||"VAT-NONE"})));
  const [paid,pay]=useState(false);
  const [withhold,apply]=useState(false);
  const [rate,change]=useState(String(tax?.withholdingRate??0));
  const patch=(i:number,values:Partial<StockLine>)=>set(lines.map((l,n)=>n===i?{...l,...values}:l));
  const wht=paid&&withhold;
  return <form onSubmit={e=>{
    e.preventDefault();
    if(!window.confirm("Post this invoice for "+vendor.name+" and receive the entered quantities into "+o.location+"?")) return;
    save({...formValues(e.currentTarget),action:"Receive",id:o.id,revision:o.revision,lines,taxRevision:tax?.revision,
      paid,withhold:wht,withholdingRate:Number(rate)},id=>open("invoices",id));
  }}>
    <div className="iv-bar iv-save"><h2>Receive &amp; invoice · {o.no}</h2>
      <button className="iv-primary">Post receipt &amp; invoice</button></div>
    <p>{vendor.name} · {o.location} · {paid?"Paid on receipt":"Due "+dueDate(kampalaToday(),vendor.terms)}</p>
    <fieldset><legend>Vendor invoice</legend>
      <label>Invoice number<input name="reference" required maxLength={100}/></label>
      <label className="iv-check"><input type="checkbox" checked={paid} onChange={e=>pay(e.target.checked)}/>Paid in full at receipt</label>
      {paid&&<PaymentFields/>}
      {paid&&tax&&<label className="iv-check"><input type="checkbox" checked={withhold} onChange={e=>apply(e.target.checked)}/>Apply withholding</label>}
      {wht&&<><label>Withholding (%)<input required min=".01" max="100" type="number" step=".01" value={rate} onChange={e=>change(e.target.value)}/></label>
        <label>Certificate reference<input name="certificate" maxLength={100}/></label></>}
    </fieldset>
    <h3>Quantities to receive</h3><p>Enter zero for items arriving later. Posting updates inventory and records the invoice together.</p>
    {lines.map((l,i)=>{
      if(!left[i].quantity) return null;
      const item=data.items.find(it=>it.id===l.itemId)!;
      return <div key={i} className="po-line iv-fields">
        <div><strong>{item.name}</strong><p>{num(left[i].quantity)} {l.unit} remaining · UGX {num(l.cost)} / {item.unit}</p></div>
        <label>Qty. to receive<input required type="number" min="0" max={left[i].quantity} step=".001" value={Number.isFinite(l.quantity)?l.quantity:""} onChange={e=>patch(i,{quantity:e.target.valueAsNumber})}/></label>
        {item.tracked&&l.quantity>0&&<>
          <label>Lot no.<input required maxLength={64} value={l.lot} onChange={e=>patch(i,{lot:e.target.value})}/></label>
          <label>Expiry date<input type="date" required value={l.expiry} onChange={e=>patch(i,{expiry:e.target.value})}/></label>
        </>}
      </div>;
    })}
    {tax&&o.tax?.revision!==tax.revision&&<p role="alert">Tax setup changed since this order was prepared. Review the current totals before posting.</p>}
    <Preview data={data} lines={lines} inclusive={o.tax?.inclusive??true} rate={wht?Number(rate):0}/>
  </form>;
}

export function OrderCard(props:Props & {order?:Order}){
  const {order:o,data,manager,write,save,open}=props;
  const [mode,set]=useState("");
  if(!o||mode==="Edit") return <>{o&&<button className="iv-link" onClick={()=>{if(props.discard())set("");}}>Back to order</button>}<Editor {...props}/></>;
  if(mode==="Receive") return <><button className="iv-link" onClick={()=>{if(props.discard())set("");}}>Back to order</button><Receive {...props} order={o}/></>;
  const editable=["Draft","Quote"].includes(o.status);
  const stale=(o.tax?.revision??null)!==(data.tax?.revision??null);
  const incoming=["Partial","Released"].includes(o.status);
  const left=remaining(o,data.invoices,data.journals);
  const bills=data.invoices.filter(i=>i.orderId===o.id);
  const run=(action:string,reason="")=>save({id:o.id,revision:o.revision,action,reason,taxRevision:data.tax?.revision},()=>set(""));
  return <>
    <div className="iv-bar">
      <h2>{o.status==="Quote"?"Vendor quote":"Purchase order"} · {o.no} {badge(o.status,incoming?"gold":o.status==="Received"?"green":"")}</h2>
      {write&&!mode&&editable&&<button onClick={()=>set("Edit")}>Edit</button>}
      <button onClick={()=>window.print()}>Print</button>
      {manager&&!mode&&o.status==="Released"&&<button onClick={()=>run("Reopen")}>Reopen</button>}
      {manager&&(editable||incoming)&&!mode&&<button onClick={()=>set("Close")}>{o.status==="Partial"?"Close remainder":"Cancel order"}</button>}
      {manager&&!mode&&editable&&!stale&&<button className="iv-primary" onClick={()=>run("Release")}>{o.status==="Quote"?"Convert & release":"Release"}</button>}
      {manager&&!mode&&incoming&&<button className="iv-primary" onClick={()=>set("Receive")}>Receive &amp; invoice</button>}
    </div>
    {mode==="Close"&&<form className="iv-confirm" onSubmit={e=>{e.preventDefault();run("Close",String(formValues(e.currentTarget).reason));}}>
      <div className="iv-bar"><label>Reason<input name="reason" required maxLength={250}/></label><button>Confirm cancellation</button>
      <button type="button" onClick={()=>{if(props.discard())set("");}}>Back</button></div></form>}
    <p><button className="iv-link" onClick={()=>open("vendors",o.vendorId)}>{o.vendor}</button> · {o.location} · Expected {o.expected||"date not set"} · {o.reference||"No vendor reference"}</p>
    <p>Prepared by {o.createdBy} {o.tax&&(o.tax.inclusive?" · VAT included":" · VAT added")}</p>
    {o.notes&&<p>{o.notes}</p>}
    <Grid name="Order lines" head={["Item","Unit","Ordered","Received","Remaining","Cost / base unit",...(o.tax?["Treatment","VAT"]:[]),"Gross"]}
      rows={o.lines.map((l,n)=>{
        const item=data.items.find(i=>i.id===l.itemId)!;
        const tax=o.tax?.lines[n];
        return [item.name,l.unit,num(l.quantity),num(l.quantity-left[n].quantity),num(left[n].quantity),num(l.cost),
          ...(tax?[treatments[tax.code],amount(tax.vat)]:[]),tax?amount(tax.gross):num(l.quantity*l.cost*(item.unit===l.unit?1:item.factor))];
      })}/>
    {o.tax?<Totals {...o.tax.totals} taxed/>:<p>Total · UGX {amount(o.gross)}</p>}
    {editable&&stale&&<p role="alert">Tax setup changed. Choose Edit, review your VAT settings and save again before release.</p>}
    {editable&&<p>Release approves this document for receiving. Stock changes only when a delivery is posted.</p>}
    <div className="po-files"><Attachments table={{id:"purchases",keyField:"no",caption:"Purchase order",fields:[]}} row={{id:o.id}} editable={write&&!!editable}/></div>
    {!!bills.length&&<><h3>Posted invoices</h3>
      <Grid name="Order invoices" head={["Invoice","Posted","Total (UGX)","Status"]} rows={bills.map(i=>[
        <button key={i.id} className="iv-link" onClick={()=>open("invoices",i.id)}>{i.reference}</button>,i.posted,amount(i.gross),billing(data,i).state])}/></>}
  </>;
}
