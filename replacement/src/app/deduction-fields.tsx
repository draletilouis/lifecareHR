"use client";
import {useId,useRef,useState} from "react";
export function DeductionFields(){
 const [lines,setLines]=useState([0]),next=useRef(1),list=useId();
 return <fieldset className="pay-lines"><legend>Deductions</legend><datalist id={list}>{["PAYE","Employee pension contribution","Salary advance","Loan repayment","Other deduction"].map(s=><option key={s}>{s}</option>)}</datalist>
 {lines.map(k=><div key={k} className="grid"><label className="field">Deduction type<input list={list} name="deductionType" maxLength={80} placeholder="Select or enter a type"/></label><label className="field">Amount (UGX)<input name="deductionAmount" type="number" min={1} max={99999999999} placeholder="0"/></label><button type="button" onClick={()=>setLines(lines.filter(n=>n!==k))}>Remove line</button></div>)}
 <button type="button" disabled={lines.length>=50} onClick={()=>setLines([...lines,next.current++])}>+ Add deduction</button></fieldset>
}
