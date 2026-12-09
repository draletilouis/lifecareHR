import {z} from "zod";
import type {Query} from "./db";
import {id,type Person} from "./hr";

export class DutyError extends Error {}
export const localTime=(value:unknown)=>value?new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Kampala",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(String(value))):"—";
export const hrRole=(u:Person)=>u.role==="HR"||u.role==="SUPER_ADMIN";
export function timestamp(input:FormDataEntryValue|null){
  const raw=z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/).parse(input);
  z.string().date().parse(raw.slice(0,10));
  const date=new Date(raw+":00+03:00");if(!Number.isFinite(+date))throw new DutyError("Enter a valid Kampala time.");
  return date;
}
export async function lockEmployee(q:Query,employee:string){
  if(!(await q("select id from hr_users where id=$1 and active for update",[employee])).rows.length)throw new DutyError("Employee unavailable.");
}
async function event(q:Query,actor:string,action:string,record:string){
  await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[actor,action,record]);
}
export async function lockDepartmentEmployee(q:Query,u:Person,employee:string){
  if(u.role!=="MANAGER")throw new DutyError("Department head access required.");
  const match=await q("select id from hr_users where id=$1 and active and department=$2 and branch_id=$3 for update",[employee,u.department,u.branch_id]);
  if(!match.rows.length)throw new DutyError("Choose an active employee in your department and branch.");
}
export async function schedule(q:Query,u:Person,f:FormData){
  if(u.role!=="MANAGER")throw new DutyError("Department head access required.");
  const staff=String(f.get("employee")),start=timestamp(f.get("start")),end=timestamp(f.get("end"));
  const grace=z.coerce.number().int().min(0).max(120).parse(f.get("grace"));
  if(+end<=+start||+end-+start>86400000)throw new DutyError("Shifts must end after they start and last at most 24 hours.");
  await lockDepartmentEmployee(q,u,staff);
  if((await q("select id from hr_duty where employee=$1 and start_at<$3 and end_at>$2",[staff,start,end])).rows.length)throw new DutyError("This employee already has an overlapping shift.");
  const key=id();await q("insert into hr_duty(id,employee,start_at,end_at,grace,created_by,published) values($1,$2,$3,$4,$5,$6,false)",[key,staff,start,end,grace,u.id]);
  // Staff are notified when the In-Charge approves the submitted roster.
  await event(q,u.id,"Duty scheduled",key);
}
export async function requestCorrection(q:Query,u:Person,f:FormData){
  const start=timestamp(f.get("start")),end=timestamp(f.get("end")),reason=z.string().trim().min(3).max(500).parse(f.get("reason"));
  if(+end<=+start||+end>Date.now()||+end-+start>86400000)throw new DutyError("Enter a completed work period of up to 24 hours.");
  await lockEmployee(q,u.id);
  const punch=String(f.get("punch")||"");
  const source=punch?(await q("select started,ended from hr_time where employee=$1 and id=$2",[u.id,punch])).rows[0]:null;
  if(punch&&!source)throw new DutyError("Original punch unavailable.");
  const key=id();
  await q(`insert into hr_punch_requests(id,employee,punch,original_start,original_end,requested_start,requested_end,reason)
    values($1,$2,$3,(select started from hr_time where id=$3),(select ended from hr_time where id=$3),$4,$5,$6)`,[key,u.id,punch||null,start,end,reason]);
  await event(q,u.id,"Punch correction requested",key);
  await q("insert into hr_notices(employee,message) select id,'A missed punch needs HR review.' from hr_users where active and role in ('HR','SUPER_ADMIN') and id<>$1",[u.id]);
}
export async function decide(q:Query,u:Person,f:FormData){
  if(!hrRole(u))throw new DutyError("HR access required.");
  const key=String(f.get("request")),status=z.enum(["Approved","Rejected"]).parse(f.get("decision")),note=z.string().trim().min(3).max(500).parse(f.get("note"));
  const r=(await q("select * from hr_punch_requests where id=$1 and status='Pending' for update",[key])).rows[0];
  if(!r||r.employee===u.id)throw new DutyError("Only a different reviewer can decide a pending request.");
  let applied=null;
  if(status==="Approved"){
    await lockEmployee(q,String(r.employee));
    if((await q("select id from hr_time where employee=$1 and id is distinct from $2 and started<$4 and coalesce(ended,'infinity')>$3",[r.employee,r.punch,r.requested_start,r.requested_end])).rows.length)throw new DutyError("This correction overlaps another work period.");
    applied=r.punch||id();
    if(r.punch){
      const changed=await q("update hr_time set started=$2,ended=$3 where id=$1 and started=(select original_start from hr_punch_requests where id=$4) and ended is not distinct from (select original_end from hr_punch_requests where id=$4) returning id",[r.punch,r.requested_start,r.requested_end,key]);
      if(!changed.rows.length)throw new DutyError("The original punch changed. Reject this request and ask for a fresh correction.");
    }else await q("insert into hr_time(id,employee,started,ended) values($1,$2,$3,$4)",[applied,r.employee,r.requested_start,r.requested_end]);
  }
  await q("update hr_punch_requests set status=$2,note=$3,reviewer=$4,reviewed=now(),applied_punch=$5 where id=$1",[key,status,note,u.id,applied]);
  await event(q,u.id,"Punch correction "+status.toLowerCase(),key);
  await q("insert into hr_notices(employee,message) values($1,$2)",[r.employee,"Your missed punch correction was "+status.toLowerCase()+"."]);
}
