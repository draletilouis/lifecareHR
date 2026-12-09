import {DeductionFields} from "../../deduction-fields";
import {ExportCsv} from "../../export-csv";
import {RecordDownload} from "../../record-download";
import Link from "next/link";
import {Badge,Empty,PageHeader,Person} from "../../ui";
import {notFound,redirect} from "next/navigation";
import {ready,session,requireUser} from "../../../server/hr";
import {modules,perform,privileged,type Module} from "../../../server/operations";
import {register,accessible,titles} from "../../../server/registers";
type Option={value:string,label:string};
type Field=[name:string,label:string,kind?:string|Option[]];
type Form=[action:string,title:string,fields:Field[]];
const options=(values:string[])=>values.map(value=>({value,label:value}));
export default async function Workspace({params,searchParams}:{params:Promise<{module:string}>;searchParams:Promise<{result?:string}>}){
 const key=(await params).module as Module;
 const user=await session();if(!user)redirect("/login");if(!modules.includes(key)||!accessible(key,user))notFound();
 const db=await ready(),hr=privileged(user),rows=await register(key,user);
 async function list(sql:string){return (await db.query<Option>(sql)).rows}
 const employee:Field=["employee","Employee",hr?await list("select id value,concat_ws(' ',first_name,last_name) label from hr_users where active order by first_name"):[]];
 const branch:Field=["branch","Branch",hr?await list("select id value,company||' · '||branch label from hr_branches order by company,branch"):[]];
 const due:Field=["due","Date","date"];
 const selectRecord=(label:string,filter:(r:typeof rows[number])=>boolean):Field=>["record",label,rows.filter(filter).map(r=>({value:String(r.id),label:[r.employee||r.applicant,r.period||r.goal||r.title||r.vacancy].filter(Boolean).join(" · ")}))];
 const forms:Form[]=[];
 if(key==="payroll"&&hr)forms.push(["pay","Prepare payroll",[employee,["period","Pay period","month"],["base","Base pay (UGX)","number"],["allowance","Allowances (UGX)","number"],["deduction","Deductions (UGX)","number"]]],["approve-pay","Approve statement",[selectRecord("Draft statement",r=>r.status==="Draft")]]);
 if(key==="payroll"&&hr)forms.push(["terms","Set recurring pay",[employee,["base","Monthly base (UGX)","number"],["allowance","Monthly allowances (UGX)","number"],["deduction","Monthly deductions (UGX)","number"]]],["generate","Generate monthly run",[["period","Pay period","month"]]]);
 if(key==="attendance")forms.push(["clock-in","Clock in",[]],["clock-out","Clock out",[]]);
 if(key==="performance"&&hr)forms.push(["goal","Assign goal",[employee,["framework","Framework",options(["KPI","OKR","Balanced scorecard","Custom"])],["goal","Goal or measure"],["target","Target","number"],due]],["evaluate","Complete appraisal",[selectRecord("Open goal",r=>r.actual===null),["actual","Achieved","number"],["feedback","Evaluation"]]]);
 if(key==="recruitment")forms.push(["vacancy","Open vacancy",[["title","Position"],branch]],["candidate","Record application",[["job","Vacancy",await list("select id value,title label from hr_jobs order by title")],["name","Applicant"],["email","Email","email"]]],["interview","Schedule interview",[selectRecord("Application",r=>r.stage==="Applied"),due]],["hire","Record hire",[selectRecord("Interviewed applicant",r=>r.stage==="Interview")]]);
 if(key==="lifecycle"){
  if(hr)forms.push(["task","Assign task",[employee,["kind","Process",options(["Onboarding","Exit","Exit interview"])],["title","Task"],due]]);
  forms.push(["resign","Submit resignation",[["title","Notice"],["due","Requested last day","date"]]],["complete","Complete task",[selectRecord("Open task",r=>r.status==="Open"&&(hr||r.kind!=="Resignation"))]]);
 }
 if(key==="organisation"){
  if(user.role==="SUPER_ADMIN")forms.push(["branch","Add branch",[["company","Company name"],["branchName","Branch name"]]]);
  forms.push(["assign","Assign branch",[employee,branch]]);
 }
 if(key==="inbox")forms.push(["read","Mark all read",[]]);
 if(key==="leave-policy")forms.push(["policy","Save leave policy",[["type","Leave type"],["route","Approval path",options(["Manager then HR","HR only"])]]]);
 async function submit(form:FormData){"use server";const actor=await requireUser();let result="saved";try{await(await ready()).transaction(q=>perform(q,actor,form))}catch{result="invalid"}redirect("/work/"+key+"?result="+result)}
 const result=(await searchParams).result;
 const evidence=key==="performance"?(await db.query(`select e.request,e.goal,e.summary,e.active,r.goal as goal_title,
 concat_ws(' ',u.first_name,u.last_name) employee,t.status from hr_service_evidence e
 join hr_reviews r on r.id=e.goal join hr_users u on u.id=r.employee join hr_service_requests t on t.id=e.request
 where $1::boolean or r.employee=$2 order by e.linked desc`,[hr,user.id])).rows:[];
 const columns=Object.keys(rows[0]||{}).filter(k=>k!=="id");
 const money=new Set(["base","allowance","gross","deduction","net"]),numeric=new Set(["hours","target","actual","employees"]);
 const descriptions:Partial<Record<Module,string>>={payroll:"Monthly statements in UGX. A second HR officer approves each statement before staff can see it.",attendance:"Clock-ins and clock-outs recorded from mobile browsers and verified readers.",performance:"Goals, targets and appraisal outcomes across KPI, OKR and scorecard frameworks.",recruitment:"Vacancies, applicants and hiring decisions.",lifecycle:"Onboarding, resignations and exit tasks.",organisation:"Companies and branches in the Lifecare group.",reports:"Download registers as CSV for analysis or audit.",inbox:"Updates about your leave, roster, payroll and requests.",audit:"Every change to staff records, documents, leave and sessions.","leave-policy":"Leave types and their approval routes."};
 const inline=forms.filter(([,,fields])=>fields.length===0),popovers=forms.filter(([op,,fields])=>fields.length>0&&op!=="approve-pay");
 const canApprove=key==="payroll"&&hr;
 function cell(c:string,r:Record<string,unknown>){
  const v=r[c];
  if(v===null||v===undefined||v==="")return <span style={{color:"var(--faint)"}}>—</span>;
  if(key==="payroll"&&c==="period")return <Link href={"/statements/"+r.id}>{String(v)}</Link>;
  if(["status","stage","workflow"].includes(c))return <Badge>{String(v)}</Badge>;
  if(["employee","applicant"].includes(c))return <Person name={String(v)} sub={c==="applicant"&&r.email?String(r.email):undefined}/>;
  if(money.has(c))return Number(v).toLocaleString("en-US");
  return String(v);
 }
 const prose=new Set(["deduction types","feedback","message","goal","title","record","action"]);
 const shown=columns.filter(c=>!(key==="recruitment"&&c==="email"));
 const payTiles=()=>{const drafts=rows.filter(r=>r.status==="Draft"),latest=String(rows[0].period),month=rows.filter(r=>r.period===latest),total=rows.reduce((a,r)=>a+Number(r.net||0),0);return <div className="tiles">
  <div className="card tile"><div>Latest period<strong>{latest}</strong><span className="trend">{month.length} statements</span></div></div>
  <div className="card tile"><div>Net pay, latest period<strong>{month.reduce((a,r)=>a+Number(r.net||0),0).toLocaleString("en-US")}</strong><span className="trend">UGX</span></div></div>
  <div className="card tile"><div>Awaiting approval<strong>{drafts.length}</strong><span className="trend">Draft statements</span></div></div>
  <div className="card tile"><div>Net pay on record<strong>{(total/1_000_000).toFixed(1)}M</strong><span className="trend">UGX, all periods</span></div></div></div>};
 return <main className="wrap">
 <PageHeader title={titles[key]} description={descriptions[key]}>
  {key==="attendance"&&<><Link className="btn secondary" style={{marginTop:0}} href="/roster">Duty roster</Link><Link className="btn secondary" style={{marginTop:0}} href="/corrections">Punch corrections</Link></>}
  {key==="recruitment"&&<Link className="btn secondary" style={{marginTop:0}} href="/careers">Public careers page</Link>}
  {rows.length>0&&key!=="inbox"&&key!=="reports"&&<ExportCsv name={key+"-register"} headers={columns} rows={rows.map(r=>columns.map(c=>String(r[c]??"")))}/>}
  {inline.map(([op,title])=><form action={submit} key={op} style={{display:"contents"}}><input type="hidden" name="operation" value={op}/><button className={"btn"+(op==="clock-out"?" secondary":"")} style={{marginTop:0}}>{title}</button></form>)}
  {popovers.length>0&&<div className="actions-bar">{popovers.map(([op,title,fields])=><details className="action" name="module-actions" key={op}><summary className="btn">{title}</summary><form className="card" action={submit}><h2>{title}</h2><input type="hidden" name="operation" value={op}/>{fields.map(([name,label,kind])=>name==="deduction"?<DeductionFields key={name}/>:<label key={name} className="field">{label}{Array.isArray(kind)?<select name={name} required>{kind.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input name={name} type={kind||"text"} required maxLength={500} min={kind==="number"?0:undefined}/>}</label>)}<button className="btn" type="submit">Save</button></form></details>)}</div>}
 </PageHeader>
 {result&&<p role={result==="saved"?"status":"alert"}>{result==="saved"?"Saved successfully.":"Unable to save. Check the values, current stage and your approval permissions."}</p>}
 {key==="payroll"&&hr&&rows.length>0&&payTiles()}
 {key==="performance"&&evidence.length>0&&<section className="card"><h2>Service desk evidence</h2><ul className="rows">{evidence.map(e=><li key={String(e.request)+String(e.goal)}><div><Person name={String(e.employee)} sub={String(e.goal_title)}/><p style={{margin:"6px 0 0"}}>{String(e.summary)}</p></div><span className="row-actions"><Badge tone={e.active?"success":"neutral"}>{e.active?"Linked":"Withdrawn"}</Badge><Link href={"/service-desk?ticket="+String(e.request)}>View request</Link></span></li>)}</ul></section>}
 {key==="reports"?<section className="card"><h2>Download reports</h2><p>CSV files reflect current records. Payroll amounts are in Ugandan shillings.</p><div className="worklinks">{(["payroll","attendance","performance","lifecycle","organisation","recruitment"] as Module[]).map(m=><a className="btn secondary" key={m} href={"/api/reports/"+m}>{titles[m]} CSV</a>)}</div></section>
 :<section className="card flush">{rows.length?<div className="table-wrap"><table><thead><tr>{shown.map(c=><th key={c} className={money.has(c)||numeric.has(c)?"num":undefined}>{c}</th>)}{key==="performance"&&<th>Appraisal</th>}{canApprove&&<th/>}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{shown.map(c=><td key={c} className={c==="net"?"num strong":money.has(c)||numeric.has(c)?"num":prose.has(c)?"prose":undefined}>{cell(c,r)}</td>)}{key==="performance"&&<td><RecordDownload title="Performance appraisal" name={"appraisal-"+r.id} fields={[...columns.map(c=>[c,String(r[c]??"Pending")]),...evidence.filter(e=>e.goal===r.id).map(e=>[e.active?"Service desk evidence":"Withdrawn evidence",String(e.summary)])]}/></td>}{canApprove&&<td className="num">{r.status==="Draft"&&<form action={submit}><input type="hidden" name="operation" value="approve-pay"/><input type="hidden" name="record" value={String(r.id)}/><button className="btn small">Approve</button></form>}</td>}</tr>)}</tbody></table></div>:<Empty title="No records yet">{popovers.length?"Use the actions above to add the first record.":"Records will appear here as they are created."}</Empty>}</section>}
 </main>
}


