export type Details={
  note:string; end?:string; startTime?:string; finish?:string; label?:string; days?:string[];
  cover?:string; paid?:boolean; basis?:string; allowance?:number; units?:number;
  target?:string; other?:string; first?:string;
  history?:{action:string;by:string;at:string;reason:string}[];
};
export type Entry={id:string;employee:string|null;kind:string;day:string;status:string;revision:number;details:Details;actor:string};
export const sections:Record<string,string>={Leave:"leave",Policy:"leave",Allocation:"leave",Holiday:"leave",Shift:"roster",Swap:"roster",Correction:"attendance",Punch:"attendance"};
export const policies=[
  {label:"Annual",basis:"Weekdays",paid:true,allowance:0},
  {label:"Sick",basis:"Calendar",paid:true,allowance:0},
  {label:"Maternity",basis:"Calendar",paid:true,allowance:0},
  {label:"Paternity",basis:"Calendar",paid:true,allowance:0},
  {label:"Compassionate",basis:"Weekdays",paid:true,allowance:0},
  {label:"Unpaid",basis:"Weekdays",paid:false,allowance:0},
];
export function types(rows:Entry[],year:string){
  const list=new Map(policies.map(p=>[p.label,p]));
  for(const {details:d} of rows.filter(r=>r.kind==="Policy"&&r.day.startsWith(year)).reverse())
    list.set(d.label!,{label:d.label!,basis:d.basis!,paid:d.paid!,allowance:d.allowance!});
  return Array.from(list.values());
}
export function balance(rows:Entry[],id:string,year:string,label:string){
  const matches=rows.filter(r=>r.employee===id&&r.day.startsWith(year)&&r.details.label===label);
  const sum=(status:string)=>matches.filter(r=>r.status===status).reduce((n,r)=>n+(r.details.units??0),0);
  const granted=sum("Allocated"),used=sum("Approved"),pending=sum("Department")+sum("HR");
  return {granted,used,pending,remaining:granted-used-pending};
}
export function range(start:string,end:string){
  const days:string[]=[];
  for(let d=Date.parse(start);d<=Date.parse(end)&&days.length<=366;d+=86400000)days.push(new Date(d).toISOString().slice(0,10));
  return days;
}
export function leaveDays(rows:Entry[],id:string,start:string,end:string,basis:string){
  return range(start,end).filter(day=>{
    if(basis==="Calendar")return true;
    if(basis==="Roster")return rows.some(r=>r.kind==="Shift"&&r.employee===id&&r.day===day&&r.status==="Published");
    return ![0,6].includes(new Date(day).getUTCDay())&&!rows.some(r=>r.kind==="Holiday"&&r.day===day);
  });
}
export const mins=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3));
export function duration(start:string,end:string){return (mins(end)-mins(start)+1440)%1440}
export function approvedLeave(rows:Entry[],id:string,day:string){
  return rows.find(r=>r.kind==="Leave"&&r.employee===id&&r.status==="Approved"&&r.details.days?.includes(day));
}
export function register(rows:Entry[],id:string,day:string,today:string,now:string){
  const mine=rows.filter(r=>r.employee===id);
  const shift=mine.find(r=>r.kind==="Shift"&&r.status==="Published"&&r.day===day)?.details;
  const punch=mine.find(r=>r.kind==="Punch"&&r.day===day)?.details;
  const leave=approvedLeave(mine,id,day)?.details;
  const holiday=rows.some(r=>r.kind==="Holiday"&&r.day===day);
  const start=punch?.startTime,finish=punch?.finish;
  const worked=start&&finish?duration(start,finish):0;
  const expected=shift?duration(shift.startTime!,shift.finish!):0;
  const delta=shift&&start?mins(start)-mins(shift.startTime!):0;
  const late=Math.max(0,delta>720?delta-1440:delta);
  const extra=expected&&worked?Math.max(0,worked-expected):0;
  const status=leave&&start?"Leave conflict":start?(late?"Late":finish?"Present":"Clocked in"):leave?"On leave":shift?
    day<today||day===today&&now>shift.startTime!?"Absent":"Expected":holiday?"Holiday":"Unscheduled";
  return {shift,punch,leave,worked,late,extra,status};
}
export const hours=(n:number)=>Math.round(n*100/60)/100;

