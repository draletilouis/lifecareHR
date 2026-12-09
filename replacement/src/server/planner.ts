import {z} from "zod";
import {lockDepartmentEmployee,DutyError,timestamp} from "./duty";
import {id,type Person} from "./hr";
import type {Query} from "./db";

export function offsetDay(day:string,delta:number){
  const date=new Date(day+"T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+delta);
  return date.toISOString().slice(0,10);
}
function times(day:string,f:FormData){
  const parse=(field:string)=>z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).parse(f.get(field));
  const start=parse("arrival"),end=parse("departure");
  if(start===end)throw new DutyError("Choose distinct start and end times.");
  return [timestamp(day+"T"+start),timestamp((end<start?offsetDay(day,1):day)+"T"+end)];
}
const graceMinutes=(f:FormData)=>z.coerce.number().int().min(0).max(120).parse(f.get("grace"));
async function checkSlot(q:Query,employee:string,start:Date,end:Date,excluded:string[]){
  const conflict=await q("select id from hr_duty where employee=$1 and start_at<$3 and end_at>$2 and not(id=any($4::text[])) limit 1",[employee,start,end,excluded]);
  if(conflict.rows.length)throw new DutyError("Overlapping shift on "+new Date(+start+10800000).toISOString().slice(0,10)+". No shifts were saved.");
}
export async function plan(q:Query,user:Person,f:FormData){
  if(user.role!=="MANAGER")throw new DutyError("Department head access required.");
  const from=z.string().date().parse(f.get("from")),through=z.string().date().parse(f.get("through"));
  if(through<from||through>offsetDay(from,365))throw new DutyError("Choose a range of up to one year.");
  const weekdays=z.array(z.coerce.number().int().min(0).max(6)).min(1).parse(f.getAll("weekday"));
  const employees=[...new Set(z.array(z.string().min(1)).min(1).parse(f.getAll("employee")))].sort();
  const every=z.coerce.number().int().min(1).max(4).parse(f.get("interval"));
  const grace=graceMinutes(f);
  const mondayOffset=(new Date(from).getUTCDay()+6)%7;
  const slots=[];
  for(let day=from,i=0;day<=through;day=offsetDay(day,1),i++){
    if(Math.floor((i+mondayOffset)/7)%every===0&&weekdays.includes(new Date(day).getUTCDay()))slots.push(times(day,f));
  }
  if(!slots.length)throw new DutyError("No selected weekdays occur in that range.");
  for(const employee of employees){
    await lockDepartmentEmployee(q,user,employee);
    const series=id();
    for(const [start,end] of slots){
      await checkSlot(q,employee,start,end,[]);
      await q("insert into hr_duty(id,employee,start_at,end_at,grace,created_by,series) values($1,$2,$3,$4,$5,$6,$7)",[id(),employee,start,end,grace,user.id,series]);
    }
    await q("insert into hr_events(actor,action,record) values($1,'Recurring duty scheduled',$2)",[user.id,series]);
  }
}
export async function edit(q:Query,user:Person,f:FormData){
  if(user.role!=="MANAGER")throw new DutyError("Department head access required.");
  const key=String(f.get("shift")),scope=z.enum(["one","following"]).parse(f.get("scope"));
  const employee=(await q("select employee from hr_duty where id=$1",[key])).rows[0]?.employee;
  if(!employee)throw new DutyError("Shift unavailable.");
  await lockDepartmentEmployee(q,user,String(employee));
  const r=(await q("select * from hr_duty where id=$1 for update",[key])).rows[0];
  if(!r||r.employee!==employee)throw new DutyError("This shift changed. Reopen the planner before editing.");
  if(Number(f.get("revision"))!==r.revision)throw new DutyError("This shift changed. Reopen it before editing.");
  const rows=scope==="following"&&r.series?(await q("select * from hr_duty where series=$1 and start_at>=$2 order by start_at for update",[r.series,r.start_at])).rows:[r];
  const excluded=rows.map(s=>String(s.id)),grace=graceMinutes(f);
  for(const shift of rows){
    const day=new Date(new Date(String(shift.start_at)).getTime()+10800000).toISOString().slice(0,10);
    const [start,end]=times(day,f);
    await checkSlot(q,String(employee),start,end,excluded);
    if((await q("select 1 from hr_roster_items i join hr_roster_submissions s on s.id=i.submission where i.duty=$1 and s.status='Submitted'",[shift.id])).rows.length)throw new DutyError("This shift is awaiting review.");
    if((await q("select hr_on_leave($1,$2,$3) unavailable",[employee,start,end])).rows[0].unavailable)throw new DutyError("This shift overlaps approved leave.");
    if(shift.published){
      await q("update hr_duty set proposed_start=$2,proposed_end=$3,proposed_grace=$4,detach_series=$5,revision=revision+1 where id=$1",[shift.id,start,end,grace,scope==="one"]);
    }else{
      await q("update hr_duty set start_at=$2,end_at=$3,grace=$4,series=$5,revision=revision+1 where id=$1",[shift.id,start,end,grace,scope==="one"?null:r.series]);
    }
    await q("insert into hr_events(actor,action,record) values($1,'Duty shift edited',$2)",[user.id,shift.id]);
  }
}
