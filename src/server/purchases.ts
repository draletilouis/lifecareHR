import { and,asc,desc,eq } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { purchaseOrders, purchaseInvoices, purchaseVendors as vendors, stockJournals, stockSetup,changeLogEntries } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import type { StockLine } from "../shared/inventory.ts";
import { stockAccess,canPurchase } from "../shared/modules.ts";
import { dueDate,methods,outstanding,purchaseAmounts,remaining,type Payment } from "../shared/purchases.ts";
import { kampalaToday } from "../shared/validate.ts";
import { guard } from "./modules.ts";
import { taxCode } from "./tax.ts";
import { readInventory,updateInventory } from "./inventory.ts";
import { getNextNo } from "./noSeries.ts";
import { UserError } from "./errors.ts";

type Input=Record<string,unknown>;
function field(v:unknown,max=100,required=false){
  const s=typeof v==="string"?v.trim():"";
  if((required&&!s)||s.length>max) throw new UserError("Check required fields and text lengths.");
  return s;
}
function number(v:unknown,fraction=false){
  if(!["number","string"].includes(typeof v)||!(fraction?/^\d{1,9}(\.\d{1,3})?$/:/^\d{1,12}$/).test(String(v)))
    throw new UserError("Use positive quantities with up to three decimals and whole UGX unit costs.");
  return Number(v);
}
function date(v:unknown){
  const s=field(v,10);
  if(s && (!/^\d{4}-\d\d-\d\d$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s))
    throw new UserError("Check the date.");
  return s;
}
function rows(v:unknown):Input[]{
  if(!Array.isArray(v)||!v.length||v.length>200||v.some(r=>!r||typeof r!=="object")) throw new UserError("Enter 1 to 200 purchase lines.");
  return v;
}
function current(row:{revision:number},input:Input){
  if(row.revision!==input.revision) throw new UserError("This document changed. Refresh before continuing.",409);
}

export async function purchaseAttachment(db:Db,user:SessionUser,id:string,write:boolean){
  await guard(db,user,"purchases");
  if(!canPurchase(user)||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)) throw new UserError("Purchase unavailable.",403);
  const [o]=await db.select().from(purchaseOrders).where(eq(purchaseOrders.id,id)).for("share");
  if(!o || (write&&(stockAccess(user)==="view"||!["Quote","Draft"].includes(o.status)))) throw new UserError("Order attachments unavailable or locked.",403);
  return {key:o.no};
}

export async function readPurchases(db:Db,user:SessionUser){
  await guard(db,user,"purchases");
  if(!canPurchase(user)) throw new UserError("Purchasing requires Inventory access.",403);
  const stock=await readInventory(db,user);
  const suppliers=await db.select().from(vendors).orderBy(asc(vendors.name));
  const orders=await db.select().from(purchaseOrders).orderBy(desc(purchaseOrders.updatedAt));
  const invoices=await db.select().from(purchaseInvoices).orderBy(desc(purchaseInvoices.createdAt));
  if(!stock.tax){
    for(const o of orders){
      o.tax=null;
      for(const l of o.lines){delete l.taxCode;delete l.recoverable;}
    }
  }
  return {...stock,vendors:suppliers,orders,invoices};
}

export async function updatePurchases(db:Db,user:SessionUser,input:Input){
  await guard(db,user,"purchases");
  const manager=stockAccess(user)==="manager";
  const action=input.action;
  if(!canPurchase(user)||(!manager && !(stockAccess(user)==="operator" && action==="Save")))
    throw new UserError("Purchasing permission required.",403);
  // Use the same tenant-local lock order as inventory posting. Refresh quantities after locking.
  const [store]=await db.select().from(stockSetup).where(and(eq(stockSetup.kind,"Location"),eq(stockSetup.code,"MAIN"))).for("update");
  if(!store) throw new UserError("Inventory setup is incomplete.");
  const data=await readPurchases(db,user);
  const {orders,invoices,journals,tax,items}=data;
  const today=kampalaToday();
  const actor=user.fullName;
  const audit=async(id:string,key:string,oldValue:string,newValue:string)=>{
    await db.insert(changeLogEntries).values({tableId:"purchases",recordId:id,recordKey:key,field:String(action),type:"Action",oldValue,newValue,userName:actor});
  };
  const id=field(input.id);
  if(action==="Vendor"){
    const old=data.vendors.find(v=>v.id===id);
    if(id&&!old) throw new UserError("Unknown vendor.");
    if(old) current(old,input);
    const name=field(input.name,100,true),terms=number(input.terms??0);
    if(terms>365) throw new UserError("Payment terms must be between 0 and 365 days.");
    if(data.vendors.some(v=>v.id!==id&&v.name.toLowerCase()===name.toLowerCase())) throw new UserError("This vendor already exists.");
    const values={name,terms,contact:field(input.contact),address:field(input.address,300),phone:field(input.phone),email:field(input.email,200),tin:field(input.tin),blocked:input.blocked===true};
    const [v]=old?await db.update(vendors).set({...values,revision:old.revision+1,updatedAt:new Date()}).where(eq(vendors.id,id)).returning():
      await db.insert(vendors).values({...values,no:await getNextNo(db,"VENDOR")}).returning();
    await audit(v.id,v.no,old?.name??"",name+(v.blocked?" (blocked)":""));
    return {id:v.id};
  }
  const invoice=invoices.find(i=>i.id===id);
  const order=orders.find(o=>o.id===(invoice?.orderId??id));
  const vendor=data.vendors.find(v=>v.id===(action==="Save"?input.vendorId:order?.vendorId));
  const payment=(amount:number):Payment=>{
    const method=field(input.method);
    if(!methods.includes(method)) throw new UserError("Select the payment method.");
    return {amount,method,date:today,reference:field(input.paymentRef,100,true),by:actor};
  };
  if(action==="Payment"||action==="Reverse"){
    if(!invoice||!order) throw new UserError("Invoice unavailable.");
    current(invoice,input);
    const journal=journals.find(j=>j.id===invoice.journalId);
    if(!journal||journal.status!=="Posted") throw new UserError("Invoice already reversed.");
    const payments=[...invoice.payments];
    if(action==="Payment"){
      const paid=Math.round(number(input.amount,true)*1000);
      if(!paid||paid>outstanding(invoice)) throw new UserError("Enter an amount up to the outstanding balance.");
      const p=payment(paid);
      if(payments.some(previous=>previous.reference.toLowerCase()===p.reference.toLowerCase())) throw new UserError("Payment reference already recorded.");
      payments.push(p);
      await audit(id,invoice.reference,String(outstanding(invoice)/1000),String((outstanding(invoice)-paid)/1000));
    }else{
      const reason=field(input.reason,250,true);
      if(payments.length && input.voidPayments!==true) throw new UserError("Confirm the recorded payments were refunded or voided first.");
      await updateInventory(db,user,{action:"Reverse",id:journal.id,revision:journal.revision,comment:reason},"purchase");
      const more=invoices.some(i=>i.orderId===order.id&&i.id!==id&&journals.some(j=>j.id===i.journalId&&j.status==="Posted"));
      await db.update(purchaseOrders).set({status:order.status==="Closed"?"Closed":more?"Partial":"Released",revision:order.revision+1,updatedAt:new Date()}).where(eq(purchaseOrders.id,order.id));
      await audit(id,invoice.reference,"Posted","Reversed · "+reason);
    }
    await db.update(purchaseInvoices).set({payments,revision:invoice.revision+1,updatedAt:new Date()}).where(eq(purchaseInvoices.id,id));
    return {id};
  }
  if(id && (!order||invoice)) throw new UserError("Order unavailable.");
  if(order) current(order,input);
  const editable=order && ["Draft","Quote"].includes(order.status);
  if(action==="Close"||action==="Reopen"){
    if(!order||!["Draft","Quote","Released","Partial"].includes(order.status)) throw new UserError("Order cannot be changed.");
    if(action==="Reopen"&&order.status!=="Released") throw new UserError("Only an unreceived order can be reopened.");
    const status=action==="Reopen"?"Draft":order.status==="Partial"?"Closed":"Cancelled";
    await db.update(purchaseOrders).set({status,revision:order.revision+1,updatedAt:new Date()}).where(eq(purchaseOrders.id,id));
    await audit(id,order.no,order.status,status+(action==="Close"?" · "+field(input.reason,250,true):""));
    return {id};
  }
  if(!vendor||vendor.blocked) throw new UserError("Select an active vendor.");
  if((input.taxRevision??null)!==(tax?.revision??null)) throw new UserError("Tax setup changed. Refresh and review the amounts.",409);
  if(action==="Save"){
    if(order&&!editable) throw new UserError("Reopen this order before editing.");
    const location=field(input.location);
    if(!data.setup.some(s=>s.kind==="Location"&&s.code===location)) throw new UserError("Select a receiving location.");
    const seen=new Set<string>();
    const lines:StockLine[]=rows(input.lines).map(raw=>{
      const item=items.find(i=>i.id===raw.itemId&&!i.blocked);
      if(!item||seen.has(item.id)) throw new UserError("Choose active items and combine duplicate lines.");
      seen.add(item.id);
      const unit=field(raw.unit,64,true),quantity=number(raw.quantity,true);
      if(!quantity||(unit!==item.unit&&unit!==item.pack)) throw new UserError("Check the unit and quantity for "+item.no);
      if(!tax&&raw.taxCode) throw new UserError("Tax management is disabled.");
      return {itemId:item.id,quantity,unit,cost:number(raw.cost),lot:"",expiry:"",
        ...(tax?{taxCode:taxCode(raw.taxCode||item.taxCode||tax.defaultCode),recoverable:tax.registered && (raw.recoverable??tax.recoverable)===true}:{})};
    });
    const inclusive=tax?input.inclusive!==false:true;
    let amounts;
    try {amounts=purchaseAmounts(lines,items,tax,inclusive);}
    catch {throw new UserError("Check order amounts and quantities.");}
    const status=input.quote===true?"Quote":"Draft";
    const values={vendorId:vendor.id,vendor:vendor.name,location,status,lines,expected:date(input.expected),
      notes:field(input.notes,1000),reference:field(input.reference),gross:amounts.totals.gross,
      tax:tax?{...amounts,inclusive,revision:tax.revision,supplier:vendor.name,supplierTin:vendor.tin,withholdingRate:0,certificate:""}:null};
    const [saved]=order?await db.update(purchaseOrders).set({...values,revision:order.revision+1,updatedAt:new Date()}).where(eq(purchaseOrders.id,id)).returning():
      await db.insert(purchaseOrders).values({...values,createdBy:actor,no:await getNextNo(db,"PO")}).returning();
    await audit(saved.id,saved.no,order?.status??"",status+" · "+vendor.name+" · "+values.gross/1000);
    return {id:saved.id};
  }
  if(!order) throw new UserError("Select a purchase order.");
  const update=async(status:string)=>{
    await db.update(purchaseOrders).set({status,revision:order.revision+1,updatedAt:new Date()}).where(eq(purchaseOrders.id,id));
    await audit(id,order.no,order.status,status);
  };
  if(action==="Release"&&editable){
    if((order.tax?.revision??null)!==(tax?.revision??null)) throw new UserError("Review tax and save the order again.");
    await update("Released");
    return {id};
  }
  if(action!=="Receive"||!["Released","Partial"].includes(order.status)) throw new UserError("Release the order before receiving.");
  const reference=field(input.reference,100,true);
  if(invoices.some(i=>i.vendorId===vendor.id&&i.reference.toLowerCase()===reference.toLowerCase()&&journals.some(j=>j.id===i.journalId&&j.status==="Posted")))
    throw new UserError("Invoice already posted for this vendor.",409);
  const left=remaining(order,invoices,journals);
  const delivery=rows(input.lines);
  if(delivery.length!==left.length) throw new UserError("Review the outstanding lines.");
  let complete=true;
  const lines=left.map((l,i)=>{
    const raw=delivery[i],quantity=number(raw.quantity,true);
    if(raw.itemId!==l.itemId||quantity>l.quantity) throw new UserError("Cannot receive more than the outstanding quantity.");
    if(quantity<l.quantity) complete=false;
    return {...l,quantity,lot:raw.lot,expiry:raw.expiry,taxCode:tax?l.taxCode||"VAT-NONE":undefined};
  }).filter(l=>l.quantity>0);
  if(!lines.length) throw new UserError("Enter at least one quantity to receive.");
  const paid=input.paid===true;
  const draft=await updateInventory(db,user,{action:"Draft",kind:"Receipt",location:order.location,reason:"Purchase "+order.no,
    reference,lines,supplier:vendor.name,supplierTin:vendor.tin,inclusive:order.tax?.inclusive??true,taxRevision:tax?.revision,
    paid,withhold:input.withhold===true,withholdingRate:input.withholdingRate,certificate:input.certificate});
  await updateInventory(db,user,{action:"Post",id:draft.id,revision:0});
  const [posted]=await db.select().from(stockJournals).where(eq(stockJournals.id,draft.id));
  const gross=posted.tax?.totals.gross??purchaseAmounts(posted.lines,items,null,true).totals.gross;
  const payable=posted.tax?.totals.payable??gross;
  const [saved]=await db.insert(purchaseInvoices).values({vendorId:vendor.id,vendor:vendor.name,orderId:id,journalId:draft.id,
    reference,posted:today,due:dueDate(today,vendor.terms),gross,payable,payments:paid&&payable?[payment(payable)]:[]}).returning();
  await update(complete?"Received":"Partial");
  await audit(saved.id,reference,order.no,"Posted · "+gross/1000);
  return {id:saved.id};
}
