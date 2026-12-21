"use client";
import {Add16Regular} from "@fluentui/react-icons";
import {useState} from "react";
import {controlled,funds,kinds,taxAccounts,type Account} from "@/shared/finance";
import {kampalaToday} from "@/shared/validate";
import {useCardGuard,canLeaveCard} from "../cardGuard";
import {formValues} from "../inventory/common";
import {amount} from "./book";

const blank=()=>({code:"",debit:"",credit:""});
const titles:Record<string,string>={Account:"New account",Journal:"General journal",Expense:"Record expense",Close:"Close period",Reverse:"Reverse journal"};
export function Journal({action,accounts,tax,no,save,cancel}:{action:string;accounts:Account[];tax:boolean;no?:string;
  save:(body:Record<string,unknown>)=>void;cancel:()=>void}){
  const [lines,set]=useState([blank(),blank()]);
  const [dirty,edit]=useState(false);
  const [id]=useState(()=>crypto.randomUUID());
  useCardGuard(dirty);
  const available=accounts.filter(a=>!controlled.includes(a.code)&&(tax||!taxAccounts.includes(a.code)));
  const options=(list:Account[])=>list.map(a=><option key={a.code} value={a.code}>{a.code} · {a.name}</option>);
  const sum=(side:"debit"|"credit")=>lines.reduce((n,l)=>n+Math.round(Number(l[side])*1000),0);
  const dr=sum("debit"),cr=sum("credit");
  const close=action==="Close",account=action==="Account",journal=action==="Journal";
  return <form onChange={()=>edit(true)} onSubmit={e=>{
    e.preventDefault();
    if(close&&!window.confirm("Close the books permanently through this date?")) return;
    save({...formValues(e.currentTarget),action,id,lines,no});
  }}>
    <div className="iv-bar"><h2>{titles[action]} {no}</h2>
      <button type="button" onClick={()=>{if(!dirty||canLeaveCard()) cancel();}}>Cancel</button>
      <button className="iv-primary" disabled={journal&&(!dr||cr!==dr)}>{account?"Create account":close?"Close period":action==="Expense"?"Post expense":action==="Reverse"?"Post reversal":"Post journal"}</button>
    </div>
    {close&&<p>All dates up to and including the selected day will be closed permanently. Only completed days can be closed.</p>}
    <fieldset><legend>General</legend>
      {account?<><label>Account number<input name="code" required pattern="[0-9]{4,8}" placeholder="4–8 digits"/></label>
        <label>Account name<input name="name" maxLength={80} required/></label>
        <label>Category<select name="kind">{kinds.map(k=><option key={k}>{k}</option>)}</select></label></>:
        <><label>{close?"Close through":"Posting date"}<input name="day" type="date" defaultValue={close?"":kampalaToday()} max={kampalaToday()} required/></label>
        {!close&&<><label>{action==="Reverse"?"Reason":"Description"}<input name="description" maxLength={150} required/></label>
        <label>Reference<input name="reference" maxLength={100}/></label></>}</>}
    </fieldset>
    {action==="Expense"&&<><fieldset><legend>Payment</legend>
      <label>Expense account<select name="code">{options(available.filter(a=>a.kind==="Expense"))}</select></label>
      <label>Paid from<select name="bank">{options(accounts.filter(a=>funds.includes(a.code)))}</select></label>
      <label>Amount (UGX)<input name="amount" type="number" required min=".001" step=".001"/></label>
    </fieldset><p>Records the full payment as an expense. Use a general journal to split recoverable VAT.</p></>}
    {journal&&<>
      <div className="iv-bar"><h3>Journal lines · UGX</h3>
        <button type="button" disabled={lines.length>=50} onClick={()=>set([...lines,blank()])}><Add16Regular aria-hidden/> Add line</button></div>
      {lines.map((l,i)=>{
        const patch=(changes:Partial<typeof l>)=>set(lines.map((v,n)=>i===n?{...v,...changes}:v));
        return <div key={i} className="fn-line">
          <label>Account<select value={l.code} required onChange={e=>patch({code:e.target.value})}><option value="">Select account</option>{options(available)}</select></label>
          <label>Debit<input type="number" step=".001" min=".001" value={l.debit} onChange={e=>patch({debit:e.target.value,credit:""})}/></label>
          <label>Credit<input type="number" step=".001" min=".001" value={l.credit} onChange={e=>patch({credit:e.target.value,debit:""})}/></label>
          <button className="lc-remove" type="button" disabled={lines.length<=2} onClick={()=>set(lines.filter((_,n)=>i!==n))}>Remove line</button>
        </div>;
      })}
      <p aria-live="polite">Debit {amount(dr)} · Credit {amount(cr)} · <strong>Difference {amount(dr-cr)}</strong></p>
      <small>Post inventory, sales, customer and vendor balances through their source documents.</small>
    </>}
  </form>;
}
