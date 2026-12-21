import {annualLST,defaults,paye,statutory,schedule} from "../src/shared/uganda.ts";
import {bankFile,updatePayroll,readPayroll,slips,batches} from "../src/server/payroll.ts";
import {readFinance} from "../src/server/finance.ts";
import {amounts,zero} from "../src/shared/payroll.ts";
import {balances} from "../src/shared/finance.ts";




import {test} from "node:test";
import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {drizzle} from "drizzle-orm/pglite";
import {migrate} from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema.ts";
import {ensureTenant,inTenant} from "../src/db/tenancy.ts";
import {seedTenant} from "../src/db/seed.ts";
import type {Db} from "../src/db/client.ts";
import type {SessionUser} from "../src/shared/meta.ts";




test("Uganda PAYE boundaries, NSSF, LST and loan rounding",()=>{
  for(const [wages,tax] of [[335000,0],[410000,15000],[485000,33750],[500000,38250],[10000000,2888250],[11000000,3288250]])
    assert.equal(paye(wages,"2026-07"),tax);
  assert.equal(paye(500000,"2026-06"),52000);
  assert.equal(paye(410000,"2026-07","Nonresident"),48500);
  assert.equal(annualLST(100000),0);
  assert.equal(annualLST(600001),60000);
  assert.deepEqual(statutory(500000,"2026-07",defaults),{taxable:492500,assessment:30000,local:7500,paye:36000,social:25000,employer:50000});
  assert.equal(statutory(500000,"2026-11",defaults).local,0);
  assert.deepEqual(schedule("2026-12",100,3).map(x=>x.amount),[33,33,34]);
});

test("monthly payroll, stale approvals, posting, access and payment",async()=>{
  const pg=new PGlite();
  try {
    const database=drizzle(pg,{schema});
    await migrate(database,{migrationsFolder:"drizzle"});
    const db=database as unknown as Db;
    async function setup(slug:string):Promise<SessionUser> {
      const t=await ensureTenant(db,{slug,name:slug});
      await inTenant(db,t.id,tx=>seedTenant(tx,{}));
      return {id:crypto.randomUUID(),role:"admin",tenantId:t.id,tenantName:slug,email:"admin@example.test",fullName:"Manager",
        modules:["people","finance","payroll"],payrollRole:"prepare",moduleRevision:0,employeeNo:null,departmentCode:null};
    }
    const a=await setup("a"), b=await setup("b");


    const approver={...a,id:crypto.randomUUID(),payrollRole:"approve"};
    const pay={...a,id:crypto.randomUUID(),payrollRole:"pay"};
    const me={...a,id:crypto.randomUUID(),payrollRole:"",employeeNo:"EMP1"};
    const [employee]=await inTenant(db,a.tenantId,tx=>tx.insert(schema.employees).values({
      bankName:"Test Bank",bankAccountNo:"001234",no:"EMP1",firstName:"Test",lastName:"Employee",fullName:"Test Employee",employmentDate:"2024-04-16"
    }).returning());
    const act=(action:string,input:object,u=a)=>inTenant(db,u.tenantId,tx=>updatePayroll(tx,u,{action,...input}));
    const list=(u=a)=>inTenant(db,u.tenantId,tx=>readPayroll(tx,u));
    const mine=(u=me)=>inTenant(db,u.tenantId,tx=>slips(tx,u));
    const month="2024-04",day="2024-04-30";
    const profile={employee:employee.id,month,base:1000000,deduction:5000,allowance:100000};
    await act("Profile",profile);
    const run=await act("Create",{month,day});
    await assert.rejects(act("Create",{month,day}),/already/);
    assert.equal((await list(b)).runs.length,0);
    await assert.rejects(list(me),/access/);
    assert.equal((await list()).runs[0].lines[0].base,500000);
    await assert.rejects(act("Submit",{...run,revision:0}),/exceptions/);
    const input={...run,rows:[{...zero,no:"EMP1",paye:30000,employer:20000}],verified:true};
    await assert.rejects(act("Inputs",{...input,rows:[...input.rows,...input.rows],revision:0}),/duplicates/);
    await assert.rejects(act("Inputs",{...input,revision:0},approver),/permission/);
    await act("Inputs",{...input,revision:0});
    await act("Submit",{...run,revision:1});
    await assert.rejects(act("Approve",{...run,revision:2},{...a,payrollRole:"approve"}),/different/);
    await act("Profile",{...profile,revision:0});
    await assert.rejects(act("Approve",{...run,revision:2},approver),/changed/);
    await act("Return",{...run,revision:2,note:"Adjustment"},approver);
    await act("Recalculate",{...run,revision:3});
    await act("Inputs",{...input,revision:4});
    await act("Submit",{...run,revision:5});
    await act("Approve",{...run,revision:6},approver);
    assert.equal((await mine()).length,0);
    await act("Post",{...run,revision:7});
    await assert.rejects(act("Post",{...run,revision:7}),/changed/);
    assert.equal((await mine())[0].amounts.net,450500);
    assert.equal(amounts((await list()).runs[0].lines[0]).cost,605000);
    const batch=await inTenant(db,a.tenantId,tx=>batches(tx,pay));
    assert(!("lines" in batch[0]));
    const file=(revision:number,u:SessionUser=pay)=>inTenant(db,u.tenantId,tx=>bankFile(tx,u,run.id,revision));
    await assert.rejects(file(8,a),/officer/);
    assert.equal((await file(8)).rows[0][3],"001234");
    await act("Pay",{...run,revision:8,no:"EMP1",amount:200000,reference:"P1"},pay);
    await assert.rejects(act("Reverse",{...run,revision:9,note:"wrong"}),/unavailable/);
    const part=balances((await inTenant(db,a.tenantId,tx=>readFinance(tx,a))).entries);
    assert.equal(part("2400"),-250500000);
    assert.equal(part("1010"),-200000000);
    assert.equal((await file(9)).rows[0][4],"250500");
    await assert.rejects(act("Pay",{...run,revision:9,no:"EMP1",amount:250501,reference:"P2"},pay),/balance/);
    await act("Pay",{...run,revision:9,reference:"B1"},pay);
    await assert.rejects(act("Reverse",{...run,revision:10,note:"wrong"}),/unavailable/);
    const net=balances((await inTenant(db,a.tenantId,tx=>readFinance(tx,a))).entries);
    assert.equal(net("2400"),0);
    assert.equal(net("1010"),-450500000);
    assert.equal(net("2410"),-67000000);
    const loan=await act("Loan",{no:"EMP1",month:"2024-05",principal:300000,months:3,reference:"L1"});
    await assert.rejects(act("Accept source",{source:loan.id},{...a,payrollRole:"approve"}),/independent/);
    await act("Accept source",{source:loan.id},approver);
    await act("Attendance",{month:"2024-05",rows:[{reference:"A",no:"EMP1",hours:2,rate:20000,unpaidDays:1}]});
    const time=(await list()).sources.find(s=>s.kind==="Attendance")!;
    await act("Accept source",{source:time.id},approver);
    const second=await act("Create",{month:"2024-05",day:"2024-05-31"});
    await act("Recalculate",{...second,revision:0});
    await act("Inputs",{...input,...second,revision:1});
    const l=(await list()).runs[0].lines[0];
    assert.equal(l.calc?.loan,100000);
    assert.equal(l.calc?.timePay,40000);
    assert.equal(l.calc?.unpaid,32258);
    await act("Submit",{...second,revision:2});
    await act("Approve",{...second,revision:3},approver);
    await act("Post",{...second,revision:4});
    assert.equal((await mine()).length,2);
    await assert.rejects(act("Pay",{...second,revision:5,reference:"B1"},pay),/already/);
    await act("Reverse",{...second,revision:5,note:"Correction"});
    assert.equal((await mine()).length,1);
    const corrected=balances((await inTenant(db,a.tenantId,tx=>readFinance(tx,a))).entries);
    assert.equal(corrected("2400"),0);
    assert.equal(corrected("5500"),550000000);
    await assert.rejects(mine({...me,employeeNo:"EMP2"}),/unavailable/);
    await assert.rejects(list({...a,modules:["people"]}),/disabled/);
  }finally{await pg.close()}
});
