import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import {ensureTenant,inTenant} from "../src/db/tenancy.ts";
import type {Db} from "../src/db/client.ts";
import type {SessionUser} from "../src/shared/meta.ts";
import {defaultModules} from "../src/shared/modules.ts";
import {balance,duration,register} from "../src/shared/time.ts";
import {readTime,updateTime} from "../src/server/time.ts";
import {readPayroll,updatePayroll} from "../src/server/payroll.ts";

test("Time registers, staged decisions, entitlement, swaps and payroll isolation",async()=>{
  const pg=new PGlite();
  try{
    const orm=drizzle(pg,{schema});
    await migrate(orm,{migrationsFolder:"drizzle"});
    const db=orm as unknown as Db;
    const org=await ensureTenant(db,{slug:"time",name:"Time"});
    const [a,b]=await inTenant(db,org.id,tx=>tx.insert(schema.employees).values(["A","B","C","D"].map(no=>({
      no,firstName:no,lastName:"Person",fullName:no+" Person",departmentCode:"N",employmentDate:"2020-01-01"
    }))).returning());
    function user(employeeNo:string,role:SessionUser["role"]):SessionUser{
      return {id:crypto.randomUUID(),tenantId:org.id,tenantName:"Time",role,employeeNo,departmentCode:"N",fullName:employeeNo,email:"",modules:defaultModules,moduleRevision:0};
    }
    const staff=user("A","staff"),other=user("B","staff"),head=user("C","head"),hr=user("D","hr");
    const run=(u:SessionUser,action:string,fields:Record<string,unknown>={})=>inTenant(db,org.id,tx=>updateTime(tx,u,{action,...fields}));
    const get=(u=hr)=>inTenant(db,org.id,tx=>readTime(tx,u));
    const step=(u:SessionUser,action:string,id:string,revision:number)=>run(u,action,{id,revision});
    const fields={employee:a.id,label:"Annual",day:"2025-03-07",end:"2025-03-10",cover:b.id};
    await assert.rejects(run(staff,"Leave",fields),/Insufficient/);
    await run(hr,"Allocation",{employee:"all",year:2025,units:10,label:"Annual",note:"Opening"});
    await run(hr,"Holiday",{day:fields.day,label:"Local holiday"});
    const leave=(await run(staff,"Leave",fields))!;
    assert.equal(balance((await get()).rows,a.id,"2025","Annual").pending,1);
    assert(!(await get(other)).rows.some(r=>r.id===leave.id));
    await assert.rejects(run(other,"Leave",{...fields,employee:b.id,cover:""}),/overlaps/);
    await assert.rejects(step(staff,"Approve",leave.id,0));
    await assert.rejects(step(hr,"Approve",leave.id,0),/department head/);
    await step(head,"Approve",leave.id,0);
    await assert.rejects(step(hr,"Approve",leave.id,0),/changed/);
    await assert.rejects(step(head,"Approve",leave.id,1));
    const status=async()=>register((await get(staff)).rows,a.id,"2025-03-10","2025-03-11","10:00").status;
    assert.notEqual(await status(),"On leave");
    await step(hr,"Approve",leave.id,1);
    assert.equal(await status(),"On leave");
    const conflict=(await run(head,"Import",{rows:[{no:a.no,day:"2025-03-10",startTime:"08:00",finish:"17:00"}]}))!;
    await assert.rejects(step(hr,"Approve",conflict.id,0),/Approved leave/);
    await run(hr,"Reject",{...conflict,revision:0,reason:"Invalid device entry"});
    assert.equal(balance((await get()).rows,a.id,"2025","Annual").used,1);
    assert.deepEqual((await get(other)).cover,[{employee:a.id,days:["2025-03-10"]}]);
    await run(hr,"Cancel",{...leave,revision:2,reason:"Dates changed"});
    assert.notEqual(await status(),"On leave");
    assert.equal(balance((await get()).rows,a.id,"2025","Annual").remaining,10);
    const unpaid=(await run(staff,"Leave",{...fields,label:"Unpaid"}))!;
    await step(head,"Approve",unpaid.id,0);
    await step(hr,"Approve",unpaid.id,1);
    assert.equal(await status(),"On leave");
    const shift=async(employee:string,day:string)=>{
      const r=(await run(head,"Shift",{employee,day,label:"Ward",startTime:"08:00",finish:"16:00"}))!;
      await step(head,"Submit",r.id,0);
      await assert.rejects(step(head,"Approve",r.id,1));
      await step(hr,"Approve",r.id,1);
      await run(head,"Batch",{step:"Publish",items:[{id:r.id,revision:2}]});
      return r.id;
    };
    const day="2025-03-11";
    await shift(a.id,day);
    const time=(await run(staff,"Correction",{day,employee:a.id,startTime:"08:15",finish:"17:15",note:"Missed punch"}))!;
    await step(head,"Approve",time.id,0);
    const {rows}=await get();
    assert.equal(duration("22:00","06:00"),480);
    assert.equal(register(rows,a.id,day,day,"10:00").late,15);
    assert.equal(register(rows,a.id,day,day,"10:00").extra,60);
    const pay=(action:string,fields:Record<string,unknown>,approve=false)=>inTenant(db,org.id,tx=>updatePayroll(tx,
      approve?{...head,payrollRole:"approve"}:{...hr,payrollRole:"prepare"},{action,...fields}));
    const month="2025-03";
    await pay("Profile",{employee:a.id,month,base:3100000,allowance:0,deduction:0});
    const entry={no:a.no,hours:1,register:true,rate:25000,reference:"Register",unpaidDays:0};
    await assert.rejects(pay("Attendance",{month,rows:[entry]}),/independent/);
    await pay("Create",{month,day:"2025-03-31"});
    const draft=await inTenant(db,org.id,tx=>readPayroll(tx,{...hr,payrollRole:"prepare"}));
    const line=draft.runs[0].lines.find(l=>l.employee===a.id)!;
    assert.ok(!("register" in draft));
    assert.equal(line.calc?.timePay,0);
    assert.equal(line.calc?.unpaid,0);
    assert.equal(line.calc?.wages,3100000);
    const source=await pay("Attendance",{month,rows:[{...entry,register:false,unpaidDays:1}]});
    await pay("Accept source",{source:source.id},true);
    await run(hr,"Cancel",{...unpaid,revision:2,reason:"Dates changed"});
    const imported=(await run(head,"Import",{rows:[{no:a.no,day:"2025-03-12",startTime:"08:15",finish:"17:00"}]}))!;
    await assert.rejects(step(head,"Approve",imported.id,0));
    await step(hr,"Approve",imported.id,0);
    assert.equal(register((await get()).rows,a.id,"2025-03-12",day,"10:00").worked,525);
    const x=await shift(a.id,"2090-04-01"),y=await shift(b.id,"2090-04-02");
    const swap=(await run(staff,"Swap",{id:x,revision:3,other:y}))!;
    await step(other,"Accept",swap.id,0);
    await step(head,"Approve",swap.id,1);
    assert.equal((await get()).rows.find(r=>r.id===x)?.employee,b.id);
    await run(staff,"Clock in");
    await assert.rejects(run(staff,"Clock in"),/Already/);
    await assert.rejects(run({...staff,modules:["people"]},"Clock in"));
  }finally{await pg.close()}
});
