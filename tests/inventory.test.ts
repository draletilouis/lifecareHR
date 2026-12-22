import {initialTax,splitVat,taxTotals} from "../src/shared/tax.ts";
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
import {balances} from "../src/shared/inventory.ts";
import {readInventory,updateInventory,stockCues,inventoryAttachment} from "../src/server/inventory.ts";
import {changeModule,settings} from "../src/server/modules.ts";

test("inventory posting, approvals, lot allocation, count integrity and isolation",async()=>{
  const pg=new PGlite();
  try {
    const database=drizzle(pg,{schema});
    await migrate(database,{migrationsFolder:"drizzle"});
    const db=database as unknown as Db;
    async function setup(slug:string):Promise<SessionUser> {
      const t=await ensureTenant(db,{slug,name:slug});
      await inTenant(db,t.id,tx=>seedTenant(tx,{}));
      return {id:crypto.randomUUID(),role:"admin",tenantId:t.id,tenantName:slug,email:"admin@example.test",fullName:"Manager",
        modules:["inventory"],moduleRevision:0,employeeNo:null,departmentCode:null};
    }
    const a=await setup("a"), b=await setup("b");
    const operator:SessionUser={...a,id:crypto.randomUUID(),role:"staff",inventoryRole:"operator"};
    const viewer:SessionUser={...operator,inventoryRole:"view"};
    const act=(action:string,data:object={},u=a)=>inTenant(db,u.tenantId,tx=>updateInventory(tx,u,{action,...data}));
    const read=(u=a)=>inTenant(db,u.tenantId,tx=>readInventory(tx,u));
    const result=async()=>balances((await read()).entries);
    await assert.rejects(read({...viewer,inventoryRole:""}),/access/);
    await assert.rejects(act("Draft",{},viewer),/permission/);
    await act("Setup",{kind:"Location",code:"B",name:"Branch"});
    const values={name:"Supply",unit:"PCS",pack:"BOX",factor:10,tracked:true,category:"GENERAL",barcode:"12345",cost:50};
    await assert.rejects(act("Item",values,operator),/permission/);
    await assert.rejects(act("Import",{items:[values,values]}),/Duplicate/);
    assert.equal((await read()).items.length,0);
    const {id:itemId}=await act("Item",values);
    const line={itemId,unit:"PCS",quantity:5,cost:50,lot:"A",expiry:"2090-01-01"};
    function draft(kind:string,lines:object[],u=a){
      return act("Draft",{kind,location:"MAIN",destination:"B",reason:"Test",lines},u);
    }
    async function post(kind:string,lines:object[]) {
      const doc=await draft(kind,lines);
      return act("Post",{...doc,revision:0});
    }
    const receipt=await draft("Receipt",[line,{...line,lot:"Z",quantity:1,unit:"BOX",expiry:"2091-02-01"},
      {...line,lot:"OLD",expiry:"2000-01-01"}],operator);
    await act("Submit",{...receipt,revision:0},operator);
    await assert.rejects(act("Post",{...receipt,revision:1},operator),/permission/);
    await assert.rejects(inTenant(db,a.tenantId,tx=>inventoryAttachment(tx,a,"stockJournal",receipt.id,true)),/locked/);
    await assert.rejects(inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"inventory",enabled:false,revision:0})),/open/);
    await act("Post",{...receipt,revision:1});
    await assert.rejects(act("Post",{...receipt,revision:1}),/changed/);
    assert.equal((await read(b)).items.length,0);
    await assert.rejects(draft("Receipt",[line],b),/active item/);
    await assert.rejects(inTenant(db,b.tenantId,tx=>inventoryAttachment(tx,b,"inventory",itemId,false)),/unavailable/);
    const automatic={itemId,unit:"PCS",quantity:7};
    const transfer=await post("Transfer",[automatic]);
    const transferred=await result();
    assert.equal(transferred.find(r=>r.location==="B" && r.lot==="A")?.balance,5000);
    assert.equal(transferred.find(r=>r.location==="B" && r.lot==="Z")?.balance,2000);
    assert.equal(transferred.reduce((n,r)=>n+r.valueAfter,0),1000000);
    await assert.rejects(act("Reverse",{...receipt,revision:2,comment:"Correct"}),/Later/);
    await act("Reverse",{...transfer,revision:1,comment:"Correction"});
    const lots=await result();
    const expected=lots.find(r=>r.lot==="A" && r.location==="MAIN")!.entryNo;
    const count=await draft("Count",[{...line,expected,quantity:0}]);
    await post("Issue",[automatic]);
    await assert.rejects(act("Post",{...count,revision:0}),/Recount/);
    await act("Cancel",{...count,revision:0,comment:"Recount"});
    const shortage=await draft("Issue",[{...automatic,quantity:9}]);
    const before=(await read()).entries.length;
    await assert.rejects(act("Post",{...shortage,revision:0}),/insufficient/);
    assert.equal((await read()).entries.length,before);
    await act("Cancel",{...shortage,revision:0,comment:"Insufficient"});
    assert.equal((await inTenant(db,a.tenantId,tx=>stockCues(tx,a))).expiry,1);
    await post("Disposal",[{...line,lot:"OLD"}]);
    const now=(await result()).find(r=>r.lot==="Z" && r.location==="MAIN")!;
    await post("Count",[{...line,lot:"Z",expiry:"2091-02-01",quantity:2.125,expected:now.entryNo}]);
    assert.equal((await result()).reduce((n,r)=>n+r.balance,0),2125);
    await assert.rejects(inTenant(db,a.tenantId,tx=>tx.delete(schema.stockEntries)));
    await inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"purchases",enabled:false,revision:0}));
    a.moduleRevision++;
    a.modules=["inventory","tax"];
    const setupTax={...initialTax,tin:"123",registered:true,recoverable:true,defaultCode:"VAT-STD"};
    await assert.rejects(act("TaxSetup",setupTax,{...a,role:"staff",inventoryRole:"manager"}),/administrator/);
    await act("TaxSetup",setupTax);
    assert.equal((await read({...b,modules:a.modules})).tax?.registered,false);
    const delivery={kind:"Receipt",reason:"Purchase",reference:"INV-1",location:"MAIN",supplier:"Example",taxRevision:1,
      paid:true,withhold:true,lines:[{...line,quantity:1,cost:11800,unit:"BOX",lot:"TAX"}],tax:{totals:{stock:0}}};
    await assert.rejects(act("Draft",{...delivery,paid:false}),/full payment/);
    await assert.rejects(act("Draft",{...delivery,reference:""}),/invoice/);
    const purchase=await act("Draft",delivery);
    await assert.rejects(inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"tax",enabled:false,revision:1})),/open/);
    await act("Post",{...purchase,revision:0});
    const stale=await act("Draft",delivery);
    await act("TaxSetup",{...initialTax,revision:1,rate:20});
    await assert.rejects(act("Post",{...stale,revision:0}),/Tax setup changed/);
    await act("Cancel",{...stale,revision:0,comment:"Changed"});
    const data=await read();
    assert.deepEqual(data.journals.find(j=>j.id===purchase.id)?.tax?.totals,
      {net:100000000,vat:18000000,credit:18000000,gross:118000000,stock:100000000,withheld:6000000,payable:112000000});
    assert.equal(data.entries.find(e=>e.journalId===purchase.id)?.value,100000000);
    await act("Reverse",{...purchase,revision:1,comment:"Test"});
    assert.equal((await read()).entries.filter(e=>e.journalId===purchase.id).reduce((n,e)=>n+e.value,0),0);
    await inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"tax",enabled:false,revision:1}));
    a.modules=["inventory"];
    a.moduleRevision++;
    assert.equal((await read()).journals.find(j=>j.id===purchase.id)?.tax,null);
    await assert.rejects(act("Draft",delivery),/disabled/);
    await assert.rejects(inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"sales",enabled:false,revision:2})),/Services requires Sales/);
    await inTenant(db,a.tenantId,async tx=>{
      for(const id of ["deals","restaurant","services","sales"])await changeModule(tx,a,{id,enabled:false,revision:(await settings(tx)).revision});
    });
    a.moduleRevision+=4;
    // Modules built on Inventory come off first.
    await assert.rejects(inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"inventory",enabled:false,revision:6})),/requires Inventory/);
    await inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"transfers",enabled:false,revision:6}));
    await inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"supplies",enabled:false,revision:7}));
    await inTenant(db,a.tenantId,tx=>changeModule(tx,a,{id:"inventory",enabled:false,revision:8}));
    a.moduleRevision+=3;
    await assert.rejects(read(),/disabled/);
  } finally {await pg.close();}
});

test("mixed VAT lines, capitalised VAT and fractional rounding",()=>{
  const lines=["VAT-STD","VAT-0","VAT-EXEMPT","VAT-NONE"].map(code=>splitVat(100000,code,18,false,false));
  assert.deepEqual(taxTotals(lines,0),{net:400000,gross:418000,vat:18000,credit:0,stock:418000,withheld:0,payable:418000});
  assert.equal(splitVat(5,"VAT-STD",18,true,true).vat,1);
  assert.throws(()=>splitVat(100,"unknown",18,true,true));
});
