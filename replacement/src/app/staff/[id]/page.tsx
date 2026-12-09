import {RecordDownload} from "../../record-download";
import {notFound,redirect} from "next/navigation";
import {z} from "zod";
import {ready,requireUser} from "../../../server/hr";
const extra = ["employeeId","gender","dateOfBirth","nationalId","employmentType","startDate","status","bankDetails","profilePhoto"] as const;
const labels = ["Employee number","Gender","Date of birth","National ID","Employment type","Start date","Employment status","Bank details","Profile photo URL"];
const roles=["STAFF","MANAGER","HR","SUPER_ADMIN"] as const;
const types=["ANNUAL","SICK","MATERNITY","PATERNITY","COMPASSIONATE","UNPAID"] as const;
async function save(form:FormData){
  "use server";
  const actor=await requireUser(["SUPER_ADMIN","HR"]);const db=await ready();
  const field=(key:string)=>z.string().trim().max(300).parse(form.get(key));
  const details=Object.fromEntries(extra.map(key=>[key,field(key)]));
  const target=field("id");
  const role=actor.role==="SUPER_ADMIN"?z.enum(roles).parse(field("role")):null;
  const active=!["TERMINATED","SUSPENDED"].includes(details.status);
  if(actor.id===target&&(!active||role&&role!==actor.role))throw new Error("Another administrator must change your access.");
  await db.transaction(async query=>{
    const locked=await query("select id from hr_users where id=$1 and ($2='SUPER_ADMIN' or role<>'SUPER_ADMIN') for update",[target,actor.role]);
    if(!locked.rows.length)throw new Error("Access denied");
    await query(`update hr_users set first_name=$2,last_name=$3,email=$4,department=$5,job_title=$6,details=$7,active=$8,role=coalesce($9,role) where id=$1`,
      [target,field("first_name"),field("last_name"),z.string().email().parse(field("email")).toLowerCase(),field("department"),field("job_title"),JSON.stringify(details),active,role]);
    if(!active)await query("delete from hr_sessions where user_id=$1",[target]);
  });redirect("/staff");
}
async function allowance(form:FormData){
  "use server";await requireUser(["HR","SUPER_ADMIN"]);const db=await ready();
  const staff=String(form.get("id"));const year=z.coerce.number().int().min(2000).max(2100).parse(form.get("year"));
  await db.query("insert into hr_allowance values($1,$2,$3,$4) on conflict(staff_id,year,type) do update set days=excluded.days",[staff,year,z.string().min(1).parse(form.get("type")),z.coerce.number().int().min(0).max(366).parse(form.get("days"))]);
  redirect("/staff/"+staff+"?saved=1");
}
export default async function RecordPage({params}:{params:Promise<{id:string}>}){
  const actor=await requireUser(["HR","SUPER_ADMIN"]);const {id}=await params;const db=await ready();
  const policies=await db.query<{type:string}>("select type from hr_leave_policy order by type");const {rows:[p]}=await db.query<{first_name:string;last_name:string;email:string;department:string;job_title:string;role:string;details:Record<string,string>}>("select first_name,last_name,email,department,job_title,role,details from hr_users where id=$1 and ($2='SUPER_ADMIN' or role<>'SUPER_ADMIN')",[id,actor.role]);if(!p)notFound();
  return <main className="wrap"><h1>{p.first_name} {p.last_name}</h1><RecordDownload title="Employment record" name={"employee-"+id} fields={[["Name",p.first_name+" "+p.last_name],["Department",p.department],["Position",p.job_title],["Email",p.email],...extra.map((k,i)=>[labels[i],String(p.details[k]||"")])]}/><form action={save} className="card"><input type="hidden" name="id" value={id}/><h2>Employment record</h2><div className="grid">
    {(["first_name","last_name","email","department","job_title"] as const).map((key,i)=><label className="field" key={key}>{["First name","Last name","Email","Department","Job title"][i]}<input required name={key} defaultValue={p[key]}/></label>)}
    {extra.map((key,i)=><label className="field" key={key}>{labels[i]}{key==="status"||key==="employmentType"?<select name={key} defaultValue={p.details[key]}>{(key==="status"?["ACTIVE","ON_LEAVE","SUSPENDED","TERMINATED"]:["PERMANENT","CONTRACT","CASUAL"]).map(x=><option key={x}>{x}</option>)}</select>:<input name={key} type={["dateOfBirth","startDate"].includes(key)?"date":key==="profilePhoto"?"url":"text"} defaultValue={p.details[key]}/>}</label>)}
    {actor.role==="SUPER_ADMIN"&&<label className="field">Role<select name="role" defaultValue={p.role}>{roles.map(x=><option key={x}>{x}</option>)}</select></label>}</div>
    <button className="btn">Save employment record</button></form>
    <form action={allowance} className="card"><h2>Yearly leave allowance</h2><input type="hidden" name="id" value={id}/><div className="grid"><label className="field">Year<input type="number" name="year" defaultValue={new Date().getFullYear()} required/></label><label className="field">Type<select name="type">{policies.rows.map(x=><option key={x.type}>{x.type}</option>)}</select></label><label className="field">Allocated days<input name="days" type="number" min={0} max={366} required/></label></div><button className="btn">Set allowance</button></form></main>
}
