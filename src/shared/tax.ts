export const treatments:Record<string,string> = {
  "VAT-STD":"Standard VAT", "VAT-0":"Zero-rated", "VAT-EXEMPT":"Exempt", "VAT-NONE":"Out of scope / no tax",
};

export const initialTax = {
  registered:false, tin:"", registration:"", defaultCode:"VAT-NONE",
  inclusive:true, salesInclusive:true, recoverable:false, rate:18, withholdingRate:6, revision:0,
};
export type TaxConfig = typeof initialTax;

// All amounts are thousandths of UGX, matching stock valuation. Round once per line.
function ratio(amount:number,numerator:number,denominator:number) {
  const divisor=BigInt(denominator);
  return Number((BigInt(amount)*BigInt(numerator)+divisor/BigInt(2))/divisor);
}
export function splitVat(amount:number,code:string,rate:number,inclusive:boolean,recoverable:boolean) {
  if (!Number.isSafeInteger(amount) || amount<0 || !Object.hasOwn(treatments,code)) throw new RangeError("Invalid tax base or code.");
  const bp=code==="VAT-STD"?Math.round(rate*100):0;
  if (!Number.isInteger(bp)||bp<0||bp>10000) throw new RangeError("Invalid VAT rate.");
  const vat=ratio(amount,bp,inclusive?10000+bp:10000);
  const net=inclusive?amount-vat:amount;
  const gross=net+vat;
  if (!Number.isSafeInteger(gross)) throw new RangeError("Amount exceeds the posting limit.");
  const credit=recoverable?vat:0;
  return {code,rate:bp/100,net,vat,gross,credit,stock:gross-credit};
}
export type VatLine=ReturnType<typeof splitVat>;
export function taxTotals(lines:VatLine[],withholdingRate:number) {
  const sum=(field:"net"|"vat"|"gross"|"credit"|"stock")=>lines.reduce((n,l)=>n+l[field],0);
  const net=sum("net"),gross=sum("gross");
  if (!Number.isSafeInteger(gross) || !Number.isFinite(withholdingRate) || withholdingRate<0 || withholdingRate>100) throw new RangeError("Invalid tax totals.");
  const withheld=ratio(net,Math.round(withholdingRate*100),10000);
  return {net,gross,vat:sum("vat"),credit:sum("credit"),stock:sum("stock"),withheld,payable:gross-withheld};
}
export interface ReceiptTax {
  revision:number;
  inclusive:boolean;
  supplier:string;
  supplierTin:string;
  certificate:string;
  withholdingRate:number;
  lines:VatLine[];
  totals:ReturnType<typeof taxTotals>;
}
