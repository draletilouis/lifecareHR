import {DeductionFields} from "../../deduction-fields";
import {ExportCsv} from "../../export-csv";
import {RecordDownload} from "../../record-download";
import Link from "next/link";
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
 return <main className="wrap"><h1>{titles[key]}</h1>{key==="attendance"&&<div className="worklinks"><Link className="btn" href="/roster">Duty roster</Link><Link className="btn" href="/corrections">Missed punch corrections</Link></div>}{key==="recruitment"&&<Link href="/careers">View public vacancies</Link>}
 {result&&<p role="status">{result==="saved"?"Saved.":"Unable to save. Check the values, current stage and your approval permissions."}</p>}
 {key==="performance"&&evidence.length>0&&<section className="card"><h2>Service desk evidence</h2>{evidence.map(e=><article key={String(e.request)+String(e.goal)}><strong>{String(e.employee)} · {String(e.goal_title)}</strong><p>{String(e.summary)}</p><p>{e.active?"Linked":"Withdrawn after reopening"} · <Link href={"/service-desk?ticket="+String(e.request)}>View request</Link></p></article>)}</section>}
 {key==="reports"?<section className="card"><h2>Download reports</h2><p>CSV files reflect current records. Payroll amounts are in Ugandan shillings.</p><div className="worklinks">{(["payroll","attendance","performance","lifecycle","organisation","recruitment"] as Module[]).map(m=><a className="btn" key={m} href={"/api/reports/"+m}>{titles[m]} CSV</a>)}</div></section>:<section className="card">{rows.length>0&&key!=="inbox"&&<ExportCsv name={key+"-register"} headers={columns} rows={rows.map(r=>columns.map(c=>String(r[c]??"")))}/>}<h2>{key==="inbox"?"Your messages":"Register"}</h2>{rows.length?<div style={{overflowX:"auto"}}><table><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}{key==="performance"&&<th>Appraisal</th>}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}>{columns.map(c=><td key={c}>{key==="payroll"&&c==="period"?<Link href={"/statements/"+r.id}>{String(r[c])} · Statement</Link>:String(r[c]??"—")}</td>)}{key==="performance"&&<td><RecordDownload title="Performance appraisal" name={"appraisal-"+r.id} fields={[...columns.map(c=>[c,String(r[c]??"Pending")]),...evidence.filter(e=>e.goal===r.id).map(e=>[e.active?"Service desk evidence":"Withdrawn evidence",String(e.summary)])]}/></td>}</tr>)}</tbody></table></div>:<p>No records yet.</p>}</section>}
 <div className="form-cards">{forms.map(([op,title,fields])=><form className="card" action={submit} key={op}><h2>{title}</h2><input type="hidden" name="operation" value={op}/>{fields.map(([name,label,kind])=>name==="deduction"?<DeductionFields key={name}/>:<label key={name} className="field">{label}{Array.isArray(kind)?<select name={name} required>{kind.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>:<input name={name} type={kind||"text"} required maxLength={500} min={kind==="number"?0:undefined}/>}</label>)}<button className="btn">{title}</button></form>)}</div></main>
}


