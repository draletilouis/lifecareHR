import { asc, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { stockEntries } from "../db/schema.ts";
import { balances, expired, inbound, keyOf, type Balance, type Item, type Journal } from "../shared/inventory.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";

function safe(n:number) {
  if (!Number.isSafeInteger(n)) throw new UserError("Quantity or value exceeds the posting limit.");
  return n;
}

// Average cost within each lot and location. Allocate the remaining value in full on the last issue.
function portion(balance:Balance, units:number) {
  const total = BigInt(balance.balance);
  return Number((BigInt(balance.valueAfter)*BigInt(units)+total/BigInt(2))/total);
}

export async function postLines(db:Db, doc:Journal, items:Item[], actor:string, reverse=false, saleReturn=false) {
  const postingDate = kampalaToday();
  const history = await db.select().from(stockEntries).where(inArray(stockEntries.itemId,doc.lines.map(l=>l.itemId))).orderBy(asc(stockEntries.entryNo));
  const buckets = new Map(balances(history).map(b=>[keyOf(b.itemId,b.location,b.lot), b]));
  const entries: (typeof stockEntries.$inferInsert)[] = [];
  function move(b:Balance, quantity:number, value:number) {
    b.balance = safe(b.balance+quantity);
    b.valueAfter = safe(b.valueAfter+value);
    if (b.balance<0 || b.valueAfter<0 || (!b.balance && b.valueAfter)) throw new UserError("The posting would leave an invalid stock balance.",409);
    buckets.set(keyOf(b.itemId,b.location,b.lot),b);
    entries.push({itemId:b.itemId, location:b.location, lot:b.lot, expiry:b.expiry, quantity, value,
      balance:b.balance, valueAfter:b.valueAfter, document:doc.no, journalId:doc.id, kind:reverse?"Reversal":doc.kind, postingDate, postedBy:actor});
  }
  if (reverse) {
    const original = history.filter(e=>e.journalId===doc.id);
    const last = new Set(original.map(e=>e.entryNo));
    for (const e of original.reverse()) {
      const b = buckets.get(keyOf(e.itemId,e.location,e.lot))!;
      // A full sales return adds the original issued lots and their exact costs back to current stock.
      if (!(saleReturn && doc.kind==="Issue" && e.quantity<0) && !last.has(b.entryNo)) throw new UserError("Later entries exist for this stock. Use a correcting journal instead.",409);
      move(b,-e.quantity,-e.value);
    }
  } else for (const [index,line] of doc.lines.entries()) {
    const item = items.find(i=>i.id===line.itemId);
    if (!item || item.blocked) throw new UserError("A journal item is missing or blocked.",409);
    const {itemId,lot,expiry} = line;
    const amount = safe(Math.round(line.quantity*1000)*(line.unit===item.unit ? 1 : item.factor));
    const known = [...buckets.values()].find(b=>b.itemId===itemId && b.lot===lot);
    if (known && expiry && known.expiry!==expiry) throw new UserError(item.no+" already has a different expiry date for lot "+lot+".");
    const balance = (location:string, batch:string, date:string):Balance =>
      buckets.get(keyOf(itemId,location,batch)) ?? {itemId,location,lot:batch,expiry:date,balance:0,valueAfter:0,entryNo:0};
    const current = balance(doc.location,lot,known?.expiry ?? expiry);
    if (doc.kind==="Opening" && current.entryNo) throw new UserError("Opening stock already exists here. Use a receipt or count.");
    if (doc.kind==="Count" && line.expected!==current.entryNo) throw new UserError("Stock changed after counting. Recount and save a fresh journal.",409);
    const delta = doc.kind==="Count" ? amount-current.balance : inbound(doc.kind) ? amount : -amount;
    if (delta>=0) {
      if (item.tracked && !current.expiry) throw new UserError("An expiry date is required for this lot.");
      move(current,delta,doc.tax ? doc.tax.lines[index].stock : line.value ?? safe(delta*line.cost));
      continue;
    }
    // Automatic issues and transfers split across usable lots, earliest expiry first.
    const candidates = item.tracked && !lot ? [...buckets.values()]
      .filter(b=>b.itemId===itemId && b.location===doc.location && b.balance>0)
      .sort((a,b)=>a.expiry.localeCompare(b.expiry) || a.lot.localeCompare(b.lot)) : [current];
    let remaining = -delta;
    for (const source of candidates) {
      if (!remaining) break;
      // Stock already on the road may expire there: it can still be received, rejected or written off.
      if (expired(source.expiry,postingDate) && ["Issue","Transfer","Linked dispatch"].includes(doc.kind) && !doc.location.startsWith("TRANSIT/")) continue;
      const qty = Math.min(remaining,source.balance);
      if (!qty) continue;
      const value = portion(source,qty);
      move(source,-qty,-value);
      if (doc.kind==="Transfer") move(balance(doc.destination,source.lot,source.expiry),qty,value);
      remaining -= qty;
    }
    if (remaining) throw new UserError(item.no+" has insufficient usable stock at "+doc.location+". Short by "+remaining/1000+" "+item.unit+".",409);
  }
  if (!entries.length) throw new UserError("No stock entries to post.");
  await db.insert(stockEntries).values(entries);
}
