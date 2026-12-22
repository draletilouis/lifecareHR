import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import {ensureTenant,inTenant} from "../src/db/tenancy.ts";
import {seedTenant} from "../src/db/seed.ts";
import {readPayroll,slips,updatePayroll} from "../src/server/payroll.ts";
import {addDays,amounts,periodName,runsLeft,span,type PayLine} from "../src/shared/payroll.ts";
import {defaults,spread,statutory} from "../src/shared/uganda.ts";
import type {Db} from "../src/db/client.ts";
import type {SessionUser} from "../src/shared/meta.ts";

test("one run a month is taxed exactly as before",()=>{
  const none={runs:0,wages:0,paye:0,social:0,local:0,employer:0};
  for(const month of ["2026-06","2026-09","2026-11"])for(const tax of ["Resident","Nonresident","Secondary"] as const)for(const nssf of [true,false])
    for(let wages=0;wages<=12_000_000;wages+=333_333)
      assert.deepEqual(spread(wages,month,{...defaults,tax,nssf},none,0),statutory(wages,month,{...defaults,tax,nssf}));
});

test("periods and the runs expected in a month",()=>{
  const half={month:"2026-02",day:"2026-02-28",cycle:"Twice" as const};
  assert.deepEqual(span({...half,start:"2026-02-01"}),{from:"2026-02-01",to:"2026-02-15"});
  assert.deepEqual(span({...half,start:"2026-02-16"}),{from:"2026-02-16",to:"2026-02-28"});
  const week={month:"2026-11",cycle:"Weekly" as const,start:"2026-10-26",day:"2026-11-01"};
  assert.equal(periodName(week),"2026-10-26 to 2026-11-01");
  assert.equal(runsLeft(week),4);
  assert.equal(runsLeft({...week,day:"2026-11-29"}),0);
});

async function books(){
  const pg=new PGlite(),database=drizzle(pg,{schema});
  await migrate(database,{migrationsFolder:"drizzle"});
  const db=database as unknown as Db,t=await ensureTenant(db,{slug:"a",name:"a"});
  await inTenant(db,t.id,tx=>seedTenant(tx,{}));
  const a:SessionUser={id:crypto.randomUUID(),role:"admin",tenantId:t.id,tenantName:"a",email:"a@example.test",fullName:"A",
    modules:["people","finance","payroll"],payrollRole:"prepare",moduleRevision:0,employeeNo:null,departmentCode:null};
  const approver={...a,id:crypto.randomUUID(),payrollRole:"approve"};
  const act=(action:string,input:object,u=a)=>inTenant(db,t.id,tx=>updatePayroll(tx,u,{action,...input}));
  const read=()=>inTenant(db,t.id,tx=>readPayroll(tx,a));
  const hire=async(no:string,extra:object={})=>(await inTenant(db,t.id,tx=>tx.insert(schema.employees).values({no,firstName:no,lastName:"T",fullName:no,
    bankName:"Bank",bankAccountNo:"0"+no,employmentDate:"2024-01-01",...extra}).returning()))[0].id;
  const profile=(employee:string,month:string,base:number,cycle?:string,extra:object={})=>act("Profile",{employee,month,base,allowance:0,deduction:0,cycle,...extra});
  const find=async(id:string)=>(await read()).runs.find(r=>r.id===id)!;
  async function post(id:string){
    for(const [action,u] of [["Verify",a],["Submit",a],["Approve",approver],["Post",a]] as const)await act(action,{id,revision:(await find(id)).revision},u);
    return find(id);
  }
  const week=async(start:string)=>(await act("Create",{cycle:"Weekly",start,day:addDays(start,6)})).id;
  const sum=(lines:PayLine[],f:(l:PayLine)=>number)=>lines.reduce((n,l)=>n+f(l),0);
  const mine=(no:string)=>inTenant(db,t.id,tx=>slips(tx,{...a,employeeNo:no}));
  return {pg,a,approver,act,read,hire,profile,find,post,week,sum,mine};
}

test("weekly pay adds up to the monthly tax, with loans, adjustments and reversal",async()=>{
  const b=await books();
  try{
    const w=await b.hire("W1"),m=await b.hire("M1");
    await b.profile(w,"2026-08",250000,"Weekly");await b.profile(m,"2026-09",1000000);
    const loan=await b.act("Loan",{no:"W1",month:"2026-09",principal:100001,months:2,reference:"L1"});
    await b.act("Accept source",{source:loan.id},b.approver);
    // September has four Sundays, so four weekly runs of 250,000 make 1,000,000.
    const lines:PayLine[]=[],ids:string[]=[];
    for(const start of ["2026-08-31","2026-09-07","2026-09-14","2026-09-21"]){
      const id=await b.week(start),run=await b.post(id);
      assert.deepEqual(run.lines.map(l=>l.no),["W1"]);
      lines.push(run.lines[0]);ids.push(id);
    }
    const month=statutory(1000000,"2026-09",defaults);
    assert.equal(b.sum(lines,l=>l.paye),month.paye);
    assert.equal(b.sum(lines,l=>l.local),month.local);
    assert.equal(b.sum(lines,l=>l.social),month.social);
    assert.equal(b.sum(lines,l=>l.employer),month.employer);
    assert.equal(b.sum(lines,l=>l.calc!.taxable),month.taxable);
    assert.equal(b.sum(lines,l=>l.calc!.loan),50000);
    // Equal weeks are taxed evenly, not bunched into the last one.
    assert(Math.max(...lines.map(l=>l.paye))-Math.min(...lines.map(l=>l.paye))<=1);
    // The monthly run leaves weekly staff out and is unchanged.
    const monthly=await b.post((await b.act("Create",{month:"2026-09",day:"2026-09-30"})).id);
    assert.deepEqual(monthly.lines.map(l=>[l.no,l.paye,l.local,amounts(l).net]),[["M1",182250,20000,747750]]);
    // Reversal goes backwards for the same people, and does not involve anyone else's runs.
    await assert.rejects(b.act("Reverse",{id:ids[2],revision:(await b.find(ids[2])).revision,note:"x"}),/later posted/);
    await b.act("Reverse",{id:ids[3],revision:(await b.find(ids[3])).revision,note:"Correction"});
    const again=await b.week("2026-09-21"),redo=await b.find(again);
    assert.equal(redo.no,"PAY-W-2026-09-21-2");
    assert.equal(redo.lines[0].paye,lines[3].paye);
    await b.post(again);
    // The second and last month of the loan takes the odd shilling. October has Sundays on 4, 11, 18 and 25.
    let recovered=0;
    for(const start of ["2026-09-28","2026-10-05","2026-10-12","2026-10-19"])recovered+=(await b.post(await b.week(start))).lines[0].calc!.loan;
    assert.equal(recovered,50001);
    // November has five Sundays. An adjustment goes in one run only, then another can be added.
    const nov:PayLine[]=[];
    for(const [i,start] of ["2026-10-26","2026-11-02","2026-11-09","2026-11-16","2026-11-23"].entries()){
      if(i===1||i===3){
        const s=await b.act("Attendance",{month:"2026-11",rows:[{no:"W1",reference:"T"+i,hours:2,rate:5000,unpaidDays:i===3?1:0}]});
        await b.act("Accept source",{source:s.id},b.approver);
        await assert.rejects(b.act("Attendance",{month:"2026-11",rows:[{no:"W1",reference:"T9",hours:1,rate:1,unpaidDays:0}]}),/still waiting/);
      }
      nov.push((await b.post(await b.week(start))).lines[0]);
    }
    assert.deepEqual(nov.map(l=>l.calc!.attendance),["","T1","","T3",""]);
    assert.equal(nov[3].calc!.unpaid,Math.round(250000/7));
    const wages=b.sum(nov,l=>l.calc!.wages);
    assert.equal(wages,1250000+20000-Math.round(250000/7));
    assert.equal(b.sum(nov,l=>l.paye),statutory(wages,"2026-11",defaults).paye);
    assert.equal(b.sum(nov,l=>l.calc!.loan),0);
    assert.equal((await b.mine("W1"))[0].period,"2026-11-23 to 2026-11-29");
  }finally{await b.pg.close()}
});

test("twice a month, order of runs, overlaps and changing cycle",async()=>{
  const b=await books();
  try{
    const e=await b.hire("T1"),c=await b.hire("C1"),late=await b.hire("L1",{employmentDate:"2026-10-20"});
    await b.hire("NONE");
    await b.profile(e,"2026-10",600000,"Twice");await b.profile(late,"2026-10",600000,"Twice");
    await assert.rejects(b.profile(e,"2026-10",1,"Daily"),/pay cycle/);
    const half=(n:string,day:string)=>b.act("Create",{cycle:"Twice",month:"2026-10",half:n,day});
    await assert.rejects(half("2","2026-10-15"),/after the period starts/);
    const h1=await half("1","2026-10-15"),h2=await half("2","2026-10-31");
    await assert.rejects(half("1","2026-10-16"),/already have a run/);
    await b.act("Verify",{id:h2.id,revision:0});
    await assert.rejects(b.act("Submit",{id:h2.id,revision:1}),/PAY-2026-10-H1 first/);
    const first=await b.post(h1.id);
    assert.deepEqual(first.lines.map(l=>l.no),["T1"]);
    await b.act("Recalculate",{id:h2.id,revision:1});
    const second=await b.post(h2.id),of=(no:string)=>[...first.lines,...second.lines].filter(l=>l.no===no);
    const whole=statutory(1200000,"2026-10",defaults);
    assert.equal(b.sum(of("T1"),l=>l.paye),whole.paye);
    assert.equal(b.sum(of("T1"),l=>l.local),whole.local);
    // Joined on the 20th: 12 of the 16 days, taxed on that month's actual pay.
    assert.equal(of("L1")[0].base,450000);
    assert.equal(of("L1")[0].paye,statutory(450000,"2026-10",defaults).paye);
    // Weekly until November, monthly from December: no day is paid twice or missed.
    await b.profile(c,"2026-11",140000,"Weekly");await b.profile(c,"2026-12",620000,"Monthly");
    const week=await b.week("2026-11-30");
    assert.equal((await b.find(week)).month,"2026-12");
    await assert.rejects(b.act("Create",{cycle:"Weekly",start:"2026-12-03",day:"2026-12-09"}),/already have a run/);
    const w=(await b.post(week)).lines.find(l=>l.no==="C1")!;
    assert.equal(w.base,140000);
    const dec=(await b.find((await b.act("Create",{month:"2026-12",day:"2026-12-31"})).id)).lines;
    assert.deepEqual(dec.map(l=>l.no),["C1","NONE"]);
    const d=dec[0];
    assert.equal(d.days,25);
    assert.equal(d.base,500000);
    assert.equal(d.paye+w.paye,statutory(640000,"2026-12",defaults).paye);
    for(const bad of [{cycle:"Weekly",start:"2026-02-30",day:"2026-11-08"},{cycle:"Weekly",start:"2026-11-02",day:"2026-11-20"},{cycle:"Yearly",month:"2026-11",day:"2026-11-30"},{month:"2026-11",day:"2026-11-31"}])
      await assert.rejects(b.act("Create",bad),(x:Error&{status?:number})=>x.status===400&&x.message.startsWith("Choose "));
  }finally{await b.pg.close()}
});
