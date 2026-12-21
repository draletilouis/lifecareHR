import {balances} from "../src/shared/finance.ts";
import {bankLines,taxReturn,suggest} from "../src/shared/operations.ts";
import {submit} from "../src/server/filing.ts";
import {acceptFiling,readFinance,updateFinance} from "../src/server/finance.ts";
import {initialTax} from "../src/shared/tax.ts";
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

import {updateInventory} from "../src/server/inventory.ts";


test("bank matching, depreciation, period close and filing controls",async()=>{
  const pg=new PGlite();
  try {
    const database=drizzle(pg,{schema});
    await migrate(database,{migrationsFolder:"drizzle"});
    const db=database as unknown as Db;
    async function setup(slug:string):Promise<SessionUser> {
      const t=await ensureTenant(db,{slug,name:slug});
      await inTenant(db,t.id,tx=>seedTenant(tx,{}));
      return {id:crypto.randomUUID(),role:"admin",tenantId:t.id,tenantName:slug,email:"admin@example.test",fullName:"Manager",
        modules:["inventory","tax","finance"],moduleRevision:0,employeeNo:null,departmentCode:null};
    }
    const a=await setup("a"), b=await setup("b");

    const act=(action:string,input:object={},u=a)=>inTenant(db,u.tenantId,tx=>updateFinance(tx,u,{action,...input}));
    const books=(u=a)=>inTenant(db,u.tenantId,tx=>readFinance(tx,u));
    const values={code:"FA-1",name:"Laptop",day:"2024-02-10",life:3,cost:101,residual:1,funding:"1010"};
    const {no}=await act("Asset",values);
    await assert.rejects(act("Asset",values),/already/i);
    await assert.rejects(act("Reverse",{no,day:values.day,id:crypto.randomUUID(),description:"X"}),/manual/);
    const entries=(await books()).entries;
    const bank=bankLines(entries,[],"2024-02-29");
    assert.equal(bank.length,1);
    const lines=suggest([{date:values.day,amount:-101000,reference:"FA-1",match:""}],bank);
    const statement={day:"2024-02-29",opening:0,closing:-101000,lines};
    await assert.rejects(act("Bank",{...statement,closing:10}),/totals/);
    await assert.rejects(act("Bank",{...statement,lines:[...lines,...lines]}),/once/);
    await act("Bank",statement);
    await assert.rejects(act("Bank",statement),/last statement/);
    await assert.rejects(act("Close",{day:"2024-02-29"}),/depreciation/);
    const dep={code:"FA-1",count:3,day:"2024-04-30",previous:0};
    await act("Depreciate",dep);
    await assert.rejects(act("Depreciate",dep),/Schedule/);
    const net=balances((await books()).entries);
    assert.equal(net("1500")+net("1510"),1000);
    assert.equal(net("5400"),100000);
    await act("Close",{day:dep.day});
    await inTenant(db,a.tenantId,tx=>updateInventory(tx,a,{action:"TaxSetup",...initialTax,registered:true,tin:"T1"}));
    const month="2024-03",report=taxReturn((await books()).entries,month,"T1");
    const filing={month,review:JSON.stringify(report)};
    await assert.rejects(act("File",filing),/provider/);
    process.env.FINANCE_FILING_PROVIDERS=JSON.stringify({[a.tenantId]:{url:"https://filing.invalid",token:"test"}});
    const first=await act("File",filing),retry=await act("File",filing);
    assert("delivery" in first&&first.delivery&&"delivery" in retry&&retry.delivery);
    const id=first.delivery.id;
    assert.equal(id,retry.delivery.id);
    const original=globalThis.fetch;
    try{
      globalThis.fetch=async()=>Response.json({status:"processing"});
      await assert.rejects(submit(a.tenantId,id,report),/unconfirmed/);
      globalThis.fetch=async()=>Response.json({status:"accepted",id,receipt:"OK-42"});
      const receipt=await submit(a.tenantId,id,report);
      await inTenant(db,a.tenantId,tx=>acceptFiling(tx,a,id,receipt));
    }finally{globalThis.fetch=original;delete process.env.FINANCE_FILING_PROVIDERS;}
    await assert.rejects(act("File",filing),/already/);
    await assert.rejects(act("Record",{month:"2024-02",review:"stale",receipt:"123"}),/changed/);
    assert.equal((await books(b)).records.length,0);
  }finally{await pg.close();}
});
