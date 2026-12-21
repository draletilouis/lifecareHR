"use client";
import {useState} from "react";
import {TaxSetup} from "../inventory/Taxes";
import Papa from "papaparse";
import {useUser} from "../AppShell";
import {useCardGuard} from "../cardGuard";
import {Grid,download,formValues} from "../inventory/common";
import {funds} from "@/shared/finance";
import {bankLines,suggest,schedule,monthEnd,taxReturn,type StatementLine} from "@/shared/operations";
import {kampalaToday} from "@/shared/validate";
import {amount,type Books} from "./book";

type Props={view:string;data:Books;write:boolean;save:(input:Record<string,unknown>)=>Promise<boolean>};
export function OperationsPage(props:Props){
  return props.view==="bank"?<Bank {...props}/>:props.view==="assets"?<Assets {...props}/>:<Filing {...props}/>;
}
function parseAmount(value:string){
  const raw=value.trim().replace(/^(-?\d{1,3})(,\d{3})+(\.\d{1,3})?$/,v=>v.replaceAll(",",""));
  if(!/^-?\d{1,11}(\.\d{1,3})?$/.test(raw)) throw new Error("Check the amount. Use up to three decimals.");
  return Math.round(Number(raw)*1000);
}
function Filing({data,save}:Props){
  const user=useUser(),today=kampalaToday();
  const [month,select]=useState(monthEnd(today.slice(0,7),-1).slice(0,7));
  const [receipt,record]=useState("");
  const [setup,configure]=useState(false);
  useCardGuard(setup||!!receipt);
  if(setup&&data.config) return <>
    <button className="iv-link" onClick={()=>configure(false)}>Back to tax filing</button>
    <TaxSetup config={data.config} save={async body=>{if(await save(body)) configure(false);}}/>
  </>;
  if(!user.modules.includes("tax")) return <p>Enable Tax management to prepare VAT returns.</p>;
  const filings=data.records.flatMap(r=>r.payload.kind==="Filing"?[{...r.payload,actor:r.actor}]:[]);
  const previous=filings.find(f=>f.report.month===month);
  const current=taxReturn(data.entries,month,data.tin);
  const report=previous?.report??current;
  const manual=report.rows.some(r=>r.manual);
  const pending=previous?.status==="Pending";
  const canFile=user.role==="admin"&&month&&month<today.slice(0,7)&&data.registered&&!!data.tin;
  const changed=previous&&(current.net!==report.net||current.rows.length!==report.rows.length||current.sales!==report.sales);
  return <>
    <div className="iv-bar"><h2>VAT return</h2>
      {data.config&&<button onClick={()=>configure(true)}>Tax setup</button>}
      <label>Return month<input type="month" value={month} max={today.slice(0,7)} onChange={e=>{select(e.target.value);record("");}}/></label>
      <button disabled={!month} onClick={()=>download("tax-review-"+month,[
        ["Period","TIN","Net sales","Output VAT","Input VAT","Net VAT","Withholding payable","Withholding credits"],
        [month,report.tin,report.sales/1000,report.output/1000,report.input/1000,report.net/1000,report.withheld/1000,report.credit/1000],
        [],["Date","Document","Reference","Type","Sales","Output VAT","Input VAT","WHT payable","WHT credits","Included"],
        ...report.rows.map(r=>[r.day,r.no,r.reference,r.source,r.sales/1000,r.output/1000,r.input/1000,r.withheld/1000,r.credit/1000,r.manual?"Review separately":"Yes"])
      ])}>Export review CSV</button>
    </div>
    {!month?<p>Select a month.</p>:<>
      <p>{previous?.status??"Preview"} · {report.tin?"TIN "+report.tin:"VAT registration incomplete"} · Net sales UGX {amount(report.sales)}</p>
      <Grid name="VAT return" head={["Description","Amount"]} rows={[
        ["Output VAT",amount(report.output)],["Recoverable input VAT",amount(report.input)],
        [report.net<0?"VAT credit":"Net VAT payable",amount(Math.abs(report.net))]
      ]}/>
      <p>Withholding payable {amount(report.withheld)} · Withholding credits {amount(report.credit)} · Shown separately from VAT</p>
      {manual&&<p role="alert">Review manual tax movements separately. They may include remittances and are excluded from this calculation. Use the portal to file.</p>}
      {changed&&<p role="alert">Current entries differ from this saved return. Review the period before making any amendments through the portal.</p>}
      <details><summary>Supporting entries · {report.rows.length}</summary>
        <Grid name="Supporting entries" head={["Date","Document","Reference","Type","Output VAT","Input VAT","WHT payable","WHT credits"]} rows={report.rows.map(r=>
          [r.day,r.no,r.reference,r.source+(r.manual?" · excluded":""),amount(r.output),amount(r.input),amount(r.withheld),amount(r.credit)])}/>
      </details>
      {previous&&!pending?<p>Receipt {previous.receipt} · {previous.actor}</p>:<>
        {!data.registered&&<p>Set up VAT registration and the organisation TIN first.</p>}
        {month>=today.slice(0,7)&&<p>Filing opens after month end.</p>}
        {pending&&<p role="alert">Acceptance pending. Check with the provider before retrying this same submission.</p>}
        {canFile&&<>
          {data.connected&&!manual&&<button className="iv-primary" onClick={()=>{
            if(window.confirm("Submit the "+month+" VAT return for TIN "+report.tin+" to the connected provider?"))
              void save({action:"File",month,review:JSON.stringify(report)});
          }}>{pending?"Retry submission":"Submit VAT return"}</button>}
          {!pending&&<>
            <p>{!data.connected&&"No filing provider connected. "}Review against the <a href="https://ura.go.ug/" target="_blank" rel="noreferrer">URA portal</a>. If already submitted there, record the receipt below.</p>
            <form className="iv-bar" onSubmit={async e=>{
              e.preventDefault();
              if(await save({action:"Record",month,receipt,review:JSON.stringify(report)}))record("");
            }}>
              <label>Portal receipt number<input required maxLength={120} value={receipt} onChange={e=>record(e.target.value)}/></label>
              <button>Record portal filing</button>
            </form>
          </>}
        </>}
      </>}
    </>}
    <h3>Filing history</h3>
    <Grid name="Filing history" head={["Period","Status","Net VAT","Receipt","Filed by"]} rows={filings.map(f=>[
      <button className="iv-link" onClick={()=>{select(f.report.month);record("");}}>{f.report.month}</button>,f.status,amount(f.report.net),f.receipt,f.actor
    ])} empty="No returns recorded."/>
  </>;
}

function Bank({data,write,save}:Props){
  const [editing,edit]=useState(false),[day,date]=useState(kampalaToday()),[closing,close]=useState("");
  const [lines,set]=useState<StatementLine[]>([]),[error,warn]=useState("");
  const history=data.records.flatMap(r=>r.payload.kind==="Bank"?[{...r.payload,actor:r.actor}]:[]);
  const opening=history[0]?.closing??0;
  const book=bankLines(data.entries,history,day);
  const unmatched=book.filter(b=>!lines.some(l=>l.match===b.key));
  const expected=opening+lines.reduce((n,l)=>n+l.amount,0);
  const difference=closing?Math.round(Number(closing)*1000)-expected:null;
  useCardGuard(editing&&lines.length>0);
  function add(rows:string[][]){
    try{
      const incoming=rows.map(([date,reference,value])=>{
        if(!/^\d{4}-\d\d-\d\d$/.test(date)||!value||!parseAmount(value)) throw new Error("Use ISO dates and non-zero signed amounts.");
        return {date,reference:reference.trim(),amount:parseAmount(value),match:""};
      });
      if(!incoming.length||incoming.length+lines.length>2000) throw new Error("Use 1 to 2,000 lines per statement.");
      set(suggest([...lines,...incoming],book));warn("");
      return true;
    }catch(e){warn((e as Error).message);return false;}
  }
  if(!editing) return <>
    <div className="iv-bar"><h2>Bank reconciliation</h2>
      {write&&<button className="iv-primary" onClick={()=>edit(true)}>New reconciliation</button>}
      <button onClick={()=>download("bank-statement",[["Date","Reference","Amount"]])}>CSV template</button></div>
    <p>1010 · Bank · {history.length?"Last closing balance UGX "+amount(opening):"Start with a zero balance. Include your opening bank entry on the first statement."}</p>
    <Grid name="Bank statements" head={["Statement date","Opening","Closing","Lines","Reconciled by",""]} rows={history.map(h=>[h.day,amount(h.opening),amount(h.closing),h.lines.length,h.actor,
      <button className="iv-link" onClick={()=>download("bank-"+h.day,[["Date","Reference","Amount","Match"],...h.lines.map(l=>[l.date,l.reference,l.amount/1000,l.match])])}>Export matches</button>])} empty="No statements reconciled yet."/>
    <h3>Outstanding bank entries</h3>
    <Grid name="Outstanding bank entries" head={["Date","Document","Reference","Description","Amount"]} rows={bankLines(data.entries,history,kampalaToday()).map(b=>[b.day,b.no,b.reference,b.description,amount(b.amount)])}/>
  </>;
  return <>
    <div className="iv-bar"><h2>New reconciliation · 1010 Bank</h2>
      <button onClick={()=>{edit(false);set([]);close("");warn("");}}>Cancel</button>
      <button className="iv-primary" disabled={!day||difference!==0||!lines.length||lines.some(l=>!l.match)}
        onClick={async()=>{if(await save({action:"Bank",day,opening,closing:expected,lines})){edit(false);set([]);close("");warn("");}}}>Finish reconciliation</button></div>
    <div className="iv-fields">
      <label>Statement date<input type="date" max={kampalaToday()} value={day} onChange={e=>{date(e.target.value);set(lines.map(l=>({...l,match:""})));}}/></label>
      <label>Closing balance (UGX)<input type="number" step=".001" value={closing} onChange={e=>close(e.target.value)}/></label>
      <label>Import statement CSV<input type="file" accept=".csv" onChange={async e=>{
        const file=e.target.files?.[0];e.target.value="";if(!file)return;
        if(file.size>1000000){warn("Select a CSV under 1 MB.");return;}
        const csv=Papa.parse<string[]>(await file.text(),{skipEmptyLines:"greedy",delimiter:","});
        if(csv.errors.length||csv.data.shift()?.join(",").toLowerCase()!=="date,reference,amount"||csv.data.some(r=>r.length!==3))
          warn("Use the CSV template with Date, Reference and Amount columns.");
        else add(csv.data);
      }}/></label>
    </div>
    <p>Enter deposits as positive amounts and withdrawals as negative amounts. CSV dates use YYYY-MM-DD.</p>
    <form className="iv-bar" onSubmit={e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      if(add([["date","reference","amount"].map(k=>String(f.get(k)))])) e.currentTarget.reset();
    }}>
      <label>Line date<input name="date" type="date" defaultValue={day} max={day} required/></label>
      <label>Reference<input name="reference" maxLength={150}/></label>
      <label>Amount<input name="amount" type="number" step=".001" required/></label>
      <button>Add line</button><button type="button" onClick={()=>set(suggest(lines,book))}>Match automatically</button>
    </form>
    {error&&<p role="alert">{error}</p>}
    <Grid name="Statement lines" head={["Date","Reference","Amount","Book entry",""]} rows={lines.map((l,i)=>[l.date,l.reference,amount(l.amount),
      <select aria-label={"Match "+(i+1)} value={l.match} onChange={e=>set(lines.map((v,n)=>n===i?{...v,match:e.target.value}:v))}>
        <option value="">Choose match</option>{book.filter(b=>b.amount===l.amount&&(l.match===b.key||unmatched.includes(b))).map(b=>
          <option key={b.key} value={b.key}>{b.day} · {b.no} · {b.reference||b.description}</option>)}</select>,
      <button className="iv-link" onClick={()=>set(lines.filter((_,n)=>n!==i))}>Remove</button>])}/>
    <p>Opening {amount(opening)} · Calculated closing {amount(expected)} · Difference {difference===null?"—":amount(difference)} · Unmatched statement lines {lines.filter(l=>!l.match).length}</p>
    <p>{unmatched.length} outstanding book entries will carry forward.</p>
  </>;
}

function Assets({data,write,save}:Props){
  const [creating,create]=useState(false),[code,choose]=useState(""),[day,date]=useState(kampalaToday());
  const assets=data.records.flatMap(r=>r.payload.kind==="Asset"?[r.payload]:[]);
  const asset=assets.find(a=>a.code===code);
  useCardGuard(creating);
  if(creating)return <form onSubmit={async e=>{
    e.preventDefault();const input=formValues(e.currentTarget);
    if(await save({...input,action:"Asset"})){create(false);choose(String(input.code).trim().toUpperCase());}
  }}>
    <div className="iv-bar"><h2>New fixed asset</h2><button type="button" onClick={()=>create(false)}>Cancel</button>
      <button className="iv-primary">Post acquisition</button></div>
    <fieldset><legend>Acquisition</legend>
      <label>Asset number<input name="code" maxLength={32} required/></label>
      <label>Description<input name="name" maxLength={100} required/></label>
      <label>In service<input name="day" type="date" max={kampalaToday()} required/></label>
      <label>Cost (UGX)<input name="cost" type="number" min=".001" step=".001" required/></label>
      <label>Balancing account<select name="funding" defaultValue="1010">{data.accounts.filter(a=>[...funds,"3000"].includes(a.code)).map(a=>
        <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
    </fieldset>
    <fieldset><legend>Straight-line depreciation</legend>
      <label>Useful life (months)<input name="life" type="number" min="1" max="600" defaultValue="36" required/></label>
      <label>Residual value (UGX)<input name="residual" type="number" min="0" step=".001" defaultValue="0" required/></label>
    </fieldset>
    <p>Posts cost to 1500 Fixed assets. Only enter acquisitions that have not already been posted. Depreciation starts with the full month the asset enters service.</p>
  </form>;
  if(!asset)return <>
    <div className="iv-bar"><h2>Fixed assets</h2>{write&&<button className="iv-primary" onClick={()=>create(true)}>New fixed asset</button>}</div>
    <Grid name="Fixed assets" head={["No.","Description","In service","Cost","Depreciation","Book value","Next posting"]} empty="Register an acquisition to start its depreciation schedule."
      rows={assets.map(a=>{
        const used=a.postings.reduce((s,p)=>s+p.amount,0);
        return [<button className="iv-link" onClick={()=>choose(a.code)}>{a.code}</button>,a.name,a.day,amount(a.cost),amount(used),amount(a.cost-used),schedule(a)[a.postings.length]?.day??"Complete"];
      })}/>
  </>;
  const rows=schedule(asset),due=rows.filter(r=>!r.no&&r.day<=day);
  const charge=due.reduce((n,r)=>n+r.amount,0);
  return <>
    <div className="iv-bar"><button className="iv-link" onClick={()=>choose("")}>Back to fixed assets</button>
      <h2>{asset.code} · {asset.name}</h2>
      <button onClick={()=>download("depreciation",[["Date","Charge","Accumulated","Book value","Journal"],...rows.map(r=>[r.day,r.amount/1000,r.accumulated/1000,r.book/1000,r.no??""])])}>Export schedule</button></div>
    <p>Acquisition {asset.acquisition} · Cost {amount(asset.cost)} · Residual {amount(asset.residual)} · Straight-line over {asset.life} months</p>
    <div className="iv-bar"><label>Calculate through<input type="date" value={day} max={kampalaToday()} onChange={e=>date(e.target.value)}/></label>
      <strong>{due.length} months · UGX {amount(charge)}</strong>
      {write&&<button className="iv-primary" disabled={!due.length||day>kampalaToday()} onClick={()=>{
        if(window.confirm("Post depreciation of UGX "+amount(charge)+" for "+due.length+" months?"))
          void save({action:"Depreciate",day,code,previous:asset.postings.length,count:due.length});
      }}>Post depreciation</button>}</div>
    <Grid name="Depreciation schedule" head={["Month end","Charge","Accumulated","Book value","Journal"]} rows={rows.map(r=>
      [r.day,amount(r.amount),amount(r.accumulated),amount(r.book),r.no??(r.day<=day?"Due":"Scheduled")])}/>
  </>;
}
