import {and,asc,desc,eq} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import {customers,sales,stockSetup,stockEntries,stockJournals,changeLogEntries} from "../db/schema.ts";
import type {SessionUser} from "../shared/meta.ts";
import {canSell,stockAccess} from "../shared/modules.ts";
import {balance,saleAmounts,type SaleLine} from "../shared/sales.ts";
import {methods,dueDate,type Payment} from "../shared/purchases.ts";
import {kampalaToday} from "../shared/validate.ts";
import {guard} from "./modules.ts";
import {readInventory,updateInventory} from "./inventory.ts";
import {getNextNo} from "./noSeries.ts";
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
  return {items,entries,setup,tax,clients,documents};
}

export async function updateSales(db:Db,user:SessionUser,input:Input){
  await access(db,user);
  const manager=stockAccess(user)==="manager";
  const {action}=input;
  if(!manager && !(stockAccess(user)==="operator" && action==="Save")) throw new UserError("Sales management permission required.",403);
  // Stock availability, account limits, revisions and journal posting must share a single transaction.
  const [store]=await db.select().from(stockSetup).where(and(eq(stockSetup.kind,"Location"),eq(stockSetup.code,"MAIN"))).for("update");
  if(!store) throw new UserError("Inventory setup incomplete.");
  const {clients,documents,items,setup,tax}=await readSales(db,user);
  const id=text(input.id);
  const today=kampalaToday(),actor=user.fullName;
  async function audit(recordId:string,key:string,oldValue:string,newValue:string){
    await db.insert(changeLogEntries).values({tableId:"sales",recordId,recordKey:key,field:String(action),oldValue,newValue,type:"Action",userName:actor});
    return {id:recordId};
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
  const doc=documents.find(s=>s.id===id);
  if((id||action!=="Save")&&!doc) throw new UserError("Sales document not found.",404);
  if(doc) current(doc,input);
  const updated={revision:(doc?.revision??-1)+1,updatedAt:new Date()};
  const payment=(amount:number):Payment=>{
    const method=text(input.method);
    if(!methods.includes(method)) throw new UserError("Select a payment method.");
    const reference=text(input.paymentRef,100,method!=="Cash");
    if(reference&&doc?.payments.some(p=>p.reference.toLowerCase()===reference.toLowerCase())) throw new UserError("Payment already recorded.");
    return {amount,reference,date:today,method,by:actor};
  };
  if(action==="Collect"&&doc?.status==="Posted"){
    const paid=Math.round(number(input.amount,true)*1000);
    if(!paid||paid>balance(doc)) throw new UserError("Enter a payment up to the outstanding balance.");
    await db.update(sales).set({...updated,payments:[...doc.payments,payment(paid)]}).where(eq(sales.id,id));
    return audit(id,doc.invoice!,String(balance(doc)/1000),String((balance(doc)-paid)/1000));
  }
  if(action==="Credit"&&doc?.status==="Posted"){
    const reason=text(input.reason,250,true);
    if(input.restock!==true||(doc.payments.length&&input.refunded!==true)||(doc.payable<doc.gross&&input.voidCertificate!==true))
      throw new UserError("Confirm the return, any refund and any withholding adjustment first.");
    const [journal]=await db.select().from(stockJournals).where(eq(stockJournals.id,doc.journalId!));
    const credit=await getNextNo(db,"SC");
    await updateInventory(db,user,{action:"Reverse",id:journal.id,revision:journal.revision,comment:reason},"sale");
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
      const item=items.find(i=>i.id===l?.itemId&&!i.blocked);
      if(!item||seen.has(item.id)) throw new UserError("Choose active items and combine duplicate lines.");
      seen.add(item.id);
      const unit=text(l.unit,64,true),quantity=number(l.quantity,true);
      const price=number(l.price),discount=number(l.discount??0);
      if(!quantity||quantity>=1e9||(unit!==item.unit&&unit!==item.pack)) throw new UserError("Check unit and quantity for "+item.no);
      if(!price||discount>price) throw new UserError("Enter a positive price and a discount no greater than the price.");
      if(!tax&&l.taxCode) throw new UserError("Tax management is disabled.",403);
      return {itemId:item.id,no:item.no,name:item.name,unit,factor:unit===item.unit?1:item.factor,quantity,price,discount,
        lot:item.tracked?text(l.lot,64).toUpperCase():"",...(tax?{taxCode:taxCode(l.taxCode||item.taxCode||tax.defaultCode)}:{})};
    });
    const inclusive=tax?(input.inclusive===undefined?tax.salesInclusive:input.inclusive===true):true;
    let amounts;
    try {amounts=saleAmounts(lines,tax,inclusive);} catch {throw new UserError("Check sales quantities and prices.");}
    const status=input.quote===true?"Quote":"Draft";
    const values={...updated,status,lines,customerId:client?.id??null,customer:client?.name??"Walk-in",location,
      reference:text(input.reference),notes:text(input.notes,1000),gross:amounts.totals.gross,payable:amounts.totals.gross,
      tax:tax?{...amounts,inclusive,revision:tax.revision,tin:tax.tin,customerTin:client?.tin??"",withholdingRate:0,certificate:""}:null};
    const [saved]=doc?await db.update(sales).set(values).where(eq(sales.id,id)).returning():
      await db.insert(sales).values({...values,no:await getNextNo(db,"SO"),createdBy:actor,payments:[]}).returning();
    return audit(saved.id,saved.no,doc?.status??"",status+" · "+values.customer+" · "+values.gross/1000);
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
  const journal=await updateInventory(db,user,{action:"Draft",kind:"Issue",location:doc.location,reference:invoice,
    reason:"Sale "+doc.no,lines:doc.lines.map(({itemId,quantity,unit,lot})=>({itemId,quantity,unit,lot}))});
  await updateInventory(db,user,{action:"Post",id:journal.id,revision:0});
  const entries=await db.select().from(stockEntries).where(eq(stockEntries.journalId,journal.id));
  const cost=entries.reduce((n,e)=>n-e.value,0);
  if(!Number.isSafeInteger(cost)) throw new UserError("Stock value is too large.");
  await db.update(sales).set({...updated,status:"Posted",invoice,posted:today,postedBy:actor,journalId:journal.id,
    cost,payable,payments,due:dueDate(today,mode==="Paid"?0:client!.terms),
    tax:doc.tax?{...doc.tax,...amounts,withholdingRate,certificate}:null}).where(eq(sales.id,id));
  return audit(id,invoice,doc.no,"Posted · "+doc.gross/1000);
}
