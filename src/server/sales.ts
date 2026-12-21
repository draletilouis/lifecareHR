import {and,asc,desc,eq} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {customers,moduleSettings,sales,salesReturns,services,stockItems,stockSetup,stockEntries,stockJournals,changeLogEntries} from "../db/schema.ts";
import type {SessionUser} from "../shared/meta.ts";
import {canSell,stockAccess} from "../shared/modules.ts";
import {balance,defaultSalesConfig,discountCheck,returnCredit,returnedQuantities,saleAmounts,type ReturnLine,type SaleLine,type SalesConfig} from "../shared/sales.ts";
import {methods,dueDate,type Payment} from "../shared/purchases.ts";
import {kampalaToday} from "../shared/validate.ts";
import {guard,settings} from "./modules.ts";
import {readInventory,updateInventory} from "./inventory.ts";
import {getNextNo} from "./noSeries.ts";
import {postLines} from "./stockPosting.ts";
import {taxCode} from "./tax.ts";
import {UserError} from "./errors.ts";

type Input=Record<string,unknown>;
function text(raw:unknown,max=100,required=false){
  const value=typeof raw==="string"?raw.trim():"";
  if((required&&!value)||value.length>max) throw new UserError("Check required fields and text lengths.");
  return value;
}
function number(raw:unknown,decimal=false){
  if(!["string","number"].includes(typeof raw)||!(decimal?/^\d{1,12}(\.\d{1,3})?$/:/^\d{1,12}$/).test(String(raw)))
    throw new UserError("Use whole UGX prices and up to three decimal places for quantities and payment amounts.");
  return Number(raw);
}
function current(row:{revision:number},input:Input){
  if(row.revision!==input.revision) throw new UserError("The record has changed. Refresh and try again.",409);
}
async function access(db:Db,user:SessionUser){
  await guard(db,user,"sales");
  if(!canSell(user)) throw new UserError("Sales requires Inventory access.",403);
}
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

export async function salesConfig(db:Db):Promise<SalesConfig>{
  return (await settings(db)).salesConfig??defaultSalesConfig;
}

export async function readSales(db:Db,user:SessionUser){
  await access(db,user);
  const {items,entries,setup,tax}=await readInventory(db,user);
  const clients=await db.select().from(customers).orderBy(asc(customers.name));
  const documents=await db.select().from(sales).orderBy(desc(sales.updatedAt));
  if(!tax) for(const doc of documents){
    doc.lines.forEach((line,i)=>{
      line.gross=doc.tax?.lines[i]?.gross;
      delete line.taxCode;
    });
    doc.tax=null;
  }
  const catalogue=user.modules.includes("services")?await db.select().from(services).orderBy(asc(services.name)):[];
  if(!tax) for(const s of catalogue) s.taxCode="";
  const returns=await db.select().from(salesReturns).orderBy(desc(salesReturns.createdAt));
  return {items,entries,setup,tax,clients,documents,services:catalogue,returns,config:await salesConfig(db)};
}

export async function updateSales(db:Db,user:SessionUser,input:Input){
  await access(db,user);
  const manager=stockAccess(user)==="manager";
  const {action}=input;
  if(!manager && !(stockAccess(user)==="operator" && ["Save","Return"].includes(String(action)))) throw new UserError("Sales management permission required.",403);
  // Stock availability, account limits, revisions and journal posting must share a single transaction.
  const [store]=await db.select().from(stockSetup).where(and(eq(stockSetup.kind,"Location"),eq(stockSetup.code,"MAIN"))).for("update");
  if(!store) throw new UserError("Inventory setup incomplete.");
  const {clients,documents,items,setup,tax,services:catalogue,returns,config}=await readSales(db,user);
  const id=text(input.id);
  const today=kampalaToday(),actor=user.fullName;
  async function audit(recordId:string,key:string,oldValue:string,newValue:string){
    await db.insert(changeLogEntries).values({tableId:"sales",recordId,recordKey:key,field:String(action),oldValue,newValue,type:"Action",userName:actor});
    return {id:recordId};
  }
  if(action==="SalesSetup"){
    if(user.role!=="admin") throw new UserError("Only an administrator can change discount limits.",403);
    await settings(db,true);
    const discountCap=number(input.discountCap,true),overrideCap=number(input.overrideCap,true);
    if(discountCap>100||overrideCap>100||overrideCap<discountCap) throw new UserError("Enter percentages up to 100, with the ceiling at or above the cap.");
    await db.update(moduleSettings).set({salesConfig:{discountCap,overrideCap}}).where(eq(moduleSettings.tenantId,user.tenantId));
    return audit(user.tenantId,"Discount limits",config.discountCap+"% / "+config.overrideCap+"%",discountCap+"% / "+overrideCap+"%");
  }
  if(action==="Service"){
    if(!user.modules.includes("services")) throw new UserError("Services are disabled for your organisation.",403);
    const old=catalogue.find(s=>s.id===id);
    if(id&&!old) throw new UserError("Unknown service.");
    if(old) current(old,input);
    const name=text(input.name,120,true);
    if(catalogue.some(s=>s.id!==id&&s.name.toLowerCase()===name.toLowerCase())) throw new UserError("A service with this name already exists.");
    if(!tax&&input.taxCode) throw new UserError("Tax management is disabled.",403);
    const values={name,category:text(input.category,60),price:number(input.price),blocked:input.blocked===true,
      taxCode:tax&&input.taxCode!==undefined?(input.taxCode===""?"":taxCode(input.taxCode)):old?.taxCode??""};
    if(!values.price) throw new UserError("Enter a positive price.");
    const [saved]=old?await db.update(services).set({...values,revision:old.revision+1,updatedAt:new Date()}).where(eq(services.id,id)).returning():
      await db.insert(services).values({...values,no:await getNextNo(db,"SERVICE")}).returning();
    return audit(saved.id,saved.no,old?old.name+" · "+old.price:"",name+" · "+values.price+(values.blocked?" (blocked)":""));
  }
  if(action==="Customer"){
    const old=clients.find(c=>c.id===id);
    if(id&&!old) throw new UserError("Unknown customer.");
    if(old) current(old,input);
    const name=text(input.name,100,true),terms=number(input.terms??0);
    if(terms>365) throw new UserError("Enter credit terms between 0 and 365 days.");
    if(clients.some(c=>c.id!==id&&c.name.toLowerCase()===name.toLowerCase())) throw new UserError("Customer name already exists.");
    const values={name,terms,creditLimit:number(input.creditLimit??0)*1000,wholesale:input.wholesale===true,
      blocked:input.blocked===true,phone:text(input.phone),email:text(input.email,200),address:text(input.address,300),tin:text(input.tin)};
    const [saved]=old?await db.update(customers).set({...values,revision:old.revision+1,updatedAt:new Date()}).where(eq(customers.id,id)).returning():
      await db.insert(customers).values({...values,no:await getNextNo(db,"CUSTOMER")}).returning();
    return audit(saved.id,saved.no,old?.name??"",name+(values.blocked?" (blocked)":""));
  }
  if(action==="ApproveReturn"||action==="RejectReturn") return decideReturn(db,user,input,{documents,returns,items,today,audit});
  const doc=documents.find(s=>s.id===id);
  if((id||action!=="Save")&&!doc) throw new UserError("Sales document not found.",404);
  if(doc&&action!=="Return") current(doc,input);
  const updated={revision:(doc?.revision??-1)+1,updatedAt:new Date()};
  const payment=(amount:number):Payment=>{
    const method=text(input.method);
    if(!methods.includes(method)) throw new UserError("Select a payment method.");
    const reference=text(input.paymentRef,100,method!=="Cash");
    if(reference&&doc?.payments.some(p=>p.reference.toLowerCase()===reference.toLowerCase())) throw new UserError("Payment already recorded.");
    return {amount,reference,date:today,method,by:actor};
  };
  if(action==="Return"&&doc){
    if(doc.status!=="Posted") throw new UserError("Only a posted invoice can take a return.",409);
    if(doc.payable<doc.gross) throw new UserError("This invoice had tax withheld. Issue a full credit note instead.",409);
    const mine=returns.filter(r=>r.saleId===doc.id);
    if(mine.some(r=>r.status==="Requested")) throw new UserError("A return for this invoice is already awaiting approval.",409);
    const taken=returnedQuantities(mine);
    if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>200) throw new UserError("Choose the lines being returned.");
    const seen=new Set<number>();
    const lines:ReturnLine[]=input.lines.map((l:Input)=>{
      const index=Number(l?.index);
      const line=doc.lines[index];
      if(!Number.isInteger(index)||!line||seen.has(index)) throw new UserError("Choose each invoice line once.");
      seen.add(index);
      const quantity=number(l.quantity,true),units=Math.round(quantity*1000);
      if(!units||units>Math.round(line.quantity*1000)-(taken.get(index)??0))
        throw new UserError("Return no more of "+line.name+" than was sold and not yet returned.",409);
      return {index,quantity,restock:!line.service&&l.restock===true};
    });
    const [saved]=await db.insert(salesReturns).values({no:await getNextNo(db,"SRET"),saleId:doc.id,lines,
      reason:text(input.reason,250,true),requester:user.id,requestedBy:actor}).returning();
    return audit(saved.id,saved.no,doc.invoice!,"Requested · "+lines.map(l=>l.quantity+" "+doc.lines[l.index].name+(l.restock?" restock":"")).join(", "));
  }
  if(action==="Collect"&&doc?.status==="Posted"){
    const paid=Math.round(number(input.amount,true)*1000);
    if(!paid||paid>balance(doc)) throw new UserError("Enter a payment up to the outstanding balance.");
    await db.update(sales).set({...updated,payments:[...doc.payments,payment(paid)]}).where(eq(sales.id,id));
    return audit(id,doc.invoice!,String(balance(doc)/1000),String((balance(doc)-paid)/1000));
  }
  if(action==="Credit"&&doc?.status==="Posted"){
    const reason=text(input.reason,250,true);
    if(returns.some(r=>r.saleId===doc.id&&["Requested","Posted"].includes(r.status)))
      throw new UserError("This invoice has partial returns. Return the remaining lines instead of a full credit note.",409);
    if(input.restock!==true||(doc.payments.length&&input.refunded!==true)||(doc.payable<doc.gross&&input.voidCertificate!==true))
      throw new UserError("Confirm the return, any refund and any withholding adjustment first.");
    const credit=await getNextNo(db,"SC");
    if(doc.journalId){
      const [journal]=await db.select().from(stockJournals).where(eq(stockJournals.id,doc.journalId));
      await updateInventory(db,user,{action:"Reverse",id:journal.id,revision:journal.revision,comment:reason},"sale");
    }
    await db.update(sales).set({...updated,status:"Credited",credit,credited:today,reason}).where(eq(sales.id,id));
    return audit(id,doc.invoice!,"Posted",credit+" · "+reason);
  }
  const draft=doc&&["Draft","Quote"].includes(doc.status);
  if((action==="Cancel"&&draft)||(action==="Reopen"&&doc?.status==="Released")||(action==="Convert"&&doc?.status==="Quote")){
    const status=action==="Cancel"?"Cancelled":"Draft";
    await db.update(sales).set({...updated,status}).where(eq(sales.id,id));
    return audit(id,doc.no,doc.status,status);
  }
  if((input.taxRevision??null)!==(tax?.revision??null)) throw new UserError("Tax setup changed. Refresh and review the sale.",409);
  const customerId=action==="Save"?text(input.customerId):doc?.customerId;
  const client=clients.find(c=>c.id===customerId);
  if(customerId&&(!client||client.blocked)) throw new UserError("Select an active customer.");
  if(action==="Save"){
    if(doc&&!draft) throw new UserError("Only quotes and drafts can be edited.");
    const location=text(input.location);
    if(!setup.some(s=>s.kind==="Location"&&s.code===location)) throw new UserError("Select a valid location.");
    if(!Array.isArray(input.lines)||!input.lines.length||input.lines.length>200) throw new UserError("Enter 1 to 200 sales lines.");
    const seen=new Set();
    const lines:SaleLine[]=input.lines.map((l:Input)=>{
      const price=number(l?.price),discount=number(l?.discount??0),quantity=number(l?.quantity,true);
      if(!price||discount>price) throw new UserError("Enter a positive price and a discount no greater than the price.");
      if(!tax&&l.taxCode) throw new UserError("Tax management is disabled.",403);
      if(l.service===true){
        const svc=catalogue.find(s=>s.id===l.itemId&&!s.blocked);
        if(!svc||seen.has(svc.id)) throw new UserError("Choose active services and combine duplicate lines.");
        seen.add(svc.id);
        if(!quantity||quantity>=1e9) throw new UserError("Check the quantity for "+svc.no);
        return {itemId:svc.id,no:svc.no,name:svc.name,unit:"Service",factor:1,quantity,price,discount,lot:"",service:true,
          ...(tax?{taxCode:taxCode(l.taxCode||svc.taxCode||tax.defaultCode)}:{})};
      }
      const item=items.find(i=>i.id===l.itemId&&!i.blocked);
      if(!item||seen.has(item.id)) throw new UserError("Choose active items and combine duplicate lines.");
      seen.add(item.id);
      const unit=text(l.unit,64,true);
      if(!quantity||quantity>=1e9||(unit!==item.unit&&unit!==item.pack)) throw new UserError("Check unit and quantity for "+item.no);
      return {itemId:item.id,no:item.no,name:item.name,unit,factor:unit===item.unit?1:item.factor,quantity,price,discount,
        lot:item.tracked?text(l.lot,64).toUpperCase():"",...(tax?{taxCode:taxCode(l.taxCode||item.taxCode||tax.defaultCode)}:{})};
    });
    const discount=discountCheck(lines,config);
    if(discount.excessive) throw new UserError("A discount of "+Math.round(discount.worst*10)/10+"% exceeds the maximum of "+config.overrideCap+"%.",422);
    let override="",overrideBy="";
    if(discount.needsOverride){
      if(!manager) throw new UserError("Discounts above "+config.discountCap+"% need a manager. Ask a manager to save this sale with a reason.",403);
      override=text(input.overrideReason,250);
      if(!override) throw new UserError("Give a reason for the discount above "+config.discountCap+"%.");
      overrideBy=actor;
    }
    const inclusive=tax?(input.inclusive===undefined?tax.salesInclusive:input.inclusive===true):true;
    let amounts;
    try {amounts=saleAmounts(lines,tax,inclusive);} catch {throw new UserError("Check sales quantities and prices.");}
    const status=input.quote===true?"Quote":"Draft";
    const values={...updated,status,lines,customerId:client?.id??null,customer:client?.name??"Walk-in",location,override,overrideBy,
      reference:text(input.reference),notes:text(input.notes,1000),gross:amounts.totals.gross,payable:amounts.totals.gross,
      tax:tax?{...amounts,inclusive,revision:tax.revision,tin:tax.tin,customerTin:client?.tin??"",withholdingRate:0,certificate:""}:null};
    const [saved]=doc?await db.update(sales).set(values).where(eq(sales.id,id)).returning():
      await db.insert(sales).values({...values,no:await getNextNo(db,"SO"),createdBy:actor,payments:[]}).returning();
    return audit(saved.id,saved.no,doc?.status??"",status+" · "+values.customer+" · "+values.gross/1000+(override?" · override: "+override:""));
  }
  if(!doc) throw new UserError("Select a sales document.");
  if(!tax){
    const [stored]=await db.select({tax:sales.tax}).from(sales).where(eq(sales.id,id));
    if(stored.tax) throw new UserError("Tax management changed. Save the draft again before posting.",409);
  }
  if((doc.tax?.revision??null)!==(tax?.revision??null)) throw new UserError("Review tax and save the draft again.",409);
  if(action==="Release"&&doc.status==="Draft"){
    await db.update(sales).set({...updated,status:"Released"}).where(eq(sales.id,id));
    return audit(id,doc.no,"Draft","Released");
  }
  if(action!=="Post"||!["Draft","Released"].includes(doc.status)) throw new UserError("This action is unavailable.");
  // Limits may have tightened since the draft was saved.
  const discount=discountCheck(doc.lines,config);
  if(discount.excessive) throw new UserError("A discount of "+Math.round(discount.worst*10)/10+"% exceeds the maximum of "+config.overrideCap+"%.",422);
  if(discount.needsOverride&&!doc.override) throw new UserError("Discounts above "+config.discountCap+"% need a manager's reason. Save the draft again with one.",409);
  if(doc.lines.some(l=>l.service)&&!user.modules.includes("services")) throw new UserError("Services are disabled for your organisation.",403);
  const mode=input.mode;
  if(!["Paid","Credit","Partial"].includes(String(mode))||typeof mode!=="string") throw new UserError("Choose payment terms.");
  const withholdingRate=input.withhold===true?tax?.withholdingRate??0:0;
  if(input.withhold===true&&(!withholdingRate||mode!=="Paid"||!client)) throw new UserError("Withholding needs a named customer, a configured rate and full settlement.");
  const certificate=withholdingRate?text(input.certificate,100,true):"";
  const amounts=saleAmounts(doc.lines,tax,doc.tax?.inclusive??true,withholdingRate);
  const payable=amounts.totals.payable;
  const paid=mode==="Paid"?payable:mode==="Partial"?Math.round(number(input.amount,true)*1000):0;
  if(mode==="Partial"&&(!paid||paid>=payable)) throw new UserError("Enter a partial amount below the invoice total.");
  if(mode!=="Paid"){
    if(!client) throw new UserError("Choose a customer for credit sales.");
    const open=documents.filter(s=>s.customerId===client.id).reduce((n,s)=>n+balance(s),0);
    if(open+payable-paid>client.creditLimit) throw new UserError("Insufficient credit. Check the customer limit and unpaid invoices.");
  }
  const payments=paid?[payment(paid)]:[];
  const invoice=await getNextNo(db,"SI");
  // Only stock lines move stock. A sale of services alone posts no item journal.
  const goods=doc.lines.filter(l=>!l.service);
  let journalId:string|null=null,cost=0;
  if(goods.length){
    const journal=await updateInventory(db,user,{action:"Draft",kind:"Issue",location:doc.location,reference:invoice,
      reason:"Sale "+doc.no,lines:goods.map(({itemId,quantity,unit,lot})=>({itemId,quantity,unit,lot}))});
    await updateInventory(db,user,{action:"Post",id:journal.id,revision:0});
    const entries=await db.select().from(stockEntries).where(eq(stockEntries.journalId,journal.id));
    cost=entries.reduce((n,e)=>n-e.value,0);
    journalId=journal.id;
  }
  if(!Number.isSafeInteger(cost)) throw new UserError("Stock value is too large.");
  await db.update(sales).set({...updated,status:"Posted",invoice,posted:today,postedBy:actor,journalId,
    cost,payable,payments,due:dueDate(today,mode==="Paid"?0:client!.terms),
    tax:doc.tax?{...doc.tax,...amounts,withholdingRate,certificate}:null}).where(eq(sales.id,id));
  return audit(id,invoice,doc.no,"Posted · "+doc.gross/1000);
}

// A second person approves a return: goods chosen for restock go back into the lots they left, at the cost they left with,
// the invoice is credited for its share, and anything the customer had overpaid is refunded once.
async function decideReturn(db:Db,user:SessionUser,input:Input,ctx:{
  documents:Awaited<ReturnType<typeof readSales>>["documents"];returns:Awaited<ReturnType<typeof readSales>>["returns"];
  items:Awaited<ReturnType<typeof readSales>>["items"];today:string;audit:(id:string,key:string,from:string,to:string)=>Promise<{id:string}>;
}){
  const {documents,today,audit}=ctx;
  if(!validId(input.returnId)) throw new UserError("Invalid return.");
  const [ret]=await db.select().from(salesReturns).where(eq(salesReturns.id,input.returnId)).for("update");
  if(!ret) throw new UserError("Return not found.",404);
  current(ret,input);
  if(ret.status!=="Requested") throw new UserError("This return was already decided.",409);
  if(ret.requester===user.id) throw new UserError("A different manager must approve or reject this return.",403);
  const sale=documents.find(s=>s.id===ret.saleId)!;
  const note=text(input.note,250,input.action==="RejectReturn");
  const decided={revision:ret.revision+1,updatedAt:new Date(),approvedBy:user.fullName,decisionNote:note};
  if(input.action==="RejectReturn"){
    await db.update(salesReturns).set({...decided,status:"Rejected"}).where(eq(salesReturns.id,ret.id));
    return audit(ret.id,ret.no,"Requested","Rejected · "+note);
  }
  if(sale.status!=="Posted") throw new UserError("The invoice is no longer open for returns.",409);
  const previous=ctx.returns.filter(r=>r.saleId===sale.id&&r.status==="Posted");
  const {credit,vat}=returnCredit(sale,ret.lines,previous);
  const owed=balance(sale)-credit,refund=Math.max(0,-owed);
  let refundMethod="",refundReference="";
  if(refund){
    refundMethod=text(input.refundMethod);
    if(!methods.includes(refundMethod)) throw new UserError("The customer is owed UGX "+refund/1000+". Choose how it is refunded.");
    refundReference=text(input.refundReference,100,refundMethod!=="Cash");
  }
  // Restock lot by lot from what the invoice issued, after what earlier returns already put back.
  let journalId:string|null=null,cost=0;
  const restock=ret.lines.filter(l=>l.restock);
  if(restock.length){
    const issued=sale.journalId?await db.select().from(stockEntries).where(eq(stockEntries.journalId,sale.journalId)):[];
    const back=await Promise.all(previous.filter(r=>r.journalId).map(r=>db.select().from(stockEntries).where(eq(stockEntries.journalId,r.journalId!))));
    const restocked=back.flat();
    const lines=[];
    for(const l of restock){
      const line=sale.lines[l.index],item=ctx.items.find(i=>i.id===line.itemId);
      if(!item) throw new UserError("An item on this invoice no longer exists.",409);
      let left=Math.round(l.quantity*1000)*line.factor;
      for(const out of issued.filter(e=>e.itemId===line.itemId)){
        if(!left) break;
        const again=restocked.filter(e=>e.itemId===out.itemId&&e.lot===out.lot);
        const outQty=-out.quantity,outValue=-out.value;
        const doneQty=again.reduce((n,e)=>n+e.quantity,0),doneValue=again.reduce((n,e)=>n+e.value,0);
        const q=Math.min(left,outQty-doneQty);
        if(q<=0) continue;
        const value=q===outQty-doneQty?outValue-doneValue:Math.round(outValue*q/outQty);
        lines.push({itemId:item.id,quantity:q/1000,unit:item.unit,lot:out.lot,expiry:out.expiry,cost:0,value});
        cost+=value;left-=q;
      }
      if(left) throw new UserError("Restocking "+line.name+" exceeds what this invoice issued.",409);
    }
    const [journal]=await db.insert(stockJournals).values({no:await getNextNo(db,"STKDOC"),kind:"Return",status:"Posted",
      location:sale.location,destination:"",reference:ret.no,reason:"Return "+ret.no+" on "+sale.invoice,lines,tax:null,
      creator:user.id,createdBy:user.fullName,processedBy:user.fullName}).returning();
    await postLines(db,journal,await db.select().from(stockItems),user.fullName);
    journalId=journal.id;
  }
  await db.update(salesReturns).set({...decided,status:"Posted",posted:today,credit,vat,cost,refund,refundMethod,refundReference,journalId})
    .where(eq(salesReturns.id,ret.id));
  await db.update(sales).set({returned:sale.returned+credit,refunded:sale.refunded+refund,revision:sale.revision+1,updatedAt:new Date()})
    .where(eq(sales.id,sale.id));
  return audit(ret.id,ret.no,"Requested","Posted · credit "+credit/1000+(refund?" · refund "+refund/1000+" "+refundMethod:"")+(cost?" · restocked "+cost/1000:""));
}
