"use client";
import { useEffect, useRef, useState } from "react";
import { codes } from "./Taxes";
import { splitVat,treatments } from "@/shared/tax";
import Papa from "papaparse";
import JsBarcode from "jsbarcode";
import { Attachments } from "../FactBoxes";
import { kampalaToday } from "@/shared/validate";
import { expired,type Item, type Balance } from "@/shared/inventory";
import { download, formValues, Grid, num, units, type InventoryData, type Save } from "./common";

function Label({item,config}:{item:Item;config:InventoryData["tax"]}) {
  const taxable=config?.registered && (item.taxCode||config.defaultCode)==="VAT-STD";
  const price=taxable?splitVat(item.price*1000,"VAT-STD",config.rate,config.salesInclusive,false).gross/1000:item.price;
  const ref = useRef<SVGSVGElement>(null);
  const value = item.barcode || item.no;
  const valid = /^[ -~]+$/.test(value);
  useEffect(()=>{
    if (ref.current && valid) JsBarcode(ref.current,value,{format:"CODE128",height:50,width:2,fontSize:15});
  },[value,valid]);
  return valid ? <div className="iv-label"><strong>{item.name}</strong><svg ref={ref}/>
    <div>UGX {num(price)} / {item.unit}{taxable?" incl. VAT":""}</div>
    <button type="button" onClick={()=>window.print()}>Print barcode label</button></div> : <p>Add a printable barcode to create a label.</p>;
}

export function ItemCard({data,item,lots,manager,save,open}:{data:InventoryData;item?:Item;lots:Balance[];manager:boolean;save:Save;open:(view:string,id?:string)=>void}) {
  const config=data.tax;
  const [code,setCode]=useState(item?.taxCode??"");
  const [prices,setPrices]=useState({price:item?.price??0,wholesale:item?.wholesale??0});
  const stock = lots.filter(b=>b.itemId===item?.id && b.balance>0);
  const [pack,setPack] = useState(item?.pack ?? "");
  return <div className="iv-card">
    <form data-edit onSubmit={e=>{
      e.preventDefault();
      const f = formValues(e.currentTarget);
      save({...f,action:"Item",id:item?.id,revision:item?.revision,tracked:item?.tracked ?? !!f.tracked,
        blocked:!!f.blocked,unit:item?.unit ?? f.unit,pack,factor:item?.factor ?? f.factor},id=>open("items",id));
    }}>
      <div className="iv-bar iv-save"><h2>{item ? item.no+" · "+item.name : "New item"}</h2>
        {manager && <button className="iv-primary">{item?"Save changes":"Create item"}</button>}</div>
      <fieldset disabled={!manager}>
        <legend>General</legend>
        <label>Item no. / SKU<input name="no" defaultValue={item?.no} disabled={!!item} maxLength={64} placeholder="Automatic"/></label>
        <label>Description<input name="name" defaultValue={item?.name} required maxLength={120}/></label>
        <label>Category<select name="category" defaultValue={item?.category ?? "GENERAL"}>{units(data,"Category")}</select></label>
        <label>Barcode<input name="barcode" defaultValue={item?.barcode??""} maxLength={64} placeholder="Scan or type"/></label>
        <label>Preferred supplier<input name="supplier" defaultValue={item?.supplier} maxLength={120}/></label>
        <label className="iv-check"><input name="blocked" type="checkbox" defaultChecked={item?.blocked}/> Block posting</label>
      </fieldset>
      <fieldset disabled={!!item || !manager}>
        <legend>Units & tracking · fixed after creation</legend>
        <label>Base unit<select name="unit" defaultValue={item?.unit ?? "PCS"}>{units(data,"Unit")}</select></label>
        <label>Pack unit<select value={pack} onChange={e=>setPack(e.target.value)}><option value="">None</option>{units(data,"Unit")}</select></label>
        {pack && <label>Base units per pack<input type="number" name="factor" required min={1} defaultValue={item?.factor??1}/></label>}
        <label className="iv-check"><input type="checkbox" name="tracked" defaultChecked={item?.tracked}/> Track lot and expiry</label>
      </fieldset>
      <fieldset disabled={!manager}><legend>Prices in UGX per base unit</legend>
        {([["cost","Default cost"],["price","Retail price"],["wholesale","Wholesale price"]] as const).map(([k,label])=>
          <label key={k}>{label}<input type="number" name={k} onChange={e=>{if(k!=="cost") setPrices({...prices,[k]:e.target.valueAsNumber});}} required min={0} defaultValue={item?.[k]??0}/></label>)}
        {config && <label>VAT treatment<select name="taxCode" value={code} onChange={e=>setCode(e.target.value)}>
          <option value="">Organisation default · {treatments[config.defaultCode]}</option>{codes(config)}</select></label>}
      </fieldset>
      {config && <details className="iv-tab">
        <summary>Selling price preview · {config.registered?(config.salesInclusive?"VAT included":"VAT added"):"VAT registration off"}</summary>
        {Object.entries(prices).map(([key,value])=>{
          if (!Number.isSafeInteger(value)||value<0||value>Number.MAX_SAFE_INTEGER/2000) return null;
          const line=splitVat(value*1000,config.registered?(code||config.defaultCode):"VAT-NONE",config.rate,config.salesInclusive,false);
          return <p key={key}>{key==="price"?"Retail":"Wholesale"} · Net {num(line.net/1000)} · VAT {num(line.vat/1000)} · Gross {num(line.gross/1000)}</p>;
        })}
      </details>}
      <details className="iv-tab"><summary>Replenishment &amp; notes</summary>
      <fieldset disabled={!manager}>
        <label>Reorder point<input type="number" min="0" step=".001" name="reorder" defaultValue={(item?.reorder??0)/1000} required/></label>
        <label>Target stock<input type="number" min="0" step=".001" name="target" defaultValue={(item?.target??0)/1000} required/></label>
        <label>Notes<textarea rows={2} name="notes" maxLength={2000} defaultValue={item?.notes}/></label>
      </fieldset></details>
    </form>
    <aside><h3>Inventory on hand</h3>
      <strong className="iv-amount">{num(stock.reduce((n,b)=>n+b.balance,0)/1000)} {item?.unit}</strong>
      {item && <p>{num(stock.filter(b=>!expired(b.expiry,kampalaToday())).reduce((n,b)=>n+b.balance,0)/1000)} {item.unit} available</p>}
      <p>Post stock changes through an item journal. Default cost changes affect future receipts only.</p>
      {item && <>
        <Grid name="Item availability" head={["Location","Lot","On hand"]} rows={stock.map(b=>[b.location,b.lot||"—",num(b.balance/1000)])}/>
        <div className="iv-bar"><button onClick={()=>open("ledger",item.id)}>Item ledger entries</button>
          {manager && !item.blocked && <button onClick={()=>open("newJournal",item.id)}>New journal</button>}</div>
        <Label item={item} config={config}/>
        <Attachments table={{id:"inventory",caption:"Item",keyField:"no",fields:[]}} row={{id:item.id}} editable={manager}/>
      </>}
    </aside>
  </div>;
}

const baseColumns = ["no","name","category","unit","pack","factor","barcode","supplier","cost","price","wholesale","reorder","target","tracked","notes"];
export function ImportItems({save,close,tax}:{save:Save;close:()=>void;tax:boolean}) {
  const columns=tax?[...baseColumns,"taxCode"]:baseColumns;
  const [lines,setLines] = useState<Record<string,string>[]>([]);
  const [problem,setProblem] = useState("");
  return <section><h2>Import item cards</h2>
    <p>Up to 200 new items per file. Use existing category and unit codes. Set tracked to yes or no. Post opening stock separately.</p>
    {tax && <p>Leave taxCode blank to inherit the organisation default or use {Object.keys(treatments).join(", ")}.</p>}
    <div className="iv-bar"><button onClick={()=>download("item-template",[columns,["SKU-001","Sample item","GENERAL","PCS","BOX",10,"","",100,150,130,5,20,"no","",...(tax?[""]:[])]])}>Download CSV template</button>
      <input type="file" accept=".csv" aria-label="Choose CSV" onChange={async e=>{
        const file = e.target.files?.[0]; setLines([]);setProblem("");
        if (!file) return;
        if (file.size>1000000) return setProblem("Choose a CSV under 1 MB.");
        const result = Papa.parse<Record<string,string>>(await file.text(),{header:true,skipEmptyLines:"greedy"});
        if (result.errors.length || ![columns.join(),baseColumns.join()].includes(result.meta.fields?.join()??"") || result.data.length>200 ||
          result.data.some(r=>!["yes","no"].includes(r.tracked?.toLowerCase()))) return setProblem("Check the CSV headings, number of rows and tracking values against the template.");
        setLines(result.data);
      }}/></div>
    {problem && <p role="alert">{problem}</p>}
    {lines.length>0 && <><Grid name="Import preview" head={columns} rows={lines.map(r=>columns.map(k=>r[k]))}/>
      <button className="iv-primary" onClick={()=>save({action:"Import",items:lines.map(r=>({...r,tracked:r.tracked.toLowerCase()==="yes"}))},close)}>Import {lines.length} items</button></>}
  </section>;
}

export function Setup({data,manager,save}:{data:InventoryData;manager:boolean;save:Save}) {
  return <section>
    <p>Locations hold stock separately. Set each user’s inventory access on their User Card. All inventory roles can see cost values.</p>
    {manager && <form data-edit className="iv-bar" onSubmit={e=>{
      e.preventDefault(); const form=e.currentTarget;
      save({action:"Setup",...formValues(form)},()=>form.reset());
    }}>
      <label>Type<select name="kind"><option>Location</option><option>Category</option><option>Unit</option></select></label>
      <label>Code<input name="code" maxLength={64} required/></label>
      <label>Name<input name="name" maxLength={100} required/></label>
      <button className="iv-primary">Add to setup</button>
    </form>}
    <Grid name="Inventory setup" head={["Type","Code","Name"]} rows={[...data.setup].sort((a,b)=>a.kind.localeCompare(b.kind)).map(s=>[s.kind,s.code,s.name])}/>
  </section>;
}
