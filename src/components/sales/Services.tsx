"use client";
import {useUser} from "../AppShell";
import {formValues} from "../inventory/common";
import {codes} from "../inventory/Taxes";
import type {Service} from "@/shared/sales";
import type {Props} from "./common";

export function ServiceCard({service:s,data,manager,save,open}:Props&{service?:Service}){
  const sold=data.documents.filter(d=>d.invoice&&d.lines.some(l=>l.service&&l.itemId===s?.id));
  return <div className="iv-card">
    <form onSubmit={e=>{
      e.preventDefault();const f=formValues(e.currentTarget);
      save({...f,action:"Service",id:s?.id,revision:s?.revision,blocked:!!f.blocked},id=>open("services",id));
    }}>
      <div className="iv-bar iv-save"><h2>{s?s.no+" · "+s.name:"New service"}</h2>
        {manager&&<button className="iv-primary">{s?"Save changes":"Create service"}</button>}</div>
      <fieldset disabled={!manager}><legend>General</legend>
        <label>Service name<input name="name" required maxLength={120} defaultValue={s?.name}/></label>
        <label>Category<input name="category" maxLength={60} defaultValue={s?.category} placeholder="For example Consultation"/></label>
        <label>Price (UGX)<input name="price" type="number" min="1" required defaultValue={s?.price}/></label>
        {data.tax?.registered&&<label>VAT treatment<select name="taxCode" defaultValue={s?.taxCode||""}>
          <option value="">Organisation default</option>{codes(data.tax)}</select></label>}
        <label className="iv-check"><input type="checkbox" name="blocked" defaultChecked={s?.blocked}/>Block new sales</label>
      </fieldset>
      <small>Services are sold on the same orders and invoices as stock. Nothing is issued from inventory.</small>
    </form>
    <aside><h3>Invoiced</h3><strong>{sold.length}</strong><p>{sold.length===1?"invoice":"invoices"} include this service</p></aside>
  </div>;
}

// Administrators set how far discounts may go before a manager must give a reason, and the hard ceiling.
export function DiscountLimits({data,save}:Props){
  const user=useUser();
  const {discountCap,overrideCap}=data.config;
  if(user.role!=="admin") return <small>Discounts up to {discountCap}% need no approval. Up to {overrideCap}% a manager records a reason. Above that sales are refused.</small>;
  return <details className="iv-tab"><summary>Discount limits · {discountCap}% without approval, {overrideCap}% maximum</summary>
    <form onSubmit={e=>{e.preventDefault();save({...formValues(e.currentTarget),action:"SalesSetup"},()=>{});}}><fieldset>
      <label>Allowed without a reason (%)<input name="discountCap" type="number" min="0" max="100" step=".1" required defaultValue={discountCap}/></label>
      <label>Maximum with a manager&apos;s reason (%)<input name="overrideCap" type="number" min="0" max="100" step=".1" required defaultValue={overrideCap}/></label>
      <button className="iv-primary">Save limits</button>
    </fieldset></form>
  </details>;
}
