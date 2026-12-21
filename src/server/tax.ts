import {eq} from "drizzle-orm";
import type {Db} from "../db/client.ts";
import type {SessionUser} from "../shared/meta.ts";
import {moduleSettings,changeLogEntries} from "../db/schema.ts";
import { initialTax, splitVat, taxTotals, treatments, type TaxConfig, type ReceiptTax } from "../shared/tax.ts";
import type { Item,StockLine } from "../shared/inventory.ts";
import { UserError } from "./errors.ts";

type Input=Record<string,unknown>;
function field(raw:unknown) {
  if (raw==null) return "";
  if (typeof raw!=="string" || raw.length>100) throw new UserError("Invalid tax details.");
  return raw.trim();
}
function percent(raw:unknown) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(String(raw)) || Number(raw)>100) throw new UserError("Enter a percentage between 0 and 100 with at most two decimals.");
  return Number(raw);
}
export function taxCode(raw:unknown) {
  const code=field(raw);
  if (!Object.hasOwn(treatments,code)) throw new UserError("Unknown VAT treatment.");
  return code;
}
export function configuration(input:Input, previous:TaxConfig=initialTax):TaxConfig {
  if (input.revision!==previous.revision) throw new UserError("Tax setup changed. Refresh before saving.",409);
  const registered=input.registered===true;
  const tin=field(input.tin);
  if (registered && !tin) throw new UserError("Enter the organisation TIN before enabling VAT registration.");
  const rate=percent(input.rate);
  if (!rate) throw new UserError("Use the zero-rated code for a zero rate.");
  return {revision:previous.revision+1,registered,tin,registration:field(input.registration),rate,
    defaultCode:taxCode(input.defaultCode),inclusive:input.inclusive===true,salesInclusive:input.salesInclusive===true,
    recoverable:registered && input.recoverable===true,withholdingRate:percent(input.withholdingRate)};
}

// Both Finance and Inventory take the exclusive settings lock before updating.
export async function saveTaxSetup(db:Db,user:SessionUser,input:Input,config:TaxConfig|null){
  if(!config||user.role!=="admin"||!user.modules.includes("tax")) throw new UserError("Tax setup requires an administrator and an enabled tax module.",403);
  const next=configuration(input,config);
  await db.update(moduleSettings).set({taxConfig:next}).where(eq(moduleSettings.tenantId,user.tenantId));
  await db.insert(changeLogEntries).values({tableId:"tax",recordId:user.tenantId,recordKey:"Tax setup",field:"Update",
    oldValue:JSON.stringify(config),newValue:JSON.stringify(next),type:"Action",userName:user.fullName});
}
export function receiptTax(input:Input,config:TaxConfig,lines:StockLine[],items:Item[]):ReceiptTax {
  if ((input.taxRevision??0)!==config.revision) throw new UserError("Tax setup changed. Refresh and check the receipt.",409);
  const inclusive=input.inclusive===undefined?config.inclusive:input.inclusive===true;
  const supplier=field(input.supplier),supplierTin=field(input.supplierTin);
  const withholdingRate=input.withhold===true?percent(input.withholdingRate??config.withholdingRate):0;
  const certificate=withholdingRate?field(input.certificate):"";
  if (input.withhold===true && (!supplier || !withholdingRate || input.paid!==true))
    throw new UserError("Withholding requires a supplier, a positive rate and confirmation of full payment.");
  if ((withholdingRate || lines.some(l=>l.recoverable && l.taxCode==="VAT-STD")) && !field(input.reference))
    throw new UserError("Enter the supplier invoice reference for recovery or withholding.");
  try {
    const calculated=lines.map(line=>{
      const item=items.find(i=>i.id===line.itemId)!;
      const amount=Math.round(line.quantity*1000)*(line.unit===item.unit?1:item.factor)*line.cost;
      return splitVat(amount,line.taxCode!,config.rate,inclusive,config.registered && !!line.recoverable);
    });
    return {revision:config.revision,inclusive,supplier,supplierTin,certificate,withholdingRate,lines:calculated,totals:taxTotals(calculated,withholdingRate)};
  } catch {throw new UserError("Check receipt amounts and VAT codes. The posting limit may have been exceeded.");}
}
