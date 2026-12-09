import {randomBytes} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import path from "node:path";
import type {Db,Query} from "./db";
import {seal} from "./vault";
import {people,reviewGoals} from "./demo-data";

/* Fictional board-demo data. Runs once, on an empty embedded database, only when DEMO_MODE=true.
   All dates are relative to "today" in Kampala so the demo always looks current. */

const uid=()=>randomBytes(16).toString("hex");
const DAY=86400000;
const kampalaDay=(ms:number)=>new Date(ms+3*3600000).toISOString().slice(0,10);
const addDays=(day:string,n:number)=>{const d=new Date(day+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const weekday=(day:string)=>new Date(day+"T00:00:00Z").getUTCDay();
const weekStart=(day:string)=>addDays(day,-((weekday(day)+6)%7));
const at=(day:string,hm:string)=>new Date(day+"T"+hm+":00+03:00");
const iso=(d:Date)=>d.toISOString();
const dayIndex=(day:string)=>Math.round((Date.parse(day+"T00:00:00Z")-Date.parse("2026-01-05T00:00:00Z"))/DAY);
const label=(d:Date)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Kampala",day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(d);
const monthStart=(day:string,delta:number)=>{const d=new Date(day.slice(0,7)+"-01T00:00:00Z");d.setUTCMonth(d.getUTCMonth()+delta);return d.toISOString().slice(0,10)};
function weekdays(from:string,through:string){let n=0;for(let d=from;d<=through;d=addDays(d,1))if(![0,6].includes(weekday(d)))n++;return n}
function rng(seed:number){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}

// Simplified Uganda PAYE (monthly, resident) and 5% employee NSSF, in whole shillings.
function paye(gross:number){
  if(gross<=235000)return 0;
  if(gross<=335000)return Math.round((gross-235000)*0.1);
  if(gross<=410000)return Math.round(10000+(gross-335000)*0.2);
  return Math.round(25000+(gross-410000)*0.3+(gross>10000000?(gross-10000000)*0.1:0));
}

function pdf(lines:string[]){
  const esc=(s:string)=>s.replace(/[\\()]/g,m=>"\\"+m).replace(/[^\x20-\x7e]/g,"-");
  const stream="BT /F1 12 Tf 72 770 Td 18 TL "+lines.map(l=>"("+esc(l)+") '").join(" ")+" ET";
  const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>","<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream"];
  let out="%PDF-1.4\n";const offsets:number[]=[];
  objects.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+" 0 obj\n"+o+"\nendobj\n"});
  const xref=out.length;
  out+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n"+offsets.map(o=>String(o).padStart(10,"0")+" 00000 n \n").join("");
  out+="trailer\n<< /Size "+(objects.length+1)+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return Buffer.from(out,"latin1");
}

async function insertMany(q:Query,table:string,columns:string[],rows:unknown[][]){
  for(let i=0;i<rows.length;i+=200){
    const chunk=rows.slice(i,i+200),params:unknown[]=[];
    const values=chunk.map(r=>"("+r.map(v=>{params.push(v);return "$"+params.length}).join(",")+")").join(",");
    await q(`insert into ${table}(${columns.join(",")}) values ${values}`,params);
  }
}

type Duty={id:string;employee:number;day:string;start:Date;end:Date;grace:number;published:boolean;dept:string};

export async function seedDemo(db:Db,passwordHash:string){
  if(db.kind!=="embedded"||process.env.DEMO_MODE!=="true")return;
  await db.query("update hr_users set first_name='Admin',last_name='Lifecare',job_title='Hospital Administrator' where role='SUPER_ADMIN' and first_name='System'");
  const now=Date.now(),K=kampalaDay(now),year=K.slice(0,4);
  const random=rng(20261209);
  const P=(i:number)=>"demo-"+i;
  const name=(i:number)=>people[i].first+" "+people[i].last;
  const clampYear=(from:string,through:string)=>through.slice(0,4)===from.slice(0,4)?through:from.slice(0,4)+"-12-31";

  await db.transaction(async q=>{
    if((await q("select 1 from hr_users where id='demo-0'")).rows.length)return;
    // Every trigger- or app-written event/notice created inside `stamped` gets that moment as its timestamp.
    // Nothing seeded may look like it happened in the future.
    const past=(d:Date)=>d.getTime()<now-60000?d:new Date(now-6*3600000);
    const earliest=(a:Date,b:Date)=>a<b?a:b;
    const plus=(d:Date,minutes:number)=>new Date(d.getTime()+minutes*60000);
    async function stamped(when:Date,work:()=>Promise<unknown>){
      when=past(when);
      const mark=(await q<{e:string;n:string}>("select coalesce((select max(id) from hr_events),0)::text e,coalesce((select max(id) from hr_notices),0)::text n")).rows[0];
      await work();
      await q("update hr_events set created_at=$1 where id>$2",[iso(when),mark.e]);
      await q("update hr_notices set created_at=$1 where id>$2",[iso(when),mark.n]);
    }
    const event=(when:Date,actor:string|null,action:string,record:string)=>stamped(when,()=>q("insert into hr_events(actor,action,record) values($1,$2,$3)",[actor,action,record]));
    const notify=(when:Date,employee:string,message:string,seen=false)=>stamped(when,()=>q("insert into hr_notices(employee,message,seen) values($1,$2,$3)",[employee,message,seen]));

    // ---------- Organisation and people ----------
    const admin=(await q<{id:string}>("select id from hr_users where role='SUPER_ADMIN' order by created_at limit 1")).rows[0]?.id??null;
    await q("insert into hr_branches(id,company,branch) values('nebbi','Lifecare Hospital','Nebbi Outreach Clinic') on conflict do nothing");
    await q("update hr_leave_policy set manager_first=false where type in ('COMPASSIONATE','MATERNITY')");
    const setup=at(addDays(K,-90),"09:00");
    await q("select set_config('lifecare.actor',$1,true)",[admin??""]);
    await stamped(setup,async()=>{
      for(const [i,p] of people.entries()){
        const start=p.probation?addDays(K,-Math.round(p.since*365)):addDays(K,-Math.round(p.since*365)-((i*37)%200));
        const born=addDays(start,-(365*(24+(i*7)%18)+(i*53)%300));
        const status=p.suspended?"SUSPENDED":[7,23].includes(i)?"ON_LEAVE":"ACTIVE";
        const details:Record<string,string>={employeeId:"LC-"+String(1001+i),gender:p.gender,dateOfBirth:born,employmentType:p.type??"PERMANENT",startDate:start,status};
        if(p.probation)details.probationEnd=addDays(start,90);
        await q(`insert into hr_users(id,email,password_hash,role,active,first_name,last_name,department,job_title,phone,address,emergency,details,branch_id,created_at)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [P(i),p.first.toLowerCase()+"@example.test",passwordHash,p.role,!p.suspended,p.first,p.last,p.department,p.title,
           "+256 700 555 "+String(100+i).padStart(3,"0"),p.branch==="nebbi"?"Nebbi Town, Nebbi District":["Pajulu","Oli","River Oli","Ayivu","Mvara"][i%5]+", Arua City",
           ["Spouse","Parent","Sibling"][i%3]+" Â· +256 700 556 "+String(100+i).padStart(3,"0"),JSON.stringify(details),p.branch??"arua",iso(at(start,"08:00"))]);
        await q("insert into hr_allowance(staff_id,year,type,days) values($1,$2,'ANNUAL',21),($1,$2,'SICK',14)",[P(i),year]);
      }
      await q("insert into hr_allowance(staff_id,year,type,days) values('demo-23',$1,'MATERNITY',60),('demo-27',$1,'PATERNITY',4)",[year]);
    });
    await q("select set_config('lifecare.actor','',true)");
    if(admin)await q("update hr_events set created_at=$1 where record=$2",[iso(new Date(setup.getTime()-3600000)),admin]);
    await q("update hr_roster_office set approver='demo-0' where approver is null");

    // ---------- Leave plan (needed before rostering) ----------
    type Leave={id:string;who:number;type:string;from:string;through:string;status:string;reviewer:number|null;reason:string;created:Date;manager_first:boolean};
    const leave=(who:number,type:string,a:number,b:number,status:string,reviewer:number|null,reason:string,createdOffset:number):Leave=>{
      let from=addDays(K,a),through=addDays(K,b);
      if(a<=0&&b>=0){if(from.slice(0,4)<year)from=year+"-01-01";if(through.slice(0,4)>year)through=year+"-12-31"}
      else through=clampYear(from,through);
      return {id:uid(),who,type,from,through,status,reviewer,reason,created:at(addDays(K,createdOffset),"10:15"),manager_first:!["COMPASSIONATE","MATERNITY"].includes(type)};
    };
    const leaves:Leave[]=[
      leave(7,"ANNUAL",-2,2,"APPROVED",0,"Family visit in Koboko",-12),
      leave(23,"MATERNITY",-28,55,"APPROVED",0,"Maternity leave",-35),
      leave(27,"PATERNITY",4,7,"APPROVED",0,"Paternity leave â€“ new baby",-3),
      leave(12,"SICK",-12,-10,"APPROVED",0,"Malaria â€“ medical form attached",-12),
      leave(28,"COMPASSIONATE",-20,-18,"APPROVED",1,"Bereavement â€“ funeral in Yumbe",-21),
      leave(19,"ANNUAL",3,5,"MANAGER_APPROVED",2,"Graduation ceremony in Gulu",-4),
      leave(32,"ANNUAL",15,19,"MANAGER_APPROVED",4,"End-of-year family travel",-6),
      leave(5,"ANNUAL",25,29,"PENDING",null,"Traditional wedding in Nebbi",-1),
      leave(30,"ANNUAL",21,23,"PENDING",null,"Short break",-2),
      leave(25,"SICK",1,1,"PENDING",null,"Dental procedure",0),
      leave(22,"ANNUAL",1,4,"REJECTED",0,"Personal errands",-8),
      leave(9,"ANNUAL",-40,-36,"APPROVED",0,"Annual leave",-50),
    ];
    const onLeave=(who:number,day:string)=>leaves.some(l=>l.who===who&&l.status==="APPROVED"&&day>=l.from&&day<=l.through);

    // ---------- Roster ----------
    const heads:Record<string,number>={Nursing:2,Diagnostics:3,Outpatient:4,Pharmacy:16,Maternity:17};
    const firstDay=addDays(K,-10),publishedEnd=addDays(weekStart(addDays(K,7)),6);
    const pendingStart=addDays(publishedEnd,1),pendingEnd=addDays(pendingStart,6);
    function shiftFor(i:number,day:string):[string,string,number]|null{
      const p=people[i],idx=dayIndex(day),wd=weekday(day);
      if(p.role==="MANAGER")return wd>=1&&wd<=5?["08:00","17:00",15]:null;
      const c=((idx+i)%4+4)%4,c5=((idx+i)%5+5)%5;
      switch(p.department){
        case "Nursing":case "Maternity":return [["07:00","19:00",15],["07:00","19:00",15],["19:00","07:00",15],null][c] as [string,string,number]|null;
        case "Diagnostics":return [["08:00","17:00",10],["08:00","17:00",10],["14:00","22:00",10],["14:00","22:00",10],null][c5] as [string,string,number]|null;
        case "Pharmacy":return [["08:00","16:00",10],["08:00","16:00",10],["13:00","21:00",10],["13:00","21:00",10],null][c5] as [string,string,number]|null;
        case "Outpatient":return (wd===0||(wd===6&&i%2===0))?null:["08:00","17:00",10];
      }
      return null;
    }
    const rostered=people.map((p,i)=>i).filter(i=>heads[people[i].department]!==undefined&&!people[i].branch&&!people[i].suspended&&i!==23);
    const duties:Duty[]=[];
    for(const i of rostered){
      const pending=["Nursing","Diagnostics"].includes(people[i].department);
      for(let day=firstDay;day<=(pending?pendingEnd:publishedEnd);day=addDays(day,1)){
        const s=shiftFor(i,day);if(!s)continue;
        if(day>K&&onLeave(i,day)&&i!==7&&i!==27)continue; // future approved leave is not rostered (7 and 27 show the release flow)
        const start=at(day,s[0]),end=at(s[1]<s[0]?addDays(day,1):day,s[1]);
        duties.push({id:uid(),employee:i,day,start,end,grace:s[2],published:day<=publishedEnd,dept:people[i].department});
      }
    }
    const seriesOf=new Map<string,string>();
    const series=(d:Duty)=>{const key=d.employee+":"+weekStart(d.day);if(!seriesOf.has(key))seriesOf.set(key,uid());return seriesOf.get(key)};
    await insertMany(q,"hr_duty_records",["id","employee","start_at","end_at","grace","created_by","series","revision","published"],
      duties.map(d=>[d.id,P(d.employee),iso(d.start),iso(d.end),d.grace,P(heads[d.dept]),series(d),d.published?1:0,d.published]));
    for(const [n,dept] of Object.keys(heads).entries()){
      for(let w=weekStart(firstDay);w<=publishedEnd;w=addDays(w,7))
        await event(plus(earliest(at(addDays(w,-5),"11:00"),at(addDays(K,-3),"11:00")),n*9),P(heads[dept]),"Recurring duty scheduled",dept+" "+w);
    }

    // Roster submissions: approved weeks for every department, a Nursing week awaiting the In-Charge, a returned Diagnostics week.
    async function submission(dept:string,first:string,last:string,status:string,submitted:Date,reviewed:Date|null,comments:string|null,items:Duty[]){
      const key=uid();submitted=past(submitted);if(reviewed)reviewed=past(reviewed);
      await q(`insert into hr_roster_submissions(id,department,branch,period,first_day,last_day,submitted_by,submitted_at,status,reviewed_by,reviewed_at,comments)
        values($1,$2,'arua','week',$3,$4,$5,$6,$7,$8,$9,$10)`,[key,dept,first,last,P(heads[dept]),iso(submitted),status,reviewed?"demo-0":null,reviewed?iso(reviewed):null,comments]);
      await insertMany(q,"hr_roster_items",["submission","duty","employee","start_at","end_at","grace","revision"],items.map(d=>[key,d.id,P(d.employee),iso(d.start),iso(d.end),d.grace,0]));
      await event(submitted,P(heads[dept]),"Roster submitted",key);
      await notify(submitted,"demo-0",dept+" submitted a week roster for "+first+" through "+last+".",!!reviewed);
      if(reviewed){
        await event(reviewed,"demo-0","Roster "+status.toLowerCase(),key);
        await notify(reviewed,P(heads[dept]),"Roster "+status.toLowerCase()+" for "+first+". "+(comments??""),true);
        if(status==="Approved")for(const who of new Set(items.map(d=>d.employee)))
          await notify(reviewed,P(who),"Roster published: "+dept+" Â· week starting "+first+". Check your approved shifts in Roster planner. ",reviewed.getTime()<now-3*DAY);
      }
      return key;
    }
    for(let w=weekStart(firstDay);w<=publishedEnd;w=addDays(w,7)){
      const last=addDays(w,6),submitted=earliest(at(addDays(w,-5),"15:30"),at(addDays(K,-3),"15:30")),reviewed=earliest(at(addDays(w,-4),"09:40"),at(addDays(K,-2),"09:40"));
      for(const [n,dept] of Object.keys(heads).entries()){
        const items=duties.filter(d=>d.published&&d.dept===dept&&d.day>=w&&d.day<=last);
        if(items.length)await submission(dept,w,last,"Approved",plus(submitted,n*13),plus(reviewed,n*8+Math.floor(random()*5)),"",items);
      }
    }
    const nursingPending=duties.filter(d=>!d.published&&d.dept==="Nursing");
    const diagnosticsPending=duties.filter(d=>!d.published&&d.dept==="Diagnostics");
    await submission("Diagnostics",pendingStart,pendingEnd,"Returned",at(addDays(K,-2),"16:20"),at(addDays(K,-1),"10:05"),
      "Saturday evening has only one technologist on duty. Please add a second laboratory cover and resubmit.",diagnosticsPending);
    await submission("Nursing",pendingStart,pendingEnd,"Submitted",new Date(now-4*3600000),null,null,nursingPending);

    // ---------- Attendance punches ----------
    const corrections={joel:null as Duty|null,anna:null as Duty|null,samuel:null as Duty|null};
    const pastShift=(who:number,minAgo:number)=>duties.filter(d=>d.employee===who&&d.published&&d.end.getTime()<now-minAgo*DAY&&!onLeave(who,d.day)).at(-1)??null;
    corrections.joel=pastShift(5,2);corrections.anna=pastShift(8,2);corrections.samuel=pastShift(11,3);
    const punches:unknown[][]=[];const punchOf=new Map<string,{id:string;start:Date;end:Date|null}>();
    let lateToday=0;
    for(const d of duties){
      if(!d.published||d.start.getTime()>now||onLeave(d.employee,d.day))continue;
      if(d===corrections.joel||d===corrections.samuel)continue;
      const r=random(),todayShift=d.day===K;
      if(r<0.05&&!todayShift&&d!==corrections.anna)continue; // absent
      const late=(r<0.14)||(todayShift&&lateToday<2&&r<0.4);
      if(late&&todayShift)lateToday++;
      const startMin=late?d.grace+6+Math.floor(random()*35):-25+Math.floor(random()*(25+Math.min(d.grace,8)));
      const started=new Date(d.start.getTime()+startMin*60000);
      if(started.getTime()>now)continue;
      let ended:Date|null=new Date(d.end.getTime()+Math.floor(random()*20)*60000);
      if(d===corrections.anna)ended=new Date(d.end.getTime()+4*3600000+12*60000);
      if(ended.getTime()>now)ended=null;
      const key=uid();punches.push([key,P(d.employee),iso(started),ended&&iso(ended)]);punchOf.set(d.id,{id:key,start:started,end:ended});
    }
    await insertMany(q,"hr_time",["id","employee","started","ended"],punches);
    if(corrections.joel){
      const d=corrections.joel,when=new Date(now-35*60000);
      await stamped(when,async()=>{
        await q("insert into hr_punch_requests(id,employee,requested_start,requested_end,reason,submitted) values($1,'demo-5',$2,$3,$4,$5)",
          [uid(),iso(d.start),iso(d.end),"The Ward 3 reader was offline at the start of my shift. I signed the manual register.",iso(when)]);
        await q("insert into hr_events(actor,action,record) values('demo-5','Punch correction requested','demo-5')");
        await q("insert into hr_notices(employee,message) select id,'A missed punch needs HR review.' from hr_users where active and role in ('HR','SUPER_ADMIN')");
      });
    }
    if(corrections.anna){
      const d=corrections.anna,p=punchOf.get(d.id),when=new Date(d.end.getTime()+16*3600000);
      if(p?.end)await stamped(when,async()=>{
        await q("insert into hr_punch_requests(id,employee,punch,original_start,original_end,requested_start,requested_end,reason,submitted) values($1,'demo-8',$2,$3,$4,$3,$5,$6,$7)",
          [uid(),p.id,iso(p.start),iso(p.end!),iso(new Date(d.end.getTime()+8*60000)),"Forgot to clock out after handover; the reader recorded my exit the next time I passed.",iso(when)]);
        await q("insert into hr_events(actor,action,record) values('demo-8','Punch correction requested','demo-8')");
        await q("insert into hr_notices(employee,message) select id,'A missed punch needs HR review.' from hr_users where active and role in ('HR','SUPER_ADMIN')");
      });
    }
    if(corrections.samuel){
      const d=corrections.samuel,asked=new Date(d.end.getTime()+10*3600000),decided=new Date(asked.getTime()+20*3600000),key=uid(),applied=uid();
      await q("insert into hr_time(id,employee,started,ended) values($1,'demo-11',$2,$3)",[applied,iso(d.start),iso(d.end)]);
      await q(`insert into hr_punch_requests(id,employee,requested_start,requested_end,reason,submitted,status,reviewer,reviewed,note,applied_punch)
        values($1,'demo-11',$2,$3,$4,$5,'Approved','demo-0',$6,$7,$8)`,[key,iso(d.start),iso(d.end),"Covered an emergency admission and missed the reader on arrival.",iso(asked),iso(decided),"Verified against the ward handover register.",applied]);
      await event(asked,"demo-11","Punch correction requested",key);
      await event(decided,"demo-0","Punch correction approved",key);
      await notify(decided,"demo-11","Your missed punch correction was approved.",true);
    }

    // ---------- Leave (after rostering, so approvals release overlapping future shifts like the app does) ----------
    for(const l of leaves){
      await stamped(l.created,async()=>{
        await q("select set_config('lifecare.actor',$1,true)",[P(l.reviewer??l.who)]);
        await q("insert into hr_leave(id,staff_id,type,start_date,end_date,days,reason,status,reviewed_by,manager_first,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
          [l.id,P(l.who),l.type,l.from,l.through,Math.max(1,weekdays(l.from,l.through)),l.reason,l.status,l.reviewer===null?null:P(l.reviewer),l.manager_first,iso(l.created)]);
        if(l.reviewer!==null&&l.status!=="MANAGER_APPROVED")await q("insert into hr_events(actor,action,record) values($1,$2,$3)",[P(l.reviewer),"Leave "+l.status.toLowerCase().replace("_"," "),l.id]);
      });
    }

    await q("select set_config('lifecare.actor','',true)");

    // ---------- Pending shift swap (Esther offers a shift to Harriet) ----------
    const live=(await q<{id:string;revision:number}>("select id,revision from hr_duty where published")).rows;
    const revisionOf=new Map(live.map(r=>[r.id,r.revision]));
    const upcoming=(who:number)=>duties.filter(d=>d.employee===who&&d.published&&revisionOf.has(d.id)&&d.start.getTime()>now+DAY);
    const busy=(who:number,s:Duty)=>duties.some(d=>d.employee===who&&d.id!==s.id&&(revisionOf.has(d.id)||!d.published)&&d.start<s.end&&d.end>s.start);
    swap:for(const a of upcoming(14))for(const b of upcoming(21)){
      if(a.day===b.day||busy(21,a)||busy(14,b))continue;
      const when=at(addDays(K,-1),"13:10"),key=uid();
      await stamped(when,async()=>{
        await q(`insert into hr_swaps(id,requester,colleague,offered,wanted,offered_revision,wanted_revision,offered_label,wanted_label,reason,submitted)
          values($1,'demo-14','demo-21',$2,$3,$4,$5,$6,$7,$8,$9)`,[key,a.id,b.id,revisionOf.get(a.id),revisionOf.get(b.id),label(a.start)+" â€“ "+label(a.end),label(b.start)+" â€“ "+label(b.end),
          "Antenatal clinic appointment on my shift day; Harriet has agreed to swap.",iso(when)]);
        await q("insert into hr_events(actor,action,record) values('demo-14','Shift swap requested',$1)",[key]);
        await q("insert into hr_notices(employee,message) select id,'A shift swap is awaiting HR review.' from hr_users where active and role in ('HR','SUPER_ADMIN')");
      });
      break swap;
    }

    // ---------- Payroll ----------
    const sacco=new Set([2,5,8,11,13,21,24,28]);
    const terms=people.map((p,i)=>{
      const allowance=Math.round(p.base*(p.role==="MANAGER"?0.2:["Nursing","Maternity"].includes(p.department)?0.15:0.1)/5000)*5000;
      const gross=p.base+allowance;
      const items=[{label:"PAYE",amount:paye(gross)},{label:"NSSF (5%)",amount:Math.round(gross*0.05)}];
      if(sacco.has(i))items.push({label:"Staff SACCO savings",amount:50000});
      if(i===9)items.push({label:"Salary advance recovery",amount:200000});
      return {i,base:p.base,allowance,items,total:items.reduce((n,x)=>n+x.amount,0)};
    });
    await insertMany(q,"hr_pay_terms",["employee","base","allowance","deduction","items"],terms.map(t=>[P(t.i),t.base,t.allowance,t.total,JSON.stringify(t.items)]));
    const withheld=new Set([5,14,39,36,37]); // left for the live "prepare a statement" step
    for(const delta of [-2,-1,0]){
      const period=monthStart(K,delta),prepared=delta===0?new Date(now-5*3600000):at(addDays(monthStart(K,delta+1),-6),"10:00");
      const rows=terms.filter(t=>delta<0?true:!withheld.has(t.i)&&!people[t.i].suspended);
      await insertMany(q,"hr_pay",["id","employee","period","base","allowance","deduction","items","prepared_by","approved_by"],
        rows.map(t=>[uid(),P(t.i),period,t.base,t.allowance,t.total,JSON.stringify(t.items),"demo-1",delta<0?(t.i===0?"demo-15":"demo-0"):null]));
      const month=new Date(period+"T00:00:00Z").toLocaleString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
      await event(prepared,"demo-1","prepared payroll for "+month,period);
      if(delta<0){
        const approved=new Date(prepared.getTime()+DAY+2*3600000);
        await event(approved,"demo-0","approved payroll for "+month,period);
        for(const t of rows)await notify(approved,P(t.i),"Your payroll statement is approved.",delta===-2);
      }
    }

    // ---------- Performance ----------
    const goalIds:string[]=[];
    for(const [n,[who,framework,goal,target,actual,feedback]] of reviewGoals.entries()){
      const key=uid();goalIds.push(key);
      const head=people[who].role==="MANAGER"||people[who].department==="Human Resources"?0:heads[people[who].department];
      const due=actual===null?addDays(K,20+n*3):addDays(K,-15-n*2),assigned=at(addDays(K,-60+n),"09:30");
      await q("insert into hr_reviews(id,employee,goal,framework,target,actual,feedback,due,reviewer) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [key,P(who),goal,framework,target,actual,feedback,due,actual===null?null:P(head)]);
      await event(assigned,"demo-0","goal",key);
      await notify(assigned,P(who),"A performance goal was assigned to you.",true);
      if(actual!==null)await event(at(due,"15:00"),P(head),"evaluate",key);
    }

    // ---------- Service desk ----------
    type Step=[number,string,string,number]; // actor, action, note, hours after creation
    async function ticket(requester:number,owner:number|null,department:string,title:string,description:string,dueIn:number,status:string,agreedIn:number|null,daysAgo:number,steps:Step[]){
      const key=uid(),created=new Date(now-daysAgo*DAY),last=steps.length?new Date(created.getTime()+steps.at(-1)![3]*3600000):created;
      await q(`insert into hr_service_requests(id,requester,owner,department,branch,team_queue,title,description,requested_due,agreed_due,status,revision,created,updated)
        values($1,$2,$3,$4,'arua',$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[key,P(requester),owner===null?null:P(owner),department,owner===null,title,description,addDays(kampalaDay(created.getTime()),dueIn),
        agreedIn===null?null:addDays(kampalaDay(created.getTime()),agreedIn),status,steps.length,iso(created),iso(last)]);
      for(const [actor,action,note,h] of [[requester,"Requested","Sent to "+department+".",0] as Step,...steps]){
        const when=new Date(created.getTime()+h*3600000);
        await q("insert into hr_service_history(request,actor,action,note,created) values($1,$2,$3,$4,$5)",[key,P(actor),action,note,iso(when)]);
        await event(when,P(actor),"Service desk Â· "+action,key);
        for(const who of new Set([requester,owner].filter(x=>x!==null&&x!==actor) as number[]))
          await notify(when,P(who),"Service desk Â· "+(action==="Requested"?"New request":action)+": "+title,when.getTime()<now-2*DAY);
      }
      return key;
    }
    await ticket(8,null,"Pharmacy","Restock Ward 3 emergency trolley","Adrenaline, hydrocortisone and IV cannulas (G20, G22) are below minimum after last night's admissions.",1,"New",null,0.2,[]);
    await ticket(3,15,"Human Resources","Overtime claims for laboratory night cover","Please process overtime for two technologists who covered night samples during the reagent stock-out.",5,"New",null,0.6,[]);
    await ticket(2,5,"Nursing","Update ward infection-control checklist","Revise the daily IPC checklist to include the new sharps-disposal steps and print copies for each bay.",4,"In progress",3,1.5,[[5,"Accepted","Agreed due date: will share draft with In-Charge",2]]);
    await ticket(5,6,"Diagnostics","Missing full blood count for Bed 7","Sample was sent at 08:10 yesterday; result not yet on the patient file.",1,"Waiting",1,2,[[6,"Accepted","Agreed due date set",1],[6,"Waiting","Analyser recalibration in progress; result expected after QC run.",3]]);
    await ticket(5,9,"Diagnostics","Chest X-ray report for OPD referral","Patient referred from OPD needs the chest X-ray report before review clinic.",2,"Resolved",2,3,[[9,"Accepted","Agreed due date set",2],[9,"Resolved","Report uploaded and copy sent to OPD.",20]]);
    await ticket(0,18,"Human Resources","Audit Nursing personnel files","Check each Nursing personnel file has a signed contract, academic papers and current practising licence.",10,"Resolved",8,9,[[18,"Accepted","Agreed due date set",3],[18,"Resolved","Audit complete: 3 files missing licences, list shared with Nursing In-Charge.",150]]);
    const triage=await ticket(4,5,"Nursing","Run triage refresher for OPD nurses","Deliver a one-hour refresher on the triage early-warning score for the OPD nursing team.",7,"Closed",6,14,[[5,"Accepted","Agreed due date set",4],[5,"Resolved","Session delivered to 9 OPD nurses; attendance list attached.",96],[4,"Confirmed","Requester confirmed delivery.",110]]);
    await ticket(17,16,"Pharmacy","Oxytocin stock for labour ward","Labour ward stock is down to 10 ampoules; please replenish before the weekend.",1,"Closed",1,6,[[16,"Accepted","Agreed due date set",1],[16,"Resolved","40 ampoules issued from main store.",6],[17,"Confirmed","Requester confirmed delivery.",9]]);
    await ticket(13,null,"Outpatient","Broken BP machine in Triage Room 2","Digital BP machine gives an error on every reading. Please arrange a replacement.",2,"New",null,0.9,[]);
    const linked=new Date(now-12*DAY);
    await q("insert into hr_service_evidence(request,goal,summary,linked_by,linked) values($1,$2,$3,'demo-0',$4)",[triage,goalIds[1],"Delivered triage refresher to 9 OPD nurses â€“ evidence of mentoring and teaching.",iso(linked)]);
    await event(linked,"demo-0","Service desk Â· Evidence linked",triage);

    // ---------- Recruitment ----------
    const jobs:[string,number,[string,string,string|null][]][]=[
      ["Registered Nurse â€“ Medical Ward",-21,[["Agnes Candiru","Applied",null],["Brian Ociti","Applied",null],["Rose Amandua","Applied",null],["Paul Eyotaru","Interview","3"],["Sylvia Ayikoru","Interview","4"],["Kenneth Asiku","Hired",null]]],
      ["Laboratory Technologist",-14,[["Hellen Ajonye","Applied",null],["Fred Okuonzi","Applied",null],["Juliet Atiku","Interview","6"]]],
      ["Pharmacy Technician",-3,[["Norah Ezaru","Applied",null],["Tom Alioni","Applied",null]]],
    ];
    for(const [title,posted,candidates] of jobs){
      const job=uid(),when=at(addDays(K,posted),"09:00");
      await q("insert into hr_jobs(id,title,branch_id,created_at) values($1,$2,'arua',$3)",[job,title,iso(when)]);
      await event(when,"demo-0","vacancy",job);
      for(const [n,[who,stage,inDays]] of candidates.entries()){
        const key=uid(),email=who.toLowerCase().replace(/[^a-z]+/g,".")+"@example.test",added=new Date(when.getTime()+(n+1)*DAY);
        await q("insert into hr_candidates(id,job_id,name,email,stage,interview) values($1,$2,$3,$4,$5,$6)",[key,job,who,email,stage,inDays?addDays(K,Number(inDays)):stage==="Hired"?addDays(K,posted+10):null]);
        await event(added,"demo-0","candidate",key);
        if(stage!=="Applied")await event(new Date(added.getTime()+3*DAY),"demo-0","interview",key);
        if(stage==="Hired")await event(new Date(added.getTime()+12*DAY),"demo-0","hire",key);
      }
    }

    // ---------- Employee lifecycle ----------
    const tasks:[number,string,string,number,number|null][]=[ // employee, kind, title, due offset, done offset
      [20,"Onboarding","Sign employment contract and confidentiality form",-12,-12],
      [20,"Onboarding","Issue staff ID, uniform and locker",-11,-10],
      [20,"Onboarding","Infection prevention and control orientation",-8,-7],
      [20,"Onboarding","Ward orientation with Nursing In-Charge",2,null],
      [20,"Onboarding","Register on payroll and NSSF",3,null],
      [20,"Onboarding","Probation review meeting",78,null],
      [31,"Onboarding","Laboratory safety induction",-38,-38],
      [31,"Onboarding","Analyser competency sign-off",-20,-22],
      [31,"Onboarding","Probation review meeting",50,null],
      [29,"Resignation","Resignation â€“ relocating to Kampala (last working day in 3 weeks)",21,null],
      [29,"Exit interview","Exit interview with HR",18,null],
      [29,"Exit","Hand over pharmacy store keys and stock records",20,null],
      [29,"Exit","Return staff ID and clear final dues",21,null],
    ];
    for(const [who,kind,title,due,done] of tasks){
      const key=uid(),created=at(addDays(K,kind==="Resignation"||kind.startsWith("Exit")?-2:who===20?-13:-40),"11:00");
      await q("insert into hr_tasks(id,employee,kind,title,due,done) values($1,$2,$3,$4,$5,$6)",[key,P(who),kind,title,addDays(K,due),done===null?null:iso(at(addDays(K,done),"16:00"))]);
      await event(created,kind==="Resignation"?P(who):"demo-0",kind==="Resignation"?"resign":"task",key);
      if(done!==null)await event(at(addDays(K,done),"16:00"),P(who),"complete",key);
    }
    await notify(at(addDays(K,-2),"11:00"),"demo-29","Resignation recorded. See Lifecycle.",true);
    for(const hr of [0,1,15])await notify(at(addDays(K,-2),"11:00"),P(hr),"A resignation awaits review in Lifecycle.");
    await notify(at(addDays(K,-13),"11:00"),"demo-20","Onboarding recorded. See Lifecycle.",true);

    // ---------- Documents (sealed like real uploads when DOCUMENT_KEY is configured) ----------
    const dir=path.resolve(process.env.STORAGE_DIR||"./data/documents");
    const encrypt=/^[a-f0-9]{64}$/i.test(process.env.DOCUMENT_KEY||"");
    const docs:[string,string,number|null,number|null,number,string][]=[ // title, type, staff, expiry offset, issue offset, note
      ["Employment contract â€“ Mary Amia","CONTRACT",12,18,-347,"Fixed-term contract; renewal recommended by Head of Laboratory."],
      ["Employment contract â€“ Esther Naki","CONTRACT",14,35,-330,"Fixed-term contract."],
      ["Employment contract â€“ Collins Ocen","CONTRACT",22,52,-313,"Casual engagement; review hours before renewal."],
      ["Employment contract â€“ Ronald Ezati","CONTRACT",20,353,-12,"Two-year contract with 90-day probation."],
      ["Employment contract â€“ Simon Adriko","CONTRACT",31,325,-40,"Two-year contract with 90-day probation."],
      ["Employment contract â€“ Sharon Nakiru","CONTRACT",38,210,-155,"Fixed-term contract, Nebbi Outreach Clinic."],
      ["Employment contract â€“ Joel Tako","CONTRACT",5,640,-450,"Permanent appointment letter."],
      ["Practising licence â€“ Anna Lema","OTHER",8,95,-270,"Nurses and Midwives Council licence."],
      ["Staff handbook 2026","POLICY",null,null,-120,"Applies to all staff."],
      ["Leave and absence policy","POLICY",null,null,-200,"Approved by the Board."],
      ["Infection prevention and control policy","POLICY",null,null,-90,"Ward and clinic procedures."],
    ];
    await q("select set_config('lifecare.actor','demo-0',true)");
    let documentsSeeded=true;
    try{await mkdir(dir,{recursive:true})}catch{documentsSeeded=false}
    if(documentsSeeded)for(const [title,type,who,expiry,issue,note] of docs){
      const key=uid(),file=title.replace(/[^A-Za-z0-9]+/g,"-").replace(/-+$/,"")+".pdf",storage=key+".pdf"+(encrypt?".enc":"");
      const body=pdf(["Lifecare Hospital - "+title,"",...(who===null?[]:["Employee: "+name(who)]),"Issued: "+addDays(K,issue),...(expiry===null?[]:["Expires: "+addDays(K,expiry)]),"",note,"","FICTIONAL DEMONSTRATION DOCUMENT"]);
      await writeFile(path.join(dir,storage),encrypt?seal(body):body,{flag:"wx"});
      const uploaded=title.startsWith("Practising licence")?new Date(now-150*60000):at(addDays(K,issue),"14:00");
      await stamped(uploaded,()=>q("insert into hr_documents(id,title,type,staff_id,file_name,storage_key,expiry_date,issue_date,notes,created_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [key,title,type,who===null?null:P(who),file,storage,expiry===null?null:addDays(K,expiry),addDays(K,issue),note,iso(past(uploaded))]));
    }

    await q("select set_config('lifecare.actor','demo-0',true)");
    await stamped(new Date(now-100*60000),()=>q("update hr_users set details=details||jsonb_build_object('bankDetails','Demo Bank Â· account on file') where id='demo-20'"));
    await q("select set_config('lifecare.actor','',true)");
    for(const l of leaves.filter(x=>x.status==="MANAGER_APPROVED"))
      await event(l.who===19?new Date(now-200*60000):new Date(l.created.getTime()+26*3600000),P(l.reviewer!),"recommended leave for "+name(l.who),l.id);

    // ---------- A few more personal notices ----------
    await notify(at(addDays(K,-1),"08:00"),"demo-0","You are the hospital roster In-Charge. Open Roster approvals to review submissions.",true);
    await notify(new Date(now-3*3600000),"demo-0","Payroll statements for "+monthStart(K,0).slice(0,7)+" are ready for approval.");
    await notify(new Date(now-2*3600000),"demo-5","Reminder: your Ward 3 duty starts at 07:00. Check the roster for this week.");

    // Activity log and inboxes are listed by id: renumber them in time order so the newest entries appear first.
    for(const [table,cols] of [["hr_events","actor,action,record,created_at"],["hr_notices","employee,message,created_at,seen"]]){
      const rows=(await q(`select ${cols} from ${table} order by created_at,id`)).rows;
      await q(`delete from ${table}`);
      await insertMany(q,table,cols.split(","),rows.map(r=>cols.split(",").map(c=>r[c] instanceof Date?(r[c] as Date).toISOString():r[c])));
    }
  });
}
