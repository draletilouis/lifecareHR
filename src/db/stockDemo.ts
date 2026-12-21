import { eq } from "drizzle-orm";
import type { Db } from "./client.ts";
import {updatePurchases} from "../server/purchases.ts";
import {updateSales} from "../server/sales.ts";
import { customers, stockItems, purchaseVendors as vendors, stockSetup, users } from "./schema.ts";
import { settings } from "../server/modules.ts";
import { updateInventory } from "../server/inventory.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";

export async function salesDemo(db:Db){
  if((await db.select({id:customers.id}).from(customers).limit(1)).length) return;
  const [admin]=await db.select().from(users).where(eq(users.role,"admin")).limit(1);
  const config=await settings(db);
  if(!admin||!config.enabled.includes("sales")||!config.enabled.includes("inventory")) return;
  const user:SessionUser={id:admin.id,tenantId:admin.tenantId,tenantName:"Demo",fullName:"Sample data",email:admin.email,
    role:"admin",modules:config.enabled,moduleRevision:config.revision,departmentCode:null,employeeNo:null};
  const [item]=await db.select().from(stockItems).where(eq(stockItems.barcode,"SM0001"));
  if(!item||item.blocked||!item.price) return;
  const {id:customerId}=await updateSales(db,user,{action:"Customer",name:"Sample Community Clinic",terms:14,creditLimit:250000});
  await updateSales(db,user,{action:"Save",customerId,location:"MAIN",reference:"Sample quote",quote:true,
    taxRevision:config.enabled.includes("tax")?config.taxConfig?.revision??0:null,
    lines:[{itemId:item.id,unit:item.unit,quantity:2,price:item.price}]});
}

export async function purchaseDemo(db:Db){
  if((await db.select({id:vendors.id}).from(vendors).limit(1)).length) return;
  const [admin]=await db.select().from(users).where(eq(users.role,"admin")).limit(1);
  const config=await settings(db);
  if(!admin||!config.enabled.includes("purchases")||!config.enabled.includes("inventory")) return;
  const user:SessionUser={id:admin.id,tenantId:admin.tenantId,tenantName:"Demo",fullName:"Sample data",email:admin.email,
    role:"admin",modules:config.enabled,moduleRevision:config.revision,departmentCode:null,employeeNo:null};
  const [item]=await db.select().from(stockItems).where(eq(stockItems.barcode,"SM0002"));
  if(!item||item.blocked) return;
  const {id:vendorId}=await updatePurchases(db,user,{action:"Vendor",name:"Sample Medical Supplies",terms:30,email:"supplies@example.test"});
  await updatePurchases(db,user,{action:"Save",vendorId,location:"MAIN",reference:"Sample quotation",quote:true,
    taxRevision:config.enabled.includes("tax")?config.taxConfig?.revision??0:null,inclusive:config.taxConfig?.inclusive??true,
    lines:[{itemId:item.id,unit:item.unit,quantity:34,cost:item.cost}]});
}

// Embedded samples only. Build the stock through the same journals as real transactions.
export async function stockDemo(db:Db) {
  if ((await db.select({id:stockItems.id}).from(stockItems).limit(1)).length) return;
  const [u] = await db.select().from(users).where(eq(users.role,"admin")).limit(1);
  if (!u) return;
  const config = await settings(db);
  if (!config.enabled.includes("inventory")) return;
  const user:SessionUser = {id:u.id,tenantId:u.tenantId,tenantName:"Demo",fullName:"Sample data",email:u.email,
    role:"admin",modules:config.enabled,moduleRevision:config.revision,departmentCode:null,employeeNo:null};
  await db.insert(stockSetup).values([
    {kind:"Location",code:"WARD",name:"Ward store"}, {kind:"Category",code:"CLINICAL",name:"Clinical supplies"},
    {kind:"Category",code:"OFFICE",name:"Office supplies"},
  ]).onConflictDoNothing();
  const run = (input:Record<string,unknown>)=>updateInventory(db,user,input);
  const lines = [];
  const samples = [
    ["Examination gloves · medium","BOX",20,25000,8,30,90],
    ["Sterile gauze pads","PKT",6,8000,10,40,21],
    ["Hand sanitiser · 500 ml","PCS",18,11500,8,24,240],
    ["Surgical masks","BOX",4,14000,5,20,-5],
    ["Clinical waste bags","PKT",14,7500,5,20,0],
    ["A4 copy paper","PKT",0,23000,3,12,0],
    ["Ballpoint pens · blue","PCS",50,800,15,80,0],
  ] as const;
  for (const [i,[name,unit,quantity,cost,reorder,target,days]] of samples.entries()) {
    const {id:itemId} = await run({action:"Item",name,unit,category:i<5?"CLINICAL":"OFFICE",tracked:!!days,
      barcode:"SM000"+(i+1),cost,price:Math.round(cost*1.25),reorder,target});
    if (quantity) lines.push({itemId,unit,quantity,cost,lot:days?"LOT-0"+(i+1):"",
      expiry:days?kampalaToday(new Date(Date.now()+days*86400000)):""});
  }
  const draft = await run({action:"Draft",kind:"Opening",location:"MAIN",reason:"Sample opening balances",lines});
  await run({action:"Post",id:draft.id,revision:0});
  const transfer = await run({action:"Draft",kind:"Transfer",location:"MAIN",destination:"WARD",
    reason:"Ward replenishment",lines:[{...lines[0],quantity:3}]});
  await run({action:"Post",id:transfer.id,revision:0});
}
