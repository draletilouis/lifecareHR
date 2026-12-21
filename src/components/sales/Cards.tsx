"use client";
import {canFinance} from "@/shared/modules";
import Link from "next/link";
import {useState} from "react";
import {balance,returnedQuantities,saleStatus,type Customer,type Sale} from "@/shared/sales";
import {methods} from "@/shared/purchases";
import {kampalaToday} from "@/shared/validate";
import {taxTotals,treatments} from "@/shared/tax";
import {badge,download,Grid,formValues,num} from "../inventory/common";
import {amount,PaymentFields,type Props} from "./common";
import {Editor} from "./Editor";
import {useUser} from "../AppShell";

export function CustomerCard({client:c,data,manager,write,save,open}:Props&{client?:Customer}){
  const docs=data.documents.filter(s=>c&&s.customerId===c.id);
  const bills=docs.filter(s=>s.invoice);
  const debt=bills.reduce((n,s)=>n+balance(s),0);
  const head=["Invoice","Date","Due","Status","Gross","Paid","Outstanding"];
  const rows=bills.map(s=>[s.invoice!,s.posted,s.due,saleStatus(s,kampalaToday()),s.gross/1000,s.credit?0:(s.payable-balance(s))/1000,balance(s)/1000]);
  return <>
    <div className="iv-card">
      <form onSubmit={e=>{
        e.preventDefault();const f=formValues(e.currentTarget);
        save({...f,action:"Customer",id:c?.id,revision:c?.revision,wholesale:!!f.wholesale,blocked:!!f.blocked},id=>open("customers",id));
      }}>
        <div className="iv-bar iv-save"><h2>{c?c.no+" · "+c.name:"New customer"}</h2>
          {manager&&<button className="iv-primary">{c?"Save changes":"Create customer"}</button>}</div>
        <fieldset disabled={!manager}><legend>General</legend>
          <label>Customer name<input name="name" required maxLength={100} defaultValue={c?.name}/></label>
          <label>Phone<input type="tel" name="phone" maxLength={100} defaultValue={c?.phone}/></label>
          <label>Email<input type="email" name="email" maxLength={200} defaultValue={c?.email}/></label>
          <label>Customer TIN<input name="tin" maxLength={100} defaultValue={c?.tin}/></label>
          <label>Address<textarea name="address" maxLength={300} defaultValue={c?.address}/></label>
          <label className="iv-check"><input type="checkbox" name="blocked" defaultChecked={c?.blocked}/>Block new sales</label>
        </fieldset>
        <fieldset disabled={!manager}><legend>Sales &amp; payments</legend>
          <label>Credit limit (UGX)<input required type="number" min="0" name="creditLimit" defaultValue={(c?.creditLimit??0)/1000}/></label>
          <label>Payment terms (days)<input required type="number" min="0" max="365" name="terms" defaultValue={c?.terms??30}/></label>
          <label className="iv-check"><input type="checkbox" name="wholesale" defaultChecked={c?.wholesale}/>Use wholesale prices</label>
        </fieldset>
        <small>Leave the credit limit at zero for payment in full at sale.</small>
      </form>
      <aside><h3>Customer balance</h3><strong>UGX {amount(debt)}</strong>
        <p>Overdue · UGX {amount(bills.filter(s=>s.due<kampalaToday()).reduce((n,s)=>n+balance(s),0))}</p>
        {c&&!c.blocked&&write&&<button onClick={()=>open("orders","new",c.id)}>New sale</button>}
        {docs.filter(s=>!s.invoice&&s.status!=="Cancelled").map(s=><p key={s.id}><button className="iv-link" onClick={()=>open("orders",s.id)}>{s.no}</button> · {s.status}</p>)}
      </aside>
    </div>
    {c&&<><div className="iv-bar"><h3>Customer statement · UGX</h3>
      <button onClick={()=>download("statement-"+c.no,[head,...rows])}>Export statement</button></div>
      <Grid name="Customer statement" head={head} rows={rows.map((r,i)=>r.map((v,j)=>j===0?
        <button className="iv-link" onClick={()=>open("invoices",bills[i].id)}>{v}</button>:typeof v==="number"?num(v):v))}/></>}
  </>;
}

function Process({doc:s,action,save,open,data,back}:Props&{doc:Sale;action:string;back:()=>void}){
  const [mode,setMode]=useState("Paid");
  const [wht,apply]=useState(false);
  const withhold=wht&&mode==="Paid";
  const totals=s.tax&&withhold?taxTotals(s.tax.lines,data.tax?.withholdingRate??0):null;
  const customer=data.clients.find(c=>c.id===s.customerId);
  const collecting=action==="Collect",crediting=action==="Credit";
  return <form className="iv-confirm" onSubmit={e=>{
    e.preventDefault();const f=formValues(e.currentTarget);
    save({...f,action,id:s.id,revision:s.revision,taxRevision:data.tax?.revision,mode,withhold,
      restock:!!f.restock,refunded:!!f.refunded,voidCertificate:!!f.voidCertificate},id=>open("invoices",id));
  }}>
    <strong>{crediting?"Credit the entire invoice":collecting?"Record a payment":"Ship & invoice"}</strong>
    {crediting?<fieldset>
      <label>Return reason<input required name="reason" maxLength={250}/></label>
      <label className="iv-check"><input type="checkbox" name="restock" required/>All items have been returned for restocking</label>
      {!!s.payments.length&&<label className="iv-check"><input type="checkbox" name="refunded" required/>Payments have been refunded or voided</label>}
      {s.payable<s.gross&&<label className="iv-check"><input type="checkbox" name="voidCertificate" required/>Withholding has been corrected</label>}
    </fieldset>:<>
      <p>{collecting?"Outstanding UGX "+amount(balance(s)):"Issue stock from "+s.location+" and post an invoice for UGX "+amount(s.gross)+"."} This records payments without moving money.</p>
      <fieldset>
        {!collecting&&<label>Settlement<select value={mode} onChange={e=>setMode(e.target.value)}><option value="Paid">Paid in full</option>
          {customer&&<><option value="Partial">Part payment</option><option value="Credit">On credit</option></>}</select></label>}
        {(collecting||mode==="Partial")&&<label>Amount received<input type="number" name="amount" required min=".001" step=".001" max={(collecting?balance(s):s.gross)/1000} defaultValue={collecting?balance(s)/1000:undefined}/></label>}
        {mode!=="Credit"&&<PaymentFields/>}
        {!collecting&&customer&&mode==="Paid"&&!!data.tax?.withholdingRate&&<>
          <label className="iv-check"><input type="checkbox" checked={wht} onChange={e=>apply(e.target.checked)}/>Customer withheld {data.tax.withholdingRate}%</label>
          {withhold&&<label>Certificate reference<input name="certificate" required maxLength={100}/></label>}
        </>}
      </fieldset>
      {totals&&<p>Withheld UGX {amount(totals.withheld)} · Received UGX {amount(totals.payable)}</p>}
    </>}
    <div className="iv-bar"><button className="iv-primary">{crediting?"Post credit note":collecting?"Save payment":"Confirm posting"}</button><button type="button" onClick={back}>Back</button></div>
  </form>;
}

export function Document(props:Props&{doc?:Sale}){
  const {doc:s,data,manager,write,save,open,discard}=props;
  const [mode,set]=useState("");
  const user=useUser();
  const back=()=>{if(discard())set("");};
  if(!s||mode==="Edit") return <>{s&&<button className="iv-link" onClick={back}>Back to document</button>}<Editor {...props}/></>;
  const draft=s.status==="Draft",quote=s.status==="Quote",released=s.status==="Released",posted=s.status==="Posted";
  const stale=(s.tax?.revision??null)!==(data.tax?.revision??null);
  const run=(action:string)=>save({action,id:s.id,revision:s.revision,taxRevision:data.tax?.revision},()=>set(""));
  const state=saleStatus(s,kampalaToday());
  const journal=data.entries.filter(e=>s.journalId&&e.journalId===s.journalId&&e.kind==="Issue");
  const returns=data.returns.filter(r=>r.saleId===s.id);
  const pending=returns.some(r=>r.status==="Requested");
  return <>
    <div className="iv-bar">
      <h2>{s.invoice?"Sales invoice · "+s.invoice:(quote?"Sales quote · ":"Sales order · ")+s.no} {badge(state,state==="Paid"?"green":state==="Overdue"?"red":"")}</h2>
      {!mode&&<>
        <button onClick={()=>window.print()}>Print</button>
        {write&&(draft||quote)&&<button onClick={()=>set("Edit")}>Edit</button>}
        {manager&&(draft||quote)&&<button onClick={()=>{if(window.confirm("Cancel "+s.no+"?"))run("Cancel");}}>Cancel document</button>}
        {manager&&quote&&<button className="iv-primary" onClick={()=>run("Convert")}>Convert to order</button>}
        {manager&&draft&&!stale&&<button onClick={()=>run("Release")}>Release</button>}
        {manager&&released&&<button onClick={()=>run("Reopen")}>Reopen</button>}
        {manager&&(draft||released)&&!stale&&<button className="iv-primary" onClick={()=>set("Post")}>Post invoice</button>}
        {write&&posted&&!pending&&s.payable===s.gross&&<button onClick={()=>set("Return")}>Return items</button>}
        {manager&&posted&&!returns.some(r=>r.status!=="Rejected")&&<button onClick={()=>set("Credit")}>Credit entire invoice</button>}
        {manager&&posted&&balance(s)>0&&<button className="iv-primary" onClick={()=>set("Collect")}>Record payment</button>}
      </>}
    </div>
    <p>{user.tenantName} · {s.tax?.tin&&"TIN "+s.tax.tin+" · "}{s.location} · {s.invoice?s.posted+" · "+s.no:"Prepared by "+s.createdBy}</p>
    <p>{s.customerId?<button className="iv-link" onClick={()=>open("customers",s.customerId!)}>{s.customer}</button>:s.customer}
      {s.tax?.customerTin&&" · TIN "+s.tax.customerTin} {s.reference&&" · "+s.reference} {balance(s)>0&&" · Due "+s.due}</p>
    {s.notes&&<p>{s.notes}</p>}
    {stale&&(draft||quote||released)&&<p role="alert">Tax settings changed. {released?"Reopen, then edit":"Edit"} and save before posting.</p>}
    {s.credit&&<p>Credit note {s.credit} · {s.credited} · {s.reason} · All stock restored. Original payments void.</p>}
    {s.override&&<p>Discount above {data.config.discountCap}% approved by {s.overrideBy}: {s.override}</p>}
    {mode==="Return"?<ReturnForm {...props} doc={s} back={back}/>:mode&&<Process {...props} doc={s} action={mode} back={back}/>}
    <Grid name="Sales lines" head={["Item","Description","Quantity","Unit","Unit price","Discount",...(s.tax?["Treatment","VAT"]:[]),"Gross"]}
      rows={s.lines.map((l,n)=>{
        const t=s.tax?.lines[n];
        return [l.no,l.name,num(l.quantity),l.unit,num(l.price),num(l.discount),...(t?[treatments[t.code],amount(t.vat)]:[]),
          amount(t?.gross??l.gross??Math.round(l.quantity*1000)*l.factor*(l.price-l.discount))];
      })}/>
    <p className="sl-total">{s.tax&&"Net "+amount(s.tax.totals.net)+" · VAT "+amount(s.tax.totals.vat)+" · "}
      <strong>Total UGX {amount(s.gross)}</strong>{s.invoice&&" · Outstanding UGX "+amount(balance(s))}</p>
    {s.tax?.withholdingRate?<p>Withheld UGX {amount(s.tax.totals.withheld)} · Certificate {s.tax.certificate}</p>:null}
    {s.invoice&&<>
      {returns.length>0&&<Returns {...props} doc={s}/>}
      <h3>Payments</h3>
      <Grid name="Payments" head={["Date","Method","Reference","Amount","Recorded by"]} rows={s.payments.map(p=>[p.date,p.method,p.reference,amount(p.amount),p.by])} empty="No payments recorded."/>
      <div className="sl-internal">
        <h3>{s.journalId?"Stock issue":"Services only · no stock issued"}</h3>
        {s.journalId&&<Link href={"/p/inventory?view=journals&id="+s.journalId}>Open inventory journal</Link>}
        {canFinance(user)&&<>{s.journalId&&" · "}<Link href={"/p/finance?view=ledger&journal="+(s.journalId??s.id)}>G/L entries</Link></>}
        {s.tax&&<> · <Link href="/p/sales?view=tax">Sales VAT register</Link></>}
        <p>{journal.map(e=>[e.lot||"Untracked",num(-e.quantity/1000),data.items.find(i=>i.id===e.itemId)?.name].join(" · ")).join(" / ")}</p>
        {manager&&!s.credit&&<p>Cost UGX {amount(s.cost)} {s.tax&&" · Gross profit UGX "+amount(s.tax.totals.net-s.cost)}</p>}
      </div>
    </>}
  </>;
}

// Ask for a partial return: how much of each line comes back, and whether the goods can be sold again.
function ReturnForm({doc:s,data,save,open,back}:Props&{doc:Sale;back:()=>void}){
  const taken=returnedQuantities(data.returns.filter(r=>r.saleId===s.id));
  const left=s.lines.map((l,n)=>Math.round(l.quantity*1000)-(taken.get(n)??0));
  return <form className="iv-confirm" onSubmit={e=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const lines=s.lines.map((_,n)=>({index:n,quantity:String(f.get("q"+n)??""),restock:f.get("r"+n)==="on"})).filter(l=>Number(l.quantity)>0);
    save({action:"Return",id:s.id,revision:s.revision,reason:f.get("reason"),lines},()=>open("invoices",s.id));
  }}>
    <strong>Return items</strong>
    <p>A different manager approves the return. The invoice is credited for what comes back; anything already paid beyond the new total is refunded once.</p>
    <div className="sl-return">{s.lines.map((l,n)=>left[n]>0&&<div key={n} className="iv-fields">
      <strong>{l.no} · {l.name}</strong>
      <label>Quantity to return ({l.unit}, up to {num(left[n]/1000)})<input name={"q"+n} type="number" min="0" step=".001" max={left[n]/1000} defaultValue="0"/></label>
      {!l.service&&<label className="iv-check"><input type="checkbox" name={"r"+n} defaultChecked/>Return to stock</label>}
    </div>)}</div>
    <label>Reason<input required name="reason" maxLength={250}/></label>
    <div className="iv-bar"><button className="iv-primary">Request return</button><button type="button" onClick={back}>Back</button></div>
  </form>;
}

function Returns({doc:s,data,manager,save,open}:Props&{doc:Sale}){
  const user=useUser();
  const [refund,setRefund]=useState("Cash");
  const list=data.returns.filter(r=>r.saleId===s.id);
  return <><h3>Returns</h3>
    {list.map(r=><div key={r.id} className="sl-return">
      <p><strong>{r.no}</strong> · {badge(r.status,r.status==="Posted"?"green":r.status==="Rejected"?"red":"gold")} · {r.requestedBy} · {r.reason}</p>
      <p>{r.lines.map(l=>num(l.quantity)+" "+s.lines[l.index].unit+" "+s.lines[l.index].name+(l.restock?" (restock)":s.lines[l.index].service?"":" (not restocked)")).join(", ")}</p>
      {r.status==="Posted"&&<p>Credit UGX {amount(r.credit)}{r.refund?" · Refunded UGX "+amount(r.refund)+" by "+r.refundMethod+(r.refundReference?" "+r.refundReference:""):""}{r.cost?" · Restocked at cost UGX "+amount(r.cost):""} · {r.approvedBy}</p>}
      {r.status==="Rejected"&&<p>Rejected by {r.approvedBy}: {r.decisionNote}</p>}
      {r.status==="Requested"&&manager&&(r.requester===user.id?<p>You requested this return. Another manager approves it.</p>:
        <form onSubmit={e=>{
          e.preventDefault();const f=new FormData(e.currentTarget);
          const action=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
          save({action,returnId:r.id,revision:r.revision,note:f.get("note"),refundMethod:refund,refundReference:f.get("refundReference")},()=>open("invoices",s.id));
        }}>
          <fieldset><label>Note<input name="note" maxLength={250} placeholder="Required to reject"/></label>
            <label>Refund method, if money is owed back<select value={refund} onChange={e=>setRefund(e.target.value)}>{methods.map(m=><option key={m}>{m}</option>)}</select></label>
            <label>Refund reference<input name="refundReference" maxLength={100}/></label></fieldset>
          <div className="iv-bar"><button className="iv-primary" value="ApproveReturn">Approve &amp; post</button><button value="RejectReturn">Reject</button></div>
        </form>)}
    </div>)}
  </>;
}
