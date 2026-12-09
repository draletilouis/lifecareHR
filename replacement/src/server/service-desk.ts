import {z} from "zod";
import {id,type Person} from "./hr";
import type {Query,Row} from "./db";
import {privileged} from "./operations";
import {DutyError} from "./duty";

export type Ticket=Row & {id:string;requester:string;owner:string|null;department:string;branch:string;team_queue:boolean;status:string;revision:number;title:string;description:string};
export function permissions(t:Ticket,u:Person){
 const team=t.department===u.department&&t.branch===u.branch_id, lead=privileged(u)||(team&&u.role==="MANAGER");
 const owner=t.owner===u.id,requester=t.requester===u.id;
 const finished=t.status==="Resolved"||t.status==="Closed";
 return {
  view:owner||requester||lead||(team&&t.team_queue),
  accept:t.status==="New"&&(owner||(!t.owner&&team&& !requester)),
  work:owner&&(t.status==="In progress"||t.status==="Waiting"),
  route:!finished&&(lead||owner), confirm:requester&&t.status==="Resolved",
  link:finished&&(owner||privileged(u))
 };
}
const field=(f:FormData,key:string,max=800)=>z.string().trim().min(1).max(max).parse(f.get(key));
const due=(f:FormData,key:string)=>z.string().date().parse(f.get(key));
function check(ok:unknown,message:string):asserts ok{if(!ok)throw new DutyError(message)}
const staffSql="select id,department,branch_id,concat_ws(' ',first_name,last_name) name,hr_on_leave(id,now(),now()+interval '1 second') away from hr_users where active and id=$1";
async function record(q:Query,t:Ticket,u:Person,action:string,note:string){
 await q("insert into hr_service_history(request,actor,action,note) values($1,$2,$3,$4)",[t.id,u.id,action,note]);
 await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[u.id,"Service desk · "+action,t.id]);
}
async function notify(q:Query,t:Ticket,actor:string,action:string){
 await q(`insert into hr_notices(employee,message) select id,$1 from hr_users where active and id<>$2
 and (id=$3 or id=$4 or ($5::boolean and branch_id=$6 and department=$7))`,
 ["Service desk · "+action+": "+t.title,actor,t.requester,t.owner,!t.owner&&t.team_queue,t.branch,t.department]);
}
export async function saveTicket(q:Query,u:Person,f:FormData){
 const action=field(f,"action");
 if(action==="create"){
  const dest=field(f,"destination"),title=field(f,"title",120),description=field(f,"description"),requested=due(f,"requested_due");
  let owner=null,branch=u.branch_id,department="",note="";
  if(dest.startsWith("person:")){
   const s=(await q(staffSql,[dest.slice(7)])).rows[0];check(s&&s.id!==u.id,"Choose another active colleague.");
   department=String(s.department);branch=s.branch_id;
   if(!s.away)owner=s.id;else note="The selected colleague is on leave. Routed to the department queue.";
  }else{
   check(dest.startsWith("team:"),"Choose a colleague or department.");department=dest.slice(5);
  }
  if(!owner)check((await q("select id from hr_users where active and department=$1 and branch_id=$2 and id<>$3 limit 1",[department,branch,u.id])).rows.length,"No other active staff in this team.");
  const t=(await q<Ticket>("insert into hr_service_requests(id,requester,owner,branch,department,team_queue,title,description,requested_due) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *",[id(),u.id,owner,branch,department,!owner,title,description,requested])).rows[0];
  await record(q,t,u,"Requested",note||"Sent to "+department+".");await notify(q,t,u.id,"New request");return t.id;
 }
 const t=(await q<Ticket>("select * from hr_service_requests where id=$1 for update",[field(f,"ticket")])).rows[0];
 check(t&&permissions(t,u).view,"Request unavailable.");
 check(t.revision===Number(f.get("revision")),"This request has changed. Refresh before trying again.");
 const p=permissions(t,u);let status=t.status,owner=t.owner,agreed=t.agreed_due,team=t.team_queue;
 let note="",event="";
 if(action==="accept"){
  check(p.accept,"This request cannot be accepted.");check(!(await q(staffSql,[u.id])).rows[0]?.away,"You are on approved leave.");
  agreed=due(f,"agreed_due");owner=u.id;status="In progress";event="Accepted";note="Agreed due date: "+agreed;
 }else if(action==="assign"){
  check(p.route,"Assignment unavailable.");const s=(await q(staffSql,[field(f,"assignee")])).rows[0];
  check(s&&!s.away&&s.id!==t.requester&&s.id!==t.owner&&s.department===t.department&&s.branch_id===t.branch,"Choose an available colleague in the receiving team.");
  owner=String(s.id);status="New";agreed=null;event="Reassigned";note="Assigned to "+s.name+". "+field(f,"note");
 }else if(["wait","resume","resolve"].includes(action)){
  check(p.work&&(action!=="wait"||status==="In progress")&&(action!=="resume"||status==="Waiting"),"This update is unavailable.");
  status=action==="wait"?"Waiting":action==="resume"?"In progress":"Resolved";event=status;note=field(f,"note");
 }else if(action==="confirm"||action==="reopen"){
  check(p.confirm,"Only the requester can confirm or reopen a resolution.");status=action==="confirm"?"Closed":"In progress";event=action==="confirm"?"Confirmed":"Reopened";note=action==="confirm"?"Requester confirmed delivery.":field(f,"note");
  if(action==="reopen")await q("update hr_service_evidence set active=false where request=$1",[t.id]);
 }else if(action==="link"){
  check(p.link,"Only resolved work can be linked by its owner or HR.");const goal=(await q("select id,goal from hr_reviews where id=$1 and employee=$2 and reviewer is null for update",[field(f,"goal"),t.owner])).rows[0];
  check(goal,"Select an open goal belonging to the assignee.");const summary=field(f,"summary");
  const result=await q("insert into hr_service_evidence(request,goal,summary,linked_by) values($1,$2,$3,$4) on conflict(request,goal) do update set active=true,summary=excluded.summary,linked_by=excluded.linked_by,linked=now() where not hr_service_evidence.active returning request",[t.id,goal.id,summary,u.id]);
  check(result.rows.length,"This request is already linked to that goal.");event="Evidence linked";note="Linked to an appraisal goal.";
 }else throw new DutyError("Unknown action.");
 const updated=(await q<Ticket>("update hr_service_requests set owner=$2,status=$3,agreed_due=$4,team_queue=$5,revision=revision+1,updated=now() where id=$1 returning *",[t.id,owner,status,agreed,team])).rows[0];
 await record(q,updated,u,event,note);
 if(action!=="link")await notify(q,updated,u.id,event);
 if(action==="assign"&&t.owner&&t.owner!==u.id)await q("insert into hr_notices(employee,message) values($1,$2)",[t.owner,"Service desk · Reassigned: "+t.title]);
 return t.id;
}
