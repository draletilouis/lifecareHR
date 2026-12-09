import type {Query} from "./db";
import {id,type Person} from "./hr";
import {readDeductions} from "./payroll";
import {z} from "zod";
export const modules=["payroll","attendance","performance","recruitment","lifecycle","organisation","reports","inbox","audit","leave-policy"] as const;
export type Module=typeof modules[number];
export const privileged=(user:Person)=>["SUPER_ADMIN","HR"].includes(user.role);
export async function perform(query:Query,user:Person,data:FormData){
  const text=(name:string)=>z.string().trim().min(1).max(500).parse(data.get(name));
  const number=(name:string)=>z.coerce.number().finite().int().min(0).max(99999999999).parse(text(name));
  const date=(name:string)=>z.string().date().parse(text(name));
  const operation=text("operation");
  const hr=privileged(user);
  if(!hr&&!["clock-in","clock-out","complete","resign","read"].includes(operation))throw Error("HR access required");
  if(operation==="branch"&&user.role!=="SUPER_ADMIN")throw Error("Administrator access required");
  const key=id();
  if(operation==="clock-in"||operation==="clock-out")await query("select id from hr_users where id=$1 for update",[user.id]);
  let record=key, recipient="",message="";
  async function change(sql:string,params:unknown[]){
    const result=await query<{id:string}>(sql+" returning id",params);
    if(!result.rows.length)throw Error("This record changed or access was denied");
    record=result.rows[0].id;
  }
  switch(operation){
    case "terms":{
      recipient=text("employee");
      const deductions=readDeductions(data);
      await query("insert into hr_pay_terms(employee,base,allowance,deduction,items) values($1,$2,$3,$4,$5::jsonb) on conflict(employee) do update set base=excluded.base,allowance=excluded.allowance,deduction=excluded.deduction,items=excluded.items",[recipient,number("base"),number("allowance"),deductions.total,deductions.json]);
      record=recipient;break;
    }
    case "generate":{
      const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(text("period"))+"-01";
      const result=await query("insert into hr_pay(id,employee,period,base,allowance,deduction,prepared_by,items) select gen_random_uuid()::text,t.employee,$1,t.base,t.allowance,t.deduction,$2,t.items from hr_pay_terms t join hr_users u on u.id=t.employee where u.active on conflict(employee,period) do nothing returning id",[month,user.id]);
      if(!result.rows.length)throw Error("No new payroll statements");
      record=month;break;
    }
    case "pay":{
      const deductions=readDeductions(data);
      const period=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(text("period"))+"-01";
      await change("insert into hr_pay(id,employee,period,base,allowance,deduction,prepared_by,items) values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)",[key,text("employee"),period,number("base"),number("allowance"),deductions.total,user.id,deductions.json]);break;
    }
    case "approve-pay":{
      const result=await query<{employee:string,id:string}>("update hr_pay set approved_by=$2 where id=$1 and prepared_by<>$2 and employee<>$2 and approved_by is null returning employee,id",[text("record"),user.id]);
      if(!result.rows.length)throw Error("A separate HR approver is required");
      ({employee:recipient,id:record}=result.rows[0]);message="Your payroll statement is approved.";break;
    }
    case "clock-in":await change("insert into hr_time(id,employee) values($1,$2)",[key,user.id]);break;
    case "clock-out":await change("update hr_time set ended=now() where employee=$1 and ended is null",[user.id]);break;
    case "goal":recipient=text("employee");message="A performance goal was assigned to you.";
      await change("insert into hr_reviews(id,employee,goal,framework,target,due) values($1,$2,$3,$4,$5,$6)",[key,recipient,text("goal"),text("framework"),number("target"),date("due")]);break;
    case "evaluate":await change("update hr_reviews set actual=$2,feedback=$3,reviewer=$4 where id=$1 and reviewer is null and employee<>$4",[text("record"),number("actual"),text("feedback"),user.id]);break;
    case "vacancy":await change("insert into hr_jobs(id,title,branch_id) values($1,$2,$3)",[key,text("title"),text("branch")]);break;
    case "candidate":await change("insert into hr_candidates(id,job_id,name,email) values($1,$2,$3,$4)",[key,text("job"),text("name"),z.string().email().parse(text("email")).toLowerCase()]);break;
    case "interview":await change("update hr_candidates set stage='Interview',interview=$2 where id=$1 and stage='Applied'",[text("record"),date("due")]);break;
    case "hire":await change("update hr_candidates set stage='Hired' where id=$1 and stage='Interview'",[text("record")]);break;
    case "task":case "resign":{
      recipient=operation==="resign"?user.id:text("employee");
      const kind=operation==="resign"?"Resignation":z.enum(["Onboarding","Exit","Exit interview"]).parse(text("kind"));
      await change("insert into hr_tasks(id,employee,kind,title,due) values($1,$2,$3,$4,$5)",[key,recipient,kind,text("title"),date("due")]);
      if(kind==="Resignation")await query("insert into hr_notices(employee,message) select id,'A resignation awaits review in Lifecycle.' from hr_users where active and role in ('HR','SUPER_ADMIN')");
      message=kind+" recorded. See Lifecycle.";break;
    }
    case "complete":await change("update hr_tasks set done=now() where id=$1 and done is null and ($3 or (employee=$2 and kind<>'Resignation'))",[text("record"),user.id,hr]);break;
    case "branch":await change("insert into hr_branches(id,company,branch) values($1,$2,$3)",[key,text("company"),text("branchName")]);break;
    case "assign":await change("update hr_users set branch_id=$2 where id=$1",[text("employee"),text("branch")]);break;
    case "policy":record=text("type").toUpperCase();await query("insert into hr_leave_policy values($1,$2) on conflict(type) do update set manager_first=excluded.manager_first",[record,text("route")==="Manager then HR"]);break;
    case "read":await query("update hr_notices set seen=true where employee=$1",[user.id]);record=user.id;break;
    default:throw Error("Unknown action");
  }
  await query("insert into hr_events(actor,action,record) values($1,$2,$3)",[user.id,operation,record]);
  if(message)await query("insert into hr_notices(employee,message) values($1,$2)",[recipient,message]);
}
