"use client";
import {Add16Regular} from "@fluentui/react-icons";
import {useState} from "react";
import {useSearchParams} from "next/navigation";
import {balances,expired} from "@/shared/inventory";
import {balance,discountCheck,discountPercent,saleAmounts,type Sale,type SaleLine} from "@/shared/sales";
import {kampalaToday} from "@/shared/validate";
import {num,units,formValues} from "../inventory/common";
import {codes} from "../inventory/Taxes";
import {amount,type Props} from "./common";

export function Editor({data,doc,save,open,manager}:Props&{doc?:Sale}){
  const offered=data.services.filter(s=>!s.blocked);
  const params=useSearchParams();
  const {tax}=data;
  const items=data.items.filter(i=>!i.blocked);
  const clients=data.clients.filter(c=>!c.blocked);
  const [customerId,customer]=useState(doc?.customerId??params.get("customer")??"");
  const client=clients.find(c=>c.id===customerId);
  const [wholesale,priceList]=useState(!!client?.wholesale);
  const [location,place]=useState(doc?.location??"MAIN");
  const [inclusive,include]=useState(doc?.tax?.inclusive??tax?.salesInclusive??true);
  const [quote,setQuote]=useState(doc?.status==="Quote");
  const lots=balances(data.entries).filter(b=>b.location===location&&b.balance>0&&!expired(b.expiry,kampalaToday()));
  const blank=(id=""):SaleLine=>{
    const item=items.find(i=>i.id===id);
    return {itemId:id,name:item?.name??"",no:item?.no??"",quantity:1,unit:item?.unit??"",factor:1,lot:"",discount:0,
      price:item?(wholesale&&item.wholesale?item.wholesale:item.price):0,taxCode:item?.taxCode||tax?.defaultCode};
  };
  const service=(id=""):SaleLine=>{
    const svc=offered.find(s=>s.id===id);
    return {itemId:id,name:svc?.name??"",no:svc?.no??"",quantity:1,unit:"Service",factor:1,lot:"",discount:0,service:true,
      price:svc?.price??0,taxCode:svc?.taxCode||tax?.defaultCode};
  };
  const [lines,set]=useState<SaleLine[]>(()=>doc?.lines.map(l=>({...l,taxCode:l.taxCode??(l.service?service(l.itemId):blank(l.itemId)).taxCode}))??[blank()]);
  const patch=(i:number,delta:Partial<SaleLine>)=>set(lines.map((l,n)=>i===n?{...l,...delta}:l));
  const [scan,code]=useState(""),[warning,warn]=useState("");
  function scanItem(){
    const key=scan.trim().toUpperCase();
    const item=items.find(it=>it.no===key||it.barcode?.toUpperCase()===key);
    if(!item){warn("No active item matches that code.");return;}
    const found=lines.findIndex(l=>l.itemId===item.id),empty=lines.findIndex(l=>!l.itemId);
    if(found>=0) patch(found,{quantity:lines[found].quantity+1});
    else if(empty>=0) patch(empty,blank(item.id));
    else if(lines.length<200) set([...lines,blank(item.id)]);
    else {warn("Maximum 200 lines.");return;}
    code("");warn("");
  }
  function changePriceList(useWholesale:boolean){
    if(useWholesale===wholesale) return;
    priceList(useWholesale);
    if(lines.some(l=>l.itemId)&&window.confirm("Apply the new price list to existing lines? Cancel keeps the prices already entered.")){
      set(lines.map(l=>{
        const it=items.find(i=>i.id===l.itemId);
        return it&&!l.service?{...l,price:useWholesale&&it.wholesale?it.wholesale:it.price}:l;
      }));
    }
  }
  let totals;
  try {totals=saleAmounts(lines,tax,inclusive).totals;} catch {totals=null;}
  const limit=discountCheck(lines.filter(l=>l.price>0),data.config);
  const [reason,explain]=useState(doc?.override??"");
  const debt=data.documents.filter(s=>s.customerId===customerId).reduce((n,s)=>n+balance(s),0);
  return <form onSubmit={e=>{
    e.preventDefault();
    save({...formValues(e.currentTarget),action:"Save",id:doc?.id,revision:doc?.revision,
      customerId,location,quote,lines,inclusive,taxRevision:tax?.revision,overrideReason:limit.needsOverride?reason:""},id=>open("orders",id));
  }}>
    <div className="iv-bar iv-save"><h2>{doc?"Edit "+doc.no:quote?"New sales quote":"New sale"}</h2>
      <button className="iv-primary">{quote?"Save quote":"Save draft"}</button></div>
    <details open className="iv-tab"><summary>General</summary><fieldset aria-label="General">
      <label>Customer<select value={customerId} onChange={e=>{
        customer(e.target.value);changePriceList(!!clients.find(c=>c.id===e.target.value)?.wholesale);
      }}><option value="">Walk-in</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Location<select value={location} onChange={e=>{place(e.target.value);set(lines.map(l=>({...l,lot:""})));}}>{units(data,"Location")}</select></label>
      <label>Price list<select value={wholesale?"Wholesale":"Retail"} onChange={e=>changePriceList(e.target.value==="Wholesale")}><option>Retail</option><option>Wholesale</option></select></label>
      <label>Document type<select value={quote?"Quote":"Order"} onChange={e=>setQuote(e.target.value==="Quote")}><option>Order</option><option>Quote</option></select></label>
      {tax?.registered&&<label className="iv-check"><input type="checkbox" checked={inclusive} onChange={e=>include(e.target.checked)}/>Prices include VAT</label>}
    </fieldset></details>
    {client&&<p>Outstanding UGX {amount(debt)} · Credit available UGX {amount(Math.max(0,client.creditLimit-debt))} · {client.terms} days to pay</p>}
    <details open className="iv-tab sl-lines"><summary>Lines · {lines.length}</summary>
    <div className="iv-bar">
      <input placeholder="Scan barcode or enter SKU" aria-label="Scan barcode or enter SKU" value={scan} onChange={e=>code(e.target.value)}
        onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();scanItem();}}}/>
      <button type="button" data-edit onClick={scanItem}>Add by code</button>
      <button type="button" data-edit disabled={lines.length>=200} onClick={()=>set([...lines,blank()])}><Add16Regular aria-hidden/> Add line</button>
      {offered.length>0&&<button type="button" data-edit disabled={lines.length>=200} onClick={()=>set([...lines,service()])}><Add16Regular aria-hidden/> Add service</button>}
    </div>
    {warning&&<p role="alert">{warning}</p>}
    <small>Prices and discounts are per base unit in UGX.{wholesale?" Retail applies where no wholesale price is set.":""}</small>
    <div className="iv-lines">{lines.map((l,n)=>{
      if(l.service) return <div className="iv-line" key={n}>
        <div className="iv-bar"><strong>Line {n+1} · Service</strong><small>No stock movement</small>
          <button className="lc-remove" data-edit type="button" disabled={lines.length===1} onClick={()=>set(lines.filter((_,i)=>i!==n))}>Remove line</button></div>
        <div className="iv-fields">
          <label>Service<select required value={l.itemId} onChange={e=>patch(n,service(e.target.value))}>
            <option value="">Choose a service</option>{offered.map(s=><option key={s.id} value={s.id} disabled={lines.some((row,i)=>i!==n&&row.service&&row.itemId===s.id)}>{s.no} · {s.name}</option>)}</select></label>
          <label>Quantity<input type="number" min=".001" step=".001" required value={Number.isFinite(l.quantity)?l.quantity:""} onChange={e=>patch(n,{quantity:e.target.valueAsNumber})}/></label>
          <label>Unit price<input type="number" min="1" required value={Number.isFinite(l.price)?l.price:""} onChange={e=>patch(n,{price:e.target.valueAsNumber})}/></label>
          <label>Discount per unit{l.price>0&&l.discount>0?" · "+Math.round(discountPercent(l)*10)/10+"%":""}<input type="number" min="0" max={l.price||0} required value={Number.isFinite(l.discount)?l.discount:""} onChange={e=>patch(n,{discount:e.target.valueAsNumber})}/></label>
          {tax?.registered&&<label className="iv-treatment">VAT treatment<select value={l.taxCode||tax.defaultCode} onChange={e=>patch(n,{taxCode:e.target.value})}>{codes(tax)}</select></label>}
        </div>
      </div>;
      const item=items.find(it=>it.id===l.itemId);
      const choices=lots.filter(b=>b.itemId===l.itemId);
      const available=choices.filter(b=>!l.lot||l.lot===b.lot).reduce((s,b)=>s+b.balance,0)/1000;
      const qty=l.quantity*l.factor;
      return <div className="iv-line" key={n}>
        <div className="iv-bar"><strong>Line {n+1}</strong>
          {item&&<small>{num(available)} {item.unit} available {qty>available&&<strong className="iv-short"> · Short by {num(qty-available)} {item.unit}</strong>}</small>}
          <button className="lc-remove" data-edit type="button" disabled={lines.length===1} onClick={()=>set(lines.filter((_,i)=>i!==n))}>Remove line</button></div>
        <div className="iv-fields">
          <label>Item<select required value={l.itemId} onChange={e=>patch(n,blank(e.target.value))}>
            <option value="">Choose an item</option>{items.map(it=><option key={it.id} value={it.id} disabled={lines.some((row,i)=>i!==n&&row.itemId===it.id)}>{it.no} · {it.name}</option>)}</select></label>
          <label>Unit<select required value={l.unit} onChange={e=>patch(n,{unit:e.target.value,factor:item&&e.target.value===item.pack?item.factor:1})}>
            <option>{item?.unit}</option>{item?.pack&&<option value={item.pack}>{item.pack} × {item.factor}</option>}</select></label>
          <label>Quantity<input type="number" min=".001" step=".001" required value={Number.isFinite(l.quantity)?l.quantity:""} onChange={e=>patch(n,{quantity:e.target.valueAsNumber})}/></label>
          <label>Unit price<input type="number" min="1" required value={Number.isFinite(l.price)?l.price:""} onChange={e=>patch(n,{price:e.target.valueAsNumber})}/></label>
          <label>Discount per unit{l.price>0&&l.discount>0?" · "+Math.round(discountPercent(l)*10)/10+"%":""}<input type="number" min="0" max={l.price||0} required value={Number.isFinite(l.discount)?l.discount:""} onChange={e=>patch(n,{discount:e.target.valueAsNumber})}/></label>
          {tax?.registered&&<label className="iv-treatment">VAT treatment<select value={l.taxCode||tax.defaultCode} onChange={e=>patch(n,{taxCode:e.target.value})}>{codes(tax)}</select></label>}
          {item?.tracked&&<label>Lot<select value={l.lot} onChange={e=>patch(n,{lot:e.target.value})}>
            <option value="">Earliest expiry first</option>{choices.map(b=><option key={b.lot} value={b.lot}>{b.lot} · {b.expiry} · {num(b.balance/1000)}</option>)}</select></label>}
        </div>
      </div>;
    })}</div>
    </details>
    {limit.excessive?<p role="alert">A discount of {Math.round(limit.worst*10)/10}% is above the {data.config.overrideCap}% maximum. Reduce it to save.</p>:
      limit.needsOverride&&(manager?<label className="sl-override">Reason for discount above {data.config.discountCap}%<input required maxLength={250} value={reason} onChange={e=>explain(e.target.value)}/></label>:
      <p role="alert">Discounts above {data.config.discountCap}% need a manager. Ask a manager to save this sale.</p>)}
    {totals?<dl className="iv-totals sl-summary" aria-label="Sales totals">
      <div><dt>Net (UGX)</dt><dd>{amount(totals.net)}</dd></div>
      <div><dt>VAT (UGX)</dt><dd>{amount(totals.vat)}</dd></div>
      <div><dt>Total (UGX)</dt><dd>{amount(totals.gross)}</dd></div>
    </dl>:<p role="alert">Check prices, discounts and quantities.</p>}
    <details className="iv-tab"><summary>Reference &amp; notes</summary><fieldset>
      <label>Customer reference<input name="reference" maxLength={100} defaultValue={doc?.reference}/></label>
      <label>Notes<textarea name="notes" rows={2} maxLength={1000} defaultValue={doc?.notes}/></label>
    </fieldset></details>
  </form>;
}
