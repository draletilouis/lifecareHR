import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { initialTax } from "../shared/tax.ts";
import { saveTaxSetup, receiptTax, taxCode } from "./tax.ts";
import { changeLogEntries, purchaseInvoices, sales, salesReturns, stockEntries, stockItems, stockJournals, stockSetup } from "../db/schema.ts";
import { kampalaToday } from "../shared/validate.ts";
import { expired, nearExpiry, summarise, autoLot, inbound, kinds, keyOf, type StockLine } from "../shared/inventory.ts";
import type { SessionUser } from "../shared/meta.ts";
import { canSeeStock, stockAccess } from "../shared/modules.ts";
import { guard, settings } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { UserError } from "./errors.ts";
import { postLines } from "./stockPosting.ts";
import { linkedDocument } from "./supplies.ts";

type Input = Record<string, unknown>;
const validId = (id:string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
function text(value:unknown, limit=80, required=false) {
  const v = typeof value==="string" ? value.trim() : "";
  if (v.length>limit || (required && !v)) throw new UserError("Check the required text fields and their lengths.");
  return v;
}
const code = (v:unknown,required=true) => text(v,64,required).toUpperCase();
function amount(raw:unknown, fractional=false) {
  const str = String(raw ?? "").trim();
  if (!(fractional ? /^\d{1,9}(\.\d{1,3})?$/ : /^\d{1,12}$/).test(str))
    throw new UserError(fractional?"Use non-negative quantities with up to three decimal places.":"Use non-negative whole UGX amounts.");
  return Number(str);
}
function rows(v:unknown):Input[] {
  if (!Array.isArray(v) || !v.length || v.length>200 || v.some(r=>!r || typeof r!=="object")) throw new UserError("Provide between 1 and 200 lines.");
  return v;
}
// Keep tax details in their own module's audit trail.
function stockLog(value:unknown) {
  return JSON.stringify(value,(key,v)=>["tax","taxCode","recoverable"].includes(key)?undefined:v);
}
async function access(db:Db,user:SessionUser) {
  await guard(db,user,"inventory");
  if (!canSeeStock(user)) throw new UserError("Inventory access is required.",403);
  return stockAccess(user);
}

export async function inventoryAttachment(db:Db,user:SessionUser,table:string,id:string,write:boolean) {
  const role = await access(db,user);
  if (!validId(id)) throw new UserError("Invalid attachment record.");
  if (table==="inventory") {
    const [item] = await db.select().from(stockItems).where(eq(stockItems.id,id));
    if (!item || (write && role!=="manager")) throw new UserError("Item files unavailable.",403);
    return {key:item.no};
  }
  const [doc] = await db.select().from(stockJournals).where(eq(stockJournals.id,id)).for("share");
  if (!doc || (write && (doc.status!=="Draft" || role==="view" || (doc.creator!==user.id && role!=="manager"))))
    throw new UserError("Journal files unavailable or locked.",403);
  return {key:doc.no};
}

export async function stockCues(db:Db,user:SessionUser) {
  await access(db,user);
  const e=stockEntries;
  const lots=await db.selectDistinctOn([e.itemId,e.location,e.lot],{
    itemId:e.itemId,location:e.location,lot:e.lot,balance:e.balance,expiry:e.expiry,entryNo:e.entryNo,valueAfter:e.valueAfter,
  }).from(e).orderBy(e.itemId,e.location,e.lot,desc(e.entryNo));
  const items=await db.select().from(stockItems);
  const [pending]=await db.select({total:count()}).from(stockJournals).where(eq(stockJournals.status,"Pending"));
  const today=kampalaToday();
  return {low:summarise(items,lots,today).filter(i=>i.low).length,
    expiry:lots.filter(b=>b.balance && (expired(b.expiry,today)||nearExpiry(b.expiry,today))).length,pending:pending.total};
}

export async function readInventory(db:Db,user:SessionUser) {
  await access(db,user);
  const setup = await db.select().from(stockSetup).orderBy(asc(stockSetup.code));
  const items = await db.select().from(stockItems).orderBy(asc(stockItems.name));
  const journals = await db.select().from(stockJournals).orderBy(desc(stockJournals.updatedAt));
  const entries = await db.select().from(stockEntries).orderBy(desc(stockEntries.entryNo));
  const tax=user.modules.includes("tax") ? (await settings(db)).taxConfig ?? initialTax : null;
  if (!tax) {
    for (const item of items) item.taxCode="";
    for (const doc of journals) {
      doc.tax=null;
      for (const line of doc.lines) {delete line.taxCode;delete line.recoverable;}
    }
  }
  const links=await db.select({journal:purchaseInvoices.journalId,invoice:purchaseInvoices.id}).from(purchaseInvoices);
  const purchases=Object.fromEntries(links.map(l=>[l.journal,user.modules.includes("purchases")?l.invoice:"disabled"]));
  const salesLinks=await db.select({journal:sales.journalId,id:sales.id}).from(sales);
  const salesByJournal=Object.fromEntries(salesLinks.filter(l=>l.journal).map(l=>[l.journal,user.modules.includes("sales")?l.id:"disabled"]));
  return {setup,items,journals,entries,tax,purchases,salesByJournal};
}

function checkSetup(setup: (typeof stockSetup.$inferSelect)[],kind:string,raw:unknown) {
  const value = code(raw);
  if (!setup.some(s=>s.code===value && s.kind===kind)) throw new UserError("Unknown "+kind.toLowerCase()+" "+value+". Add it in Setup first.");
  return value;
}

export async function updateInventory(db:Db,user:SessionUser,input:Input,source?:"purchase"|"sale") {
  if (input.action==="TaxSetup") await settings(db,true);
  const role = await access(db,user);
  const manager = role==="manager";
  const {action} = input;
  if (role==="view" || (!manager && !["Draft","Submit","Cancel"].includes(String(action)))) throw new UserError("Inventory management permission is required.",403);
  // One tenant-local lock keeps multi-line postings, counts, edits and reversals in order.
  const [store] = await db.select().from(stockSetup).where(and(eq(stockSetup.kind,"Location"),eq(stockSetup.code,"MAIN"))).for("update");
  if (!store) throw new UserError("Inventory setup is incomplete.");
  const setup = await db.select().from(stockSetup);
  const audit = async (id:string,key:string,field:string,oldValue:string,newValue:string,tableId="inventory") =>
    db.insert(changeLogEntries).values({tableId, recordId:id,recordKey:key,field,oldValue,newValue,type:"Action",userName:user.fullName});

  const config=user.modules.includes("tax") ? (await settings(db)).taxConfig ?? initialTax : null;
  if (action==="TaxSetup") {
    await saveTaxSetup(db,user,input,config);
    return {id:user.tenantId};
  }
  if (action==="Setup") {
    const kind = text(input.kind);
    if (!["Unit","Category","Location"].includes(kind)) throw new UserError("Unknown setup type.");
    const [record] = await db.insert(stockSetup).values({kind,code:code(input.code),name:text(input.name,100,true)}).onConflictDoNothing().returning();
    if (!record) throw new UserError("This code is already used.",409);
    await audit(record.id,record.code,kind,"",record.name);
    return {id:record.id};
  }

  const items = await db.select().from(stockItems);
  if (action==="Item" || action==="Import") {
    const list = action==="Item" ? [input] : rows(input.items);
    let id = "";
    for (const raw of list) {
      const old = action==="Item" && raw.id ? items.find(i=>i.id===raw.id) : undefined;
      if (raw.id && !old) throw new UserError("Unknown item.");
      if (old && old.revision!==raw.revision) throw new UserError("The item changed. Refresh and try again.",409);
      const unit = checkSetup(setup,"Unit",raw.unit);
      const pack = raw.pack ? checkSetup(setup,"Unit",raw.pack) : "";
      const tracked = raw.tracked===true;
      const factor = pack ? amount(raw.factor) : 1;
      if (pack===unit || !factor || factor>1000000) throw new UserError("Choose a different pack unit and enter its positive conversion factor.");
      if (old && (old.unit!==unit || old.tracked!==tracked || old.pack!==pack || old.factor!==factor))
        throw new UserError("Base unit, pack conversion and tracking are fixed after creation.");
      let no = old?.no || code(raw.no,false);
      if (!no) do { no = await getNextNo(db,"STKITEM"); } while (items.some(i=>i.no===no || i.barcode?.toUpperCase()===no));
      const barcode = text(raw.barcode,64) || null;
      if (barcode && !/^[ -~]+$/.test(barcode)) throw new UserError("Use printable ASCII for a barcode.");
      const keys = [no,barcode?.toUpperCase()];
      if (items.some(i=>i.id!==old?.id && (keys.includes(i.no) || (i.barcode && keys.includes(i.barcode.toUpperCase())))))
        throw new UserError("Duplicate item number or barcode for "+no+".",409);
      if (!config && raw.taxCode) throw new UserError("Tax management is disabled.",403);
      const treatment = config && raw.taxCode!==undefined ? (raw.taxCode===""?"":taxCode(raw.taxCode)) : old?.taxCode??"";
      const data = {no,barcode,taxCode:treatment,name:text(raw.name,120,true),category:checkSetup(setup,"Category",raw.category),
        supplier:text(raw.supplier,120),unit,pack,factor,tracked,blocked:raw.blocked===true,notes:text(raw.notes,2000),
        reorder:Math.round(amount(raw.reorder ?? 0,true)*1000),target:Math.round(amount(raw.target ?? 0,true)*1000),
        cost:amount(raw.cost ?? 0),price:amount(raw.price ?? 0),wholesale:amount(raw.wholesale ?? 0)};
      if (data.target && data.target<data.reorder) throw new UserError("Target stock must be at least the reorder point.");
      const [saved] = old ? await db.update(stockItems).set({...data,updatedAt:new Date(),revision:old.revision+1}).where(eq(stockItems.id,old.id)).returning()
        : await db.insert(stockItems).values(data).returning();
      if (!old) items.push(saved);
      await audit(saved.id,no,old?"Edit item":"Create item",old?stockLog(old):"",stockLog(data));
      if ((old?.taxCode??"")!==treatment) await audit(saved.id,no,"VAT treatment",old?.taxCode??"",treatment,"tax");
      id = saved.id;
    }
    return {id};
  }

  const id = text(input.id);
  if (id && !validId(id)) throw new UserError("Invalid journal number.");
  const [doc] = id ? await db.select().from(stockJournals).where(eq(stockJournals.id,id)).for("update") : [];
  if ((id || action!=="Draft") && !doc) throw new UserError("Journal not found.",404);
  if (doc && doc.revision!==input.revision) throw new UserError("This journal changed. Refresh and retry.",409);
  if (doc && !manager && doc.creator!==user.id) throw new UserError("This is another user's journal.",403);
  const updated = {revision:(doc?.revision ?? -1)+1,updatedAt:new Date()};
  if (action==="Draft") {
    if (doc && doc.status!=="Draft") throw new UserError("Only drafts may be edited.",409);
    const kind = text(input.kind);
    if (!kinds.includes(kind)) throw new UserError("Choose a journal type.");
    const location = checkSetup(setup,"Location",input.location);
    const destination = kind==="Transfer"?checkSetup(setup,"Location",input.destination):"";
    if (location===destination) throw new UserError("Choose two different locations.");
    const seen = new Set<string>();
    const lines:StockLine[] = [];
    for (const raw of rows(input.lines)) {
      const item = items.find(i=>i.id===raw.itemId && !i.blocked);
      if (!item) throw new UserError("Choose an active item.");
      const unit = code(raw.unit);
      if (unit!==item.unit && unit!==item.pack) throw new UserError("Unknown unit for "+item.no);
      const quantity = amount(raw.quantity,true);
      if (!quantity && kind!=="Count") throw new UserError("Enter a positive quantity.");
      const lot = item.tracked ? code(raw.lot,!autoLot(kind)) : "";
      const expiry = item.tracked && (inbound(kind)||kind==="Count") ? text(raw.expiry,10) : "";
      if (expiry && (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0,10)!==expiry))
        throw new UserError("Invalid expiry date.");
      if (item.tracked && inbound(kind) && !expiry) throw new UserError("Enter an expiry date for "+item.no+".");
      const key = keyOf(item.id,location,lot);
      if (seen.has(key)) throw new UserError("Combine duplicate item and lot lines.");
      seen.add(key);
      const cost = inbound(kind)||kind==="Count" ? amount(raw.cost ?? item.cost) : 0;
      const line:StockLine = {itemId:item.id,quantity,unit,lot,expiry,cost};
      if (kind==="Receipt" && config) {
        line.taxCode=taxCode(raw.taxCode || item.taxCode || config.defaultCode);
        line.recoverable=config.registered && line.taxCode==="VAT-STD" && (raw.recoverable===undefined?config.recoverable:raw.recoverable===true);
      } else if (!config && (raw.taxCode || input.withhold)) throw new UserError("Tax management is disabled.",403);
      if (kind==="Count") {
        const [last] = await db.select().from(stockEntries).where(and(eq(stockEntries.itemId,item.id),eq(stockEntries.location,location),eq(stockEntries.lot,lot))).orderBy(desc(stockEntries.entryNo)).limit(1);
        line.expected=last?.entryNo ?? 0;
        if (raw.expected!==line.expected) throw new UserError("The count is out of date. Refresh and recount.",409);
      }
      lines.push(line);
    }
    const tax=kind==="Receipt" && config ? receiptTax(input,config,lines,items) : null;
    const data = {kind,location,destination,lines,tax,reason:text(input.reason,250,true),reference:text(input.reference,100),...updated};
    const [saved] = doc ? await db.update(stockJournals).set(data).where(eq(stockJournals.id,id)).returning() :
      await db.insert(stockJournals).values({...data,no:await getNextNo(db,"STKDOC"),creator:user.id,createdBy:user.fullName}).returning();
    await audit(saved.id,saved.no,doc?"Edit":"Create",doc?stockLog(doc.lines):"",stockLog(data),"stockJournal");
    if (tax || doc?.tax) await audit(saved.id,saved.no,"Receipt tax",doc?.tax?JSON.stringify(doc.tax):"",tax?JSON.stringify(tax):"","tax");
    return {id:saved.id};
  }

  const comment = text(input.comment,250,["Reverse","Return","Cancel"].includes(String(action)));
  let status:string;
  if (action==="Submit" && doc.status==="Draft") status="Pending";
  else if (action==="Cancel" && doc.status==="Draft") status="Cancelled";
  else if (action==="Return" && doc.status==="Pending") status="Draft";
  else if (action==="Post" && ["Draft","Pending"].includes(doc.status)) {
    if (doc.kind==="Receipt" && (config?.revision??null)!==(doc.tax?.revision??null))
      throw new UserError("Tax setup changed. Return the journal to draft if needed and re-save it after reviewing tax.",409);
    if (doc.status==="Pending" && doc.creator===user.id) throw new UserError("A different manager must approve this submission.",403);
    await postLines(db,doc,items,user.fullName);
    status="Posted";
  } else if (action==="Reverse" && doc.status==="Posted") {
    const [saleReturn]=await db.select({no:salesReturns.no}).from(salesReturns).where(eq(salesReturns.journalId,id));
    if(saleReturn) throw new UserError("This journal restocks sales return "+saleReturn.no+" and cannot be reversed here.",409);
    if(doc.kind.startsWith("Linked")) throw new UserError("This journal belongs to "+doc.reference+". Correct it in Linked transfers.",409);
    const linked=await linkedDocument(db,id);
    if(linked) throw new UserError("This journal belongs to "+linked+". Correct it there with a return, rejection or write-off.",409);
    const [sale]=await db.select({id:sales.id}).from(sales).where(eq(sales.journalId,id));
    if(sale && source!=="sale") throw new UserError("Issue a credit note in Sales instead.",409);
    if(source!=="purchase"){
      const [linked]=await db.select({id:purchaseInvoices.id}).from(purchaseInvoices).where(eq(purchaseInvoices.journalId,id));
      if(linked) throw new UserError("Reverse the linked invoice in Purchases.",409);
    }
    await postLines(db,doc,items,user.fullName,true,!!sale);
    status="Reversed";
  } else throw new UserError("Action unavailable for this journal.",409);
  await db.update(stockJournals).set({...updated,status,processedBy:user.fullName,comment}).where(eq(stockJournals.id,id));
  await audit(id,doc.no,String(action),doc.status,status+" "+comment,"stockJournal");
  return {id};
}
