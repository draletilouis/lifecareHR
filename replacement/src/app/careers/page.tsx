import {redirect} from "next/navigation";
import {ready,id} from "../../server/hr";
import {z} from "zod";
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
 const db=await ready();const {rows}=await db.query<{id:string;title:string;company:string;branch:string}>("select j.id,j.title,b.company,b.branch from hr_jobs j join hr_branches b on b.id=j.branch_id order by j.created_at desc");
 const {result}=await searchParams;
 return <main className="wrap"><h1>Current vacancies</h1>{result&&<p role="status">{result==="received"?"Application received.":"Check your name and email address."}</p>}
 {rows.length===0&&<p>No open vacancies.</p>}{rows.map(job=><section className="card" key={job.id}><h2>{job.title}</h2><p>{job.company} · {job.branch}</p><form action={apply}><input type="hidden" name="job" value={job.id}/><label className="field">Full name<input name="name" required maxLength={120}/></label><label className="field">Email address<input name="email" type="email" required maxLength={254}/></label><button className="btn">Apply for this position</button></form></section>)}</main>;
}