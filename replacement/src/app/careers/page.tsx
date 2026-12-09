import {redirect} from "next/navigation";
import {ready,id} from "../../server/hr";
import {z} from "zod";
import {BriefcaseBusiness,MapPin,Stethoscope} from "lucide-react";
import {AuthHeader,AuthShell} from "../auth-shell";
export const dynamic="force-dynamic";
async function apply(form:FormData){
 "use server";
 const fields=z.object({job:z.string().min(1).max(100),name:z.string().trim().min(2).max(120),email:z.string().email().max(254)}).safeParse(Object.fromEntries(form));
 if(!fields.success)redirect("/careers?result=invalid");
 const db=await ready(),v=fields.data;
 await db.transaction(async q=>{
   const inserted=await q("insert into hr_candidates(id,job_id,name,email) select $1,id,$3,$4 from hr_jobs where id=$2 on conflict(job_id,email) do nothing returning id",[id(),v.job,v.name,v.email.toLowerCase()]);
   if(inserted.rows.length)await q("insert into hr_events(action,record) values('Application submitted',$1)",[inserted.rows[0].id]);
 });
 redirect("/careers?result=received");
}
export default async function Careers({searchParams}:{searchParams:Promise<{result?:string}>}){
 const db=await ready();const {rows}=await db.query<{id:string;title:string;company:string;branch:string;posted:string}>("select j.id,j.title,b.company,b.branch,to_char(j.created_at,'DD Mon YYYY') posted from hr_jobs j join hr_branches b on b.id=j.branch_id order by j.created_at desc");
 const {result}=await searchParams;
 return <AuthShell wide headline="Build your career at Lifecare." description="Join the clinical and support teams caring for patients across West Nile. Apply in under a minute; HR will contact shortlisted candidates." features={[{icon:<Stethoscope/>,title:"Clinical & support roles",text:"Nursing, diagnostics, pharmacy, maternity and administration."},{icon:<MapPin/>,title:"Arua and beyond",text:"Positions across Lifecare Hospital branches."}]} footer="Your details are only shared with Lifecare HR">
  <AuthHeader eyebrow="Careers" title="Current vacancies" subtitle={rows.length?`${rows.length} open ${rows.length===1?"position":"positions"}. Choose one to apply.`:undefined}/>
  {result&&<p className={result==="received"?"login-demo":"login-error"} role="status" style={{margin:"0 0 18px"}}>{result==="received"?"Application received. HR will be in touch if you are shortlisted.":"Check your name and email address."}</p>}
  {rows.length===0&&<p className="login-subtitle">There are no open vacancies right now. Please check back soon.</p>}
  <div className="vacancies">{rows.map(job=><details className="vacancy" key={job.id} name="vacancy">
   <summary><span className="login-feature-icon" style={{background:"var(--l-cream)",color:"var(--l-teal)",borderColor:"var(--l-border)"}}><BriefcaseBusiness/></span><span><b>{job.title}</b><small>{job.company} · {job.branch} · Posted {job.posted}</small></span><em>Apply</em></summary>
   <form action={apply}><input type="hidden" name="job" value={job.id}/>
    <div className="login-field"><label htmlFor={"name-"+job.id}>Full name</label><div className="login-input"><input id={"name-"+job.id} name="name" required maxLength={120} autoComplete="name"/></div></div>
    <div className="login-field"><label htmlFor={"email-"+job.id}>Email address</label><div className="login-input"><input id={"email-"+job.id} name="email" type="email" required maxLength={254} autoComplete="email"/></div></div>
    <button className="login-cta"><span>Apply for this position</span></button>
   </form>
  </details>)}</div>
  <div className="login-links"><a href="/login">Staff sign in</a></div>
 </AuthShell>;
}
