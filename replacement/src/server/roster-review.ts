import {z} from "zod";
import type {Query} from "./db";
import {id,type Person} from "./hr";
import {DutyError,localTime} from "./duty";
import {offsetDay} from "./planner";

export function bounds(day:string,period:string){
 const start=period==="month"?day.slice(0,7)+"-01":period==="week"?offsetDay(day,-((new Date(day).getUTCDay()+6)%7)):day;
 const next=period==="month"?offsetDay(start,32).slice(0,7)+"-01":offsetDay(start,period==="week"?7:1);
 return {start,end:offsetDay(next,-1)};
}
async function office(q:Query){
 return (await q("select a.approver from hr_roster_office a join hr_users u on u.id=a.approver where u.active for update of a")).rows[0]?.approver;
}
export async function designate(q:Query,u:Person,f:FormData){
 if(u.role!=="SUPER_ADMIN")throw new DutyError("Administrator access required.");
 const chosen=String(f.get("approver"));
 const result=await q("update hr_roster_office set approver=$1 where exists(select 1 from hr_users where id=$1 and active) returning approver",[chosen]);
 if(!result.rows.length)throw new DutyError("Choose an active employee.");
 await q("insert into hr_events(actor,action,record) values($1,'Roster In-Charge designated',$2)",[u.id,chosen]);
 await q("insert into hr_notices(employee,message) values($1,'You are the hospital roster In-Charge. Open Roster approvals to review submissions.')",[chosen]);
}
export async function submitPeriod(q:Query,u:Person,f:FormData){
 if(u.role!=="MANAGER")throw new DutyError("Department head access required.");
 const approver=await office(q);
 if(!approver||approver===u.id)throw new DutyError("A separate active hospital In-Charge must be designated.");
 const period=z.enum(["day","week","month"]).parse(f.get("view"));
 const {start,end}=bounds(z.string().date().parse(f.get("day")),period);
 const key=id();
 await q("insert into hr_roster_submissions(id,department,branch,period,first_day,last_day,submitted_by) values($1,$2,$3,$4,$5,$6,$7)",[key,u.department,u.branch_id,period,start,end,u.id]);
 const lines=await q(`insert into hr_roster_items(submission,duty,employee,start_at,end_at,grace,revision)
 select $1,d.id,d.employee,coalesce(d.proposed_start,d.start_at),coalesce(d.proposed_end,d.end_at),coalesce(d.proposed_grace,d.grace),d.revision
 from hr_duty d join hr_users e on e.id=d.employee where e.active and e.department=$2 and e.branch_id=$3
 and (not published or proposed_start is not null) and (d.start_at at time zone 'Africa/Kampala')::date between $4 and $5
 and not exists(select 1 from hr_roster_items i join hr_roster_submissions s on s.id=i.submission where i.duty=d.id and s.status='Submitted')
 order by d.id for update of d returning duty`,[key,u.department,u.branch_id,start,end]);
 if(!lines.rows.length)throw new DutyError("There are no unsubmitted shifts or changes in this period.");
 await q("insert into hr_events(actor,action,record) values($1,'Roster submitted',$2)",[u.id,key]);
 await q("insert into hr_notices(employee,message) values($1,$2)",[approver,u.department+" submitted a "+period+" roster for "+start+" through "+end+"."]);
}
export async function decidePeriod(q:Query,u:Person,f:FormData){
 if(await office(q)!==u.id)throw new DutyError("Only the designated hospital In-Charge can decide.");
 const key=String(f.get("submission")),decision=z.enum(["Approved","Returned"]).parse(f.get("decision"));
 const comments=z.string().trim().max(1000).parse(f.get("comments")||"");
 if(decision==="Returned"&&!comments)throw new DutyError("Enter a comment explaining what needs revision.");
 const s=(await q("select *,to_char(first_day,\'YYYY-MM-DD\') first_label from hr_roster_submissions where id=$1 and status='Submitted' for update",[key])).rows[0];
 if(!s||s.submitted_by===u.id)throw new DutyError("Submission unavailable for review.");
 const items=(await q("select * from hr_roster_items where submission=$1 order by employee,duty",[key])).rows;
 if(decision==="Approved"){
  for(const employee of new Set(items.map(i=>i.employee))){
   const ok=await q("select id from hr_users where id=$1 and active and department=$2 and branch_id=$3 for update",[employee,s.department,s.branch]);
   if(!ok.rows.length)throw new DutyError("Staff assignment changed. Return the roster for revision.");
  }
  const changes=new Map<unknown,string[]>();
  for(const i of items){
   const current=(await q("select * from hr_duty where id=$1 for update",[i.duty])).rows[0];
   if(current?.published){
    const notes=changes.get(i.employee)||[];
    notes.push("Shift changed from "+localTime(current.start_at)+" – "+localTime(current.end_at)+" to "+localTime(i.start_at)+" – "+localTime(i.end_at)+" (grace "+i.grace+" min).");changes.set(i.employee,notes);
   }
   if(!current||current.employee!==i.employee||current.revision!==i.revision)throw new DutyError("A submitted shift changed. Return the roster for revision.");
  }
  await q("set constraints hr_unique_shift deferred");
  for(const i of items){
   await q(`update hr_duty set start_at=$2,end_at=$3,grace=$4,published=true,series=case when detach_series then null else series end,
    proposed_start=null,proposed_end=null,proposed_grace=null,detach_series=false,revision=revision+1 where id=$1`,[i.duty,i.start_at,i.end_at,i.grace]);
  }
  const clash=await q(`select 1 from hr_roster_items i join hr_duty a on a.id=i.duty join hr_duty b on b.employee=a.employee and b.id<>a.id and b.start_at<a.end_at and b.end_at>a.start_at where i.submission=$1 limit 1`,[key]);
  if(clash.rows.length)throw new DutyError("Overlapping shifts. Return the roster for revision.");
  for(const employee of new Set(items.map(i=>i.employee)))await q("insert into hr_notices(employee,message) values($1,$2)",[employee,"Roster published: "+s.department+" · "+s.period+" starting "+s.first_label+". Check your approved shifts in Roster planner. "+(changes.get(employee)||[]).join(" ")]);
 }
 await q("update hr_roster_submissions set status=$2,reviewed_by=$3,reviewed_at=now(),comments=$4 where id=$1",[key,decision,u.id,comments]);
 await q("insert into hr_notices(employee,message) values($1,$2)",[s.submitted_by,"Roster "+decision.toLowerCase()+" for "+s.first_label+". "+comments]);
 await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[u.id,"Roster "+decision.toLowerCase(),key]);
}

