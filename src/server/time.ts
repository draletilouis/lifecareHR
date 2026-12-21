import {desc,eq} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {changeLogEntries,employees,timeEntries} from "../db/schema.ts";
import type {SessionUser} from "../shared/meta.ts";
import {type Entry,type Details,approvedLeave,balance,types,sections,leaveDays,range,mins,duration} from "../shared/time.ts";
import {settings,guard} from "./modules.ts";
import {UserError} from "./errors.ts";

type Body=Record<string,unknown>;
function check(ok:unknown,message="This action is unavailable. Refresh and check your permissions."):asserts ok{
  if(!ok)throw new UserError(message);
}
function field(value:unknown,max=250){
  check(typeof value==="string"&&value.trim()&&value.length<=max,"Check the required fields and text length.");
  return value.trim();
}
function date(value:unknown){
  const day=field(value,10);
  check(/^20\d\d-\d\d-\d\d$/.test(day)&&range(day,day)[0]===day,"Choose a valid date.");
  return day;
}
function clock(v:unknown){
  const t=field(v,5);
  check(/^([01]\d|2[0-3]):[0-5]\d$/.test(t),"Enter a valid time.");
  return t;
}
function local(){return new Date(Date.now()+10800000).toISOString()}
async function context(db:Db,u:SessionUser){
  await guard(db,u,"people");
  const config=await settings(db);
  const enabled=(m:string)=>config.enabled.includes(m)&&u.modules.includes(m);
  const hr=["admin","hr"].includes(u.role),head=u.role==="head"&&!!u.departmentCode;
  const staff=await db.select({id:employees.id,no:employees.no,name:employees.fullName,department:employees.departmentCode,
    status:employees.status,start:employees.employmentDate,end:employees.terminationDate}).from(employees).orderBy(employees.no).for("share");
  const me=staff.find(e=>e.no===u.employeeNo);
  check(hr||me,"Link your user to an employee first.");
  check(["leave","attendance","roster"].some(enabled),"Time modules disabled.");
  const team=staff.filter(e=>hr||e.id===me?.id||!!u.departmentCode&&e.department===u.departmentCode);
  const rows:Entry[]=(await db.select().from(timeEntries).orderBy(desc(timeEntries.createdAt))).filter(r=>enabled(sections[r.kind]));
  const now=local();
  return {rows,team,me,hr,head,enabled,today:now.slice(0,10),now:now.slice(11,16)};
}
export async function readTime(db:Db,u:SessionUser){
  const {team,me,rows,hr,head,today,now}=await context(db,u);
  const visible=rows.filter(r=>!r.employee||hr||team.some(e=>e.id===r.employee)&&
    (head||r.employee===me?.id||r.kind==="Shift"&&r.status==="Published"||r.kind==="Swap"&&r.details.cover===me?.id))
    .map(r=>({...r,actor:r.actor===u.id?"me":"",details:{...r.details,first:r.details.first===u.id?"me":""}}));
  const directory=team.filter(e=>hr||head||e.id===me?.id||e.status==="active").map(e=>
    hr||head||e.id===me?.id?e:{...e,start:null,end:null});
  const cover=rows.filter(r=>r.kind==="Leave"&&r.status==="Approved"&&r.details.cover===me?.id&&me)
    .map(r=>({employee:r.employee,days:r.details.days!}));
  return {team:directory,me,cover,rows:visible.map(r=>!hr&&!head&&r.kind==="Shift"&&r.employee!==me?.id?
    {...r,details:{...r.details,note:"",history:[]}}:r),hr,head,today,now};
}
export async function timeQueue(db:Db,u:SessionUser){
  const {rows,me,hr,head}=await readTime(db,u);
  const counts:Record<string,number>={};
  for(const r of rows){
    if(r.status==="Requested"&&r.details.cover===me?.id){counts.Swaps=(counts.Swaps??0)+1;continue;}
    if(!(hr||head)||r.actor==="me"||r.details.first==="me"||r.details.cover===me?.id||
      r.employee===me?.id&&r.kind!=="Shift"||r.kind==="Shift"&&!hr)continue;
    if(r.status==="Pending"||r.status==="Department"&&(head||u.role==="admin")||hr&&r.status==="HR"){
      const tab=r.kind==="Leave"?"Requests":r.kind+"s";
      counts[tab]=(counts[tab]??0)+1;
    }
  }
  return counts;
}
export async function updateTime(db:Db,u:SessionUser,b:Body){
  await settings(db,true);
  const {team,me,rows,hr,head,enabled,today,now}=await context(db,u);
  const manager=hr||head;
  const action=field(b.action,24);
  const by={by:u.fullName,at:new Date().toISOString(),action,reason:b.reason?field(b.reason):""};
  const person=(id:unknown)=>{
    const e=team.find(p=>p.id===id);
    check(e&&e.status==="active","Choose an active employee in your team.");
    return e;
  };
  function canWork(id:string,day:string){
    const e=person(id);
    check((!e.start||e.start<=day)&&(!e.end||day<=e.end),"Outside the employment period.");
  }
  async function log(r:Entry){
    await db.insert(changeLogEntries).values({tableId:sections[r.kind],recordId:r.id,recordKey:r.kind+" "+r.day,field:by.action,type:"Action",oldValue:"",newValue:r.status,userName:u.fullName});
    return {id:r.id};
  }
  async function add(kind:string,status:string,employee:string|null,day:string,details:Details){
    check(enabled(sections[kind]),"Module disabled.");
    if(employee&&kind!=="Allocation")canWork(employee,day);
    const [r]=await db.insert(timeEntries).values({employee,day,kind,status,actor:u.id,details:{...details,history:[by]}}).returning();
    rows.unshift(r);
    return log(r);
  }
  async function change(r:Entry,status:string,patch:Partial<Details>={},employee=r.employee){
    const details={...r.details,...patch,history:[...r.details.history??[],by]};
    const [next]=await db.update(timeEntries).set({status,details,employee,revision:r.revision+1,updatedAt:new Date()}).where(eq(timeEntries.id,r.id)).returning();
    return log(next);
  }
  const find=(kind:string,id:string,day:string)=>rows.find(r=>r.kind===kind&&r.employee===id&&r.day===day);
  const away=(id:string,day:string)=>!!approvedLeave(rows,id,day);
  const note=b.note?field(b.note):"";
  if(action==="Policy"||action==="Allocation"||action==="Holiday"){
    check(hr);
    const day=date(action==="Holiday"?b.day:String(b.year)+"-01-01"),year=day.slice(0,4);
    const label=field(b.label,50);
    if(action==="Holiday"){
      check(!rows.some(r=>r.kind==="Holiday"&&r.day===day),"Holiday already recorded.");
      return add(action,"Active",null,day,{label,note});
    }
    const units=Number(b.units);
    check(Number.isInteger(units)&&Math.abs(units)<=366&&String(b.units).trim(),"Enter whole days up to 366.");
    if(action==="Policy"){
      const basis=field(b.basis);
      check(["Calendar","Weekdays","Roster"].includes(basis)&&units>=0);
      check(!types(rows,year).some(t=>t.label.toLowerCase()===label.toLowerCase()&&t.label!==label),"Use the existing policy name.");
      return add(action,"Active",null,day,{label,basis,allowance:units,paid:b.paid==="Paid",note});
    }
    check(types(rows,year).some(t=>t.label===label)&&units&&note,"Enter a valid type, non-zero days and a reason.");
    const staff=b.employee==="all"?team.filter(e=>e.status==="active"&&!rows.some(r=>r.employee===e.id&&r.kind==="Allocation"&&r.day.startsWith(year)&&r.details.label===label)):[person(b.employee)];
    check(staff.length,"No unallocated employees for this year and type.");
    let result;
    for(const e of staff){
      check(balance(rows,e.id,year,label).remaining+units>=0,"Adjustment would overdraw "+e.no);
      result=await add(action,"Allocated",e.id,day,{label,units,note});
    }
    return result;
  }
  function coverCheck(id:string,days:string[],cover?:string,ignore?:string){
    if(cover)check(person(cover).department===person(id).department&&cover!==id,"Choose another employee in the same department.");
    for(const d of days){
      canWork(id,d);
      if(cover)canWork(cover,d);
      check(!rows.some(r=>r.kind==="Leave"&&r.id!==ignore&&["Department","HR","Approved"].includes(r.status)&&
        r.details.days?.includes(d)&&[id,...cover?[cover]:[]].some(p=>p===r.employee||p===r.details.cover)),"Leave or cover overlaps another request on "+d);
    }
  }
  if(action==="Leave"){
    const id=person(b.employee).id;
    check(id===me?.id||manager);
    const day=date(b.day),end=date(b.end),year=day.slice(0,4);
    check(day<=end&&end.startsWith(year),"Use one calendar year and a valid date range.");
    const policy=types(rows,year).find(t=>t.label===b.label);
    check(policy);
    const days=leaveDays(rows,id,day,end,policy.basis);
    check(days.length,"No chargeable dates. Check the policy and published shifts.");
    const cover=b.cover?person(b.cover).id:undefined;
    coverCheck(id,days,cover);
    check(!policy.paid||balance(rows,id,year,policy.label).remaining>=days.length,"Insufficient leave. Check annual allocations and pending requests.");
    return add(action,"Department",id,day,{...policy,days,units:days.length,end,note,cover});
  }
  if(action==="Clock in"||action==="Clock out"){
    const id=person(me?.id).id;
    check(enabled("attendance"));
    const current=rows.find(r=>r.employee===id&&r.kind==="Punch"&&!r.details.finish);
    if(action==="Clock in"){
      check(!rows.some(r=>r.kind==="Punch"&&r.employee===id&&r.details.finish&&
        Date.parse(r.day)+(mins(r.details.startTime!)+duration(r.details.startTime!,r.details.finish))*60000>Date.parse(today)+mins(now)*60000),"An overnight punch overlaps this time.");
      check(!current&&!find("Punch",id,today),"Already clocked in or recorded today. Request a correction.");
      check(!away(id,today),"Approved leave covers today.");
      return add("Punch","Open",id,today,{startTime:now,note:"Mobile / web"});
    }
    check(current,"Clock in first.");
    const elapsed=(Date.parse(today)-Date.parse(current.day))/60000+mins(now)-mins(current.details.startTime!);
    check(elapsed>0&&elapsed<1440,"Clock out at least a minute after starting and within 24 hours, or request a correction.");
    return change(current,"Recorded",{finish:now});
  }
  function times(input:Body,day:string,punch:boolean){
    const startTime=clock(input.startTime),finish=clock(input.finish);
    check(duration(startTime,finish)>0,"Start and end cannot match.");
    if(punch)check(Date.parse(day)+(mins(startTime)+duration(startTime,finish))*60000<=Date.parse(today)+mins(now)*60000,"Attendance cannot end in the future.");
    return {startTime,finish};
  }
  if(action==="Import"||action==="Correction"){
    const items=action==="Import"?b.rows:[b];
    check(Array.isArray(items)&&items.length&&items.length<=500&&(action!=="Import"||manager),"Import 1–500 time records.");
    let result;
    for(const input of items){
      check(input&&typeof input==="object");
      const id=person(action==="Import"?team.find(e=>e.no===input.no)?.id:input.employee).id;
      check(manager||id===me?.id);
      const day=date(input.day);
      check(!rows.some(r=>r.kind==="Correction"&&r.status==="Pending"&&r.day===day&&r.employee===id),"A correction is already pending for "+day);
      result=await add("Correction","Pending",id,day,{...times(input,day,true),note:action==="Import"?"Device import":field(b.note),target:rows.filter(x=>x.kind==="Punch"&&x.employee===id&&x.day===day).map(x=>x.id+"/"+x.revision).join()});
    }
    return result;
  }
  function clearShift(id:string,day:string,start:string,finish:string,exclude?:string){
    const a=Date.parse(day)/60000+mins(start),z=a+duration(start,finish);
    check(!away(id,day),"Leave covers "+day+". Choose a replacement.");
    check(!rows.some(r=>{
      if(r.kind!=="Shift"||r.id===exclude||r.employee!==id||["Cancelled","Returned"].includes(r.status))return false;
      const from=Date.parse(r.day)/60000+mins(r.details.startTime!);
      return r.day===day||from<z&&from+duration(r.details.startTime!,r.details.finish!)>a;
    }),"Overlapping or duplicate shift on "+day);
  }
  if(action==="Shift"){
    check(manager);
    const id=person(b.employee).id,day=date(b.day),end=date(b.end||day);
    const dates=range(day,end).filter(d=>!b.weekdays||![0,6].includes(new Date(d).getUTCDay()));
    check(dates.length&&dates.length<=31,"Choose 1–31 duty days.");
    const t=times(b,day,false);
    let result;
    for(const d of dates){
      clearShift(id,d,t.startTime,t.finish);
      result=await add("Shift","Draft",id,d,{...t,label:field(b.label,50),note});
    }
    return result;
  }
  if(action==="Batch"){
    check(manager&&Array.isArray(b.items)&&b.items.length&&b.items.length<=100);
    check(["Submit","Approve","Publish"].includes(String(b.step)));
    let result;
    const seen=new Set();
    for(const item of b.items){
      const s=rows.find(x=>x.id===item?.id&&x.kind==="Shift"&&x.revision===item.revision);
      check(s&&s.employee&&team.some(e=>e.id===s.employee)&&!seen.has(s.id),"Selection changed. Refresh shifts.");
      seen.add(s.id);
      by.action=String(b.step);
      if(b.step==="Submit"&&s.status==="Draft")result=await change(s,"Pending",{first:u.id});
      else if(b.step==="Approve"&&s.status==="Pending"&&hr&&s.actor!==u.id&&s.details.first!==u.id)result=await change(s,"Cleared");
      else if(b.step==="Publish"&&s.status==="Cleared"){
        clearShift(s.employee,s.day,s.details.startTime!,s.details.finish!,s.id);
        result=await change(s,"Published");
      }else check(false);
    }
    return result;
  }
  const r=rows.find(x=>x.id===b.id);
  check(r&&r.employee&&r.revision===b.revision,"Record changed. Refresh and try again.");
  const id=r.employee,d=r.details,own=me?.id===id,author=r.actor===u.id;
  check(team.some(e=>e.id===id));
  if(action==="Withdraw"){
    check((own&&r.kind!=="Shift"||author||hr)&&["Department","HR","Pending","Requested","Draft","Returned"].includes(r.status));
    return change(r,"Cancelled");
  }
  if(action==="Cancel"){
    check(hr&&by.reason&&((r.kind==="Leave"&&r.status==="Approved")||(r.kind==="Shift"&&r.status==="Published")));
    return change(r,"Cancelled");
  }
  if(r.kind==="Shift"){
    if(action==="Swap"&&own&&r.status==="Published"){
      const other=rows.find(x=>x.id===b.other&&x.status==="Published"&&x.kind==="Shift");
      check(other?.employee&&other.employee!==id&&person(other.employee).department===person(id).department&&r.day>=today&&other.day>=today);
      check(!rows.some(x=>x.kind==="Swap"&&["Requested","Pending"].includes(x.status)&&[x.details.other,x.details.target].some(y=>y===r.id||y===other.id)),"A swap is already open.");
      return add("Swap","Requested",id,r.day,{target:r.id,other:other.id,cover:other.employee,note});
    }
    check(manager);
    if(action==="Resubmit"&&r.status==="Returned"){
      clearShift(id,r.day,d.startTime!,d.finish!,r.id);
      return change(r,"Pending",{first:u.id});
    }
    if(action==="Submit"&&r.status==="Draft")return change(r,"Pending",{first:u.id});
    if(action==="Publish"&&r.status==="Cleared"){
      clearShift(id,r.day,d.startTime!,d.finish!,r.id);
      return change(r,"Published");
    }
    check(hr&&r.status==="Pending"&&!author&&d.first!==u.id);
    if(action==="Return"&&by.reason)return change(r,"Returned");
    if(action==="Approve")return change(r,"Cleared");
  }
  if(r.kind==="Swap"&&r.status==="Requested"){
    check(d.cover===me?.id&&!author);
    if(action==="Accept")return change(r,"Pending");
    if(action==="Decline")return change(r,"Declined");
  }
  check(manager&&!author&&!own&&me?.id!==d.cover&&d.first!==u.id,"A different officer must review this request.");
  check(r.status==="Pending"||r.status==="Department"&&(head||u.role==="admin")||r.status==="HR"&&hr,"A department head or administrator reviews first. HR makes the final decision.");
  if(action==="Reject"&&by.reason)return change(r,"Rejected");
  check(action==="Approve");
  if(r.kind==="Leave"){
    coverCheck(id,d.days!,d.cover,r.id);
    if(r.status==="Department")return change(r,"HR",{first:u.id});
    check(hr&&r.status==="HR");
    check(!d.days!.some(day=>find("Punch",id,day)),"A punch exists on a requested leave day.");
  }else if(r.kind==="Correction"){
    check(!away(id,r.day),"Approved leave covers this date.");
    const from=Date.parse(r.day)/60000+mins(d.startTime!),through=from+duration(d.startTime!,d.finish!);
    check(!rows.some(p=>{
      if(p.employee!==id||p.kind!=="Punch"||p.day===r.day)return false;
      const start=Date.parse(p.day)/60000+mins(p.details.startTime!);
      return start<through&&(!p.details.finish||start+duration(p.details.startTime!,p.details.finish)>from);
    }),"Another punch overlaps this correction.");
    const punch=find("Punch",id,r.day);
    check((punch?punch.id+"/"+punch.revision:"")===d.target,"Punch changed. Reject and resubmit.");
    const data={startTime:d.startTime,finish:d.finish,note:"Approved correction"};
    if(punch)await change(punch,"Recorded",data);
    else await add("Punch","Recorded",id,r.day,data);
  }else if(r.kind==="Swap"){
    const a=rows.find(x=>x.id===d.target),z=rows.find(x=>x.id===d.other);
    check(a&&z&&d.cover&&a.employee===id&&z.employee===d.cover&&a.status==="Published"&&z.status==="Published"&&a.day>=today&&z.day>=today,"Shifts changed. Reject and request again.");
    for(const [from,to] of [[a,z],[z,a]]){
      canWork(to.employee!,from.day);
      clearShift(to.employee!,from.day,from.details.startTime!,from.details.finish!,to.id);
      await change(from,"Published",{},to.employee);
    }
  }else check(false);
  return change(r,"Approved");
}
