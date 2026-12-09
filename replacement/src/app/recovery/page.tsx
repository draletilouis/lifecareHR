import {randomBytes,createHash} from "node:crypto";
import {redirect} from "next/navigation";
import {ready,hashPassword} from "../../server/hr";
import {z} from "zod";
import {KeyRound,Mail} from "lucide-react";
import {AuthHeader,AuthShell} from "../auth-shell";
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
  const note=message==="offline"?"Email recovery is unavailable. Contact HR.":message==="expired"?"This link has expired. Request a new one.":message?"If your email matches an account, you will receive a link.":null;
  return <AuthShell headline="Get back into your workspace." description="Reset links are emailed to your registered work address and expire after 30 minutes. Using one signs you out everywhere else." features={[]} footer="Reset links expire after 30 minutes">
    <AuthHeader eyebrow="Password recovery" title={token?<>Choose a new<br/>password</>:<>Reset your<br/>password</>} subtitle={token?"Use at least 12 characters.":"Enter your work email and we'll send you a reset link."}/>
    <form action={token?reset:requestReset}>
      {token?<><input type="hidden" name="token" value={token}/><div className="login-field"><label htmlFor="password">New password</label><p className="login-hint">At least 12 characters.</p><div className="login-input"><input id="password" type="password" minLength={12} maxLength={128} name="password" autoComplete="new-password" required/><span className="login-input-icon" aria-hidden><KeyRound/></span></div></div></>
      :<div className="login-field"><label htmlFor="email">Work email</label><p className="login-hint">The email address HR registered for you.</p><div className="login-input"><input id="email" type="email" name="email" placeholder="you@lifecare.example" autoComplete="username" required/><span className="login-input-icon" aria-hidden><Mail/></span></div></div>}
      <button className="login-cta"><span>{token?"Save new password":"Email me a reset link"}</span></button>
      {note&&<p className={message==="sent"?"login-demo":"login-error"} role="status" style={{marginTop:14}}>{note}</p>}
    </form>
    <div className="login-links"><a href="/login">← Back to sign in</a></div>
  </AuthShell>;
}
