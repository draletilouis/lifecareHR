"use client";
import {useState} from "react";
import {canFinance} from "@/shared/modules";
import {useUser} from "../AppShell";
import Link from "next/link";
import {methods,type Vendor,type Invoice} from "@/shared/purchases";
import {Snapshot} from "../inventory/Taxes";
import {badge,Grid,formValues,num,download} from "../inventory/common";
import {amount,billing,type Props} from "./common";

export function PaymentFields(){
  return <>
    <label>Payment method<select name="method">{methods.map(m=><option key={m}>{m}</option>)}</select></label>
    <label>Payment reference<input name="paymentRef" required maxLength={100}/></label>
  </>;
}

export function VendorCard({vendor:v,data,open,save,manager,write}:Props & {vendor?:Vendor}){
  const bills=data.invoices.filter(i=>i.vendorId===v?.id).map(i=>({...i,...billing(data,i)}));
  const head=["Invoice","Date","Due","Status","Payable","Paid","Outstanding"];
  const rows=bills.map(i=>[i.reference,i.posted,i.due,i.state,i.reversed?0:i.payable/1000,i.reversed?0:(i.payable-i.balance)/1000,i.balance/1000]);
  return <>
    <div className="iv-card">
      <form onSubmit={e=>{
        e.preventDefault();
        const f=formValues(e.currentTarget);
        save({...f,action:"Vendor",id:v?.id,revision:v?.revision,blocked:!!f.blocked},id=>open("vendors",id));
      }}>
        <div className="iv-bar iv-save"><h2>{v?v.no+" · "+v.name:"New vendor"}</h2>
          {manager&&<button className="iv-primary">{v?"Save changes":"Create vendor"}</button>}
        </div>
        <fieldset disabled={!manager}><legend>General</legend>
          <label>Vendor name<input name="name" required maxLength={100} defaultValue={v?.name}/></label>
          <label>Payment terms (days)<input name="terms" required type="number" min={0} max={365} defaultValue={v?.terms??30}/></label>
          <label>Vendor TIN<input name="tin" maxLength={100} defaultValue={v?.tin}/></label>
          <label className="iv-check"><input type="checkbox" name="blocked" defaultChecked={v?.blocked}/>Block new purchases</label>
        </fieldset>
        <fieldset disabled={!manager}><legend>Contact</legend>
          <label>Contact person<input name="contact" maxLength={100} defaultValue={v?.contact}/></label>
          <label>Phone<input type="tel" name="phone" maxLength={100} defaultValue={v?.phone}/></label>
          <label>Email<input type="email" name="email" maxLength={200} defaultValue={v?.email}/></label>
          <label>Address<textarea name="address" maxLength={300} defaultValue={v?.address}/></label>
        </fieldset>
      </form>
      <aside><h3>Outstanding · UGX</h3>
        <strong className="iv-amount">{amount(bills.reduce((s,i)=>s+i.balance,0))}</strong>
        <p>{bills.filter(i=>i.state==="Overdue").length} overdue invoices</p>
        {v && !v.blocked && write && <button onClick={()=>open("orders","new",{vendor:v.id})}>New purchase order</button>}
        <h3>Open orders</h3>
        {data.orders.filter(o=>o.vendorId===v?.id&&["Released","Partial","Draft","Quote"].includes(o.status)).map(o=>
          <p key={o.id}><button className="iv-link" onClick={()=>open("orders",o.id)}>{o.no}</button> · {o.status}</p>)}
      </aside>
    </div>
    {v&&<><div className="iv-bar"><h3>Vendor statement · UGX</h3>
      <button onClick={()=>download("vendor-"+v.no,[head,...rows])}>Export statement</button></div>
      <Grid name="Vendor statement" head={head} rows={rows.map((row,i)=>row.map((value,j)=>j===0?
        <button className="iv-link" onClick={()=>open("invoices",bills[i].id)}>{value}</button>:typeof value==="number"?num(value):value))}/></>}
  </>;
}

export function InvoiceCard({invoice:i,data,manager,save,open,discard}:Props & {invoice:Invoice}){
  const [mode,set]=useState("");
  const user=useUser();
  const {journal,balance,state,reversed}=billing(data,i);
  const order=data.orders.find(o=>o.id===i.orderId)!;
  return <>
    <div className="iv-bar">
      <h2>Purchase invoice · {i.reference} {badge(state,reversed?"":balance?"gold":"green")}</h2>
      {!mode&&<><button onClick={()=>window.print()}>Print</button>
        {manager&&!reversed&&<><button onClick={()=>set("Reverse")}>Reverse</button>
          {balance>0&&<button className="iv-primary" onClick={()=>set("Payment")}>Record payment</button>}</>}</>}
    </div>
    <p><button className="iv-link" onClick={()=>open("vendors",i.vendorId)}>{i.vendor}</button> · Posted {i.posted} · Due {i.due} · {journal.location}</p>
    <div className="iv-bar">
      <button className="iv-link" onClick={()=>open("orders",order.id)}>{order.no}</button>
      <Link href={"/p/inventory?view=journals&id="+journal.id}>Receipt {journal.no}</Link>
      {canFinance(user)&&<Link href={"/p/finance?view=ledger&journal="+journal.id}>G/L entries</Link>}
      {journal.tax && <Link href="/p/inventory?view=tax">Purchase tax register</Link>}
    </div>
    {reversed&&<p>Reversed by {journal.processedBy} · {journal.comment}. Payments below are void.</p>}
    <dl className="iv-totals">
      <div><dt>Invoice total (UGX)</dt><dd>{amount(i.gross)}</dd></div>
      <div><dt>Paid</dt><dd>{amount(reversed?0:i.payable-balance)}</dd></div>
      <div><dt>Outstanding</dt><dd>{amount(balance)}</dd></div>
    </dl>
    {mode&&<form className="iv-confirm" onSubmit={e=>{
      e.preventDefault();
      const f=formValues(e.currentTarget);
      save({...f,action:mode,id:i.id,revision:i.revision,voidPayments:!!f.voidPayments},()=>set(""));
    }}>
      {mode==="Payment"?<>
        <p>Record an existing payment. This does not transfer money.</p>
        <fieldset><label>Amount paid (UGX)<input type="number" min=".001" step=".001" max={balance/1000} name="amount" required defaultValue={balance/1000}/></label>
          <PaymentFields/></fieldset>
      </>:<>
        <p>This reverses the receipt, tax and invoice together. Later stock movements may prevent reversal.</p>
        <fieldset><label>Reversal reason<input name="reason" required maxLength={250}/></label>
        {!!i.payments.length&&<label className="iv-check"><input name="voidPayments" type="checkbox" required/>Payments have already been refunded or voided</label>}</fieldset>
      </>}
      <div className="iv-bar"><button className="iv-primary">{mode==="Payment"?"Save payment":"Confirm reversal"}</button>
      <button type="button" onClick={()=>{if(discard())set("");}}>Cancel</button></div>
    </form>}
    <h3>Received lines</h3>
    <Grid name="Invoice lines" head={["Item","Quantity","Unit","Lot","Expiry","Cost / base unit","Gross"]} rows={journal.lines.map((l,n)=>{
      const item=data.items.find(it=>it.id===l.itemId)!;
      return [item.name,num(l.quantity),l.unit,l.lot,l.expiry,num(l.cost),journal.tax?amount(journal.tax.lines[n].gross):num(l.quantity*l.cost*(l.unit===item.unit?1:item.factor))];
    })}/>
    {journal.tax&&<Snapshot tax={journal.tax}/>}
    <h3>Payment history</h3>
    <Grid name="Payments" head={["Date","Method","Reference","Paid","Recorded by"]} rows={i.payments.map(p=>[p.date,p.method,p.reference,amount(p.amount),p.by])} empty="No payments recorded."/>
  </>;
}
