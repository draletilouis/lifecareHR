import {randomBytes,createHash} from "node:crypto";
import {redirect} from "next/navigation";
import {ready,hashPassword} from "../../server/hr";
import {z} from "zod";
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");
async function requestReset(form:FormData){
  "use server";
  const email=z.string().email().parse(form.get("email")).toLowerCase();
  const db=await ready();
  if(!process.env.APP_URL||!process.env.RESEND_API_KEY||!process.env.EMAIL_FROM)redirect("/recovery?message=offline");
  const token=randomBytes(32).toString("hex");
  const issued=await db.query(`insert into hr_reset(user_id,digest,expires)
    select id,$2,now()+interval '30 minutes' from hr_users where active and email=$1
    on conflict(user_id) do update set digest=excluded.digest,expires=excluded.expires
    where hr_reset.expires < now()+interval '28 minutes' returning user_id`,[email,digest(token)]);
  if(issued.rows.length){
    const url=new URL("/recovery",process.env.APP_URL);url.searchParams.set("token",token);
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:process.env.EMAIL_FROM,to:[email],subject:"Reset your Lifecare HR password",text:"Open this link within 30 minutes: "+url})});
    if(!response.ok)console.error("Password reset delivery failed",response.status);
  }
  redirect("/recovery?message=sent");
}
async function reset(form:FormData){
  "use server";
  const password=z.string().min(12).max(128).parse(form.get("password"));
  const db=await ready();
  const changed=await db.transaction(async query=>{
    const {rows}=await query<{user_id:string}>("delete from hr_reset where digest=$1 and expires>now() returning user_id",[digest(String(form.get("token")))]);
    if(!rows.length)return false;
    await query("update hr_users set password_hash=$2 where id=$1",[rows[0].user_id,hashPassword(password)]);
    await query("delete from hr_sessions where user_id=$1",[rows[0].user_id]);return true;
  });
  redirect(changed?"/login":"/recovery?message=expired");
}
export default async function Recovery({searchParams}:{searchParams:Promise<{token?:string;message?:string}>}){
  const {token,message}=await searchParams;
  return <main className="wrap" style={{maxWidth:520}}><h1>Reset password</h1><form className="card" action={token?reset:requestReset}>
    {token?<><input type="hidden" name="token" value={token}/><label className="field">New password<input type="password" minLength={12} maxLength={128} name="password" required/></label></>:<label className="field">Work email<input type="email" name="email" required/></label>}
    <button className="btn">{token?"Save password":"Email reset link"}</button>
    {message&&<p role="status">{message==="offline"?"Email recovery is unavailable. Contact HR.":message==="expired"?"This link has expired. Request a new one.":"If your email matches an account, you will receive a link."}</p>}</form></main>
}