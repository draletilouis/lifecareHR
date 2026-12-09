import {z} from "zod";
import {id,type Person} from "./hr";
import type {Query,Row} from "./db";
import {DutyError,hrRole,localTime,lockEmployee} from "./duty";


export const shiftLabel=(s:Row)=>localTime(s.start_at)+" – "+localTime(s.end_at);
const reason=(f:FormData,key:string)=>z.string().trim().min(3).max(500).parse(f.get(key));
async function notify(q:Query,employee:unknown,message:string){
 await q("insert into hr_notices(employee,message) values($1,$2)",[employee,message]);
}
async function lockShifts(q:Query,offered:string,wanted:string){
 const {rows}=await q("select * from hr_duty where id in ($1,$2) order by id for update",[offered,wanted]);
 const a=rows.find(s=>s.id===offered),b=rows.find(s=>s.id===wanted);
 if(!a||!b||!a.published||!b.published||new Date(String(a.start_at)).getTime()<=Date.now()||new Date(String(b.start_at)).getTime()<=Date.now())throw new DutyError("Choose two upcoming published shifts.");
 return [a,b];
}
export async function requestSwap(q:Query,u:Person,f:FormData){
 const offered=String(f.get("offered")),wanted=String(f.get("wanted")),why=reason(f,"reason");
 const [a,b]=await lockShifts(q,offered,wanted);
 if(a.employee!==u.id||b.employee===u.id)throw new DutyError("Choose your shift and a colleague’s shift.");
 await checkSwapLeave(q,a,b);
 const key=id();
 await q("insert into hr_swaps(id,requester,colleague,offered,wanted,offered_revision,wanted_revision,offered_label,wanted_label,reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",[key,u.id,b.employee,offered,wanted,a.revision,b.revision,shiftLabel(a),shiftLabel(b),why]);
 await q("insert into hr_events(actor,action,record) values($1,'Shift swap requested',$2)",[u.id,key]);
 await q("insert into hr_notices(employee,message) select id,'A shift swap is awaiting HR review.' from hr_users where active and role in ('HR','SUPER_ADMIN')");
}
export async function decideSwap(q:Query,u:Person,f:FormData){
 if(!hrRole(u))throw new DutyError("HR access required.");
 const key=String(f.get("request")),status=z.enum(["Approved","Rejected"]).parse(f.get("decision")),note=reason(f,"note");
 const r=(await q("select * from hr_swaps where id=$1 and status='Pending' for update",[key])).rows[0];
 if(!r||r.requester===u.id||r.colleague===u.id)throw new DutyError("A separate HR reviewer must decide a pending swap.");
 if(status==="Approved"){
   for(const employee of [String(r.requester),String(r.colleague)].sort())await lockEmployee(q,employee);
   const [a,b]=await lockShifts(q,String(r.offered),String(r.wanted));
   if(a.employee!==r.requester||b.employee!==r.colleague||a.revision!==r.offered_revision||b.revision!==r.wanted_revision)throw new DutyError("A shift has changed. Reject this request and ask for a new one.");
   await checkSwapLeave(q,a,b);
   for(const [incoming,outgoing] of [[a,b],[b,a]]){
     const conflict=await q("select id from hr_duty where employee=$1 and id<>$2 and start_at<$4 and end_at>$3",[outgoing.employee,outgoing.id,incoming.start_at,incoming.end_at]);
     if(conflict.rows.length)throw new DutyError("The swap overlaps another scheduled shift.");
   }
   await q("set constraints hr_unique_shift deferred");
   await q("update hr_duty set employee=case when id=$1 then $3 else $4 end,series=null,proposed_start=null,proposed_end=null,proposed_grace=null,detach_series=false,revision=revision+1 where id in ($1,$2)",[a.id,b.id,b.employee,a.employee]);
 }
 await q("update hr_swaps set status=$2,reviewer=$3,reviewed=now(),note=$4 where id=$1",[key,status,u.id,note]);
 await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[u.id,"Shift swap "+status.toLowerCase(),key]);
 for(const [employee,shift] of [[r.requester,r.wanted_label],[r.colleague,r.offered_label]])await notify(q,employee,"Shift swap "+status.toLowerCase()+". "+(status==="Approved"?"Your new shift: "+shift+". ":"")+note);
}
async function checkSwapLeave(q:Query,a:Row,b:Row){
 const conflict=await q("select 1 where hr_on_leave($1,$2,$3) or hr_on_leave($4,$5,$6)",[a.employee,b.start_at,b.end_at,b.employee,a.start_at,a.end_at]);
 if(conflict.rows.length)throw new DutyError("The swap overlaps approved leave.");
}
