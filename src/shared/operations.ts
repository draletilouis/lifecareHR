import {safe,taxAccounts,type Entry} from "./finance.ts";

export type StatementLine={date:string;reference:string;amount:number;match:string};
export type Statement={kind:"Bank";day:string;opening:number;closing:number;lines:StatementLine[]};
export type Asset={kind:"Asset";code:string;name:string;day:string;cost:number;residual:number;life:number;acquisition:string;
  postings:{day:string;amount:number;no:string}[]};
export type Filing={kind:"Filing";status:"Pending"|"Accepted"|"Recorded";receipt:string;report:ReturnType<typeof taxReturn>};
export type RecordData=Statement|Asset|Filing;
export type Operations={config:import("./tax.ts").TaxConfig|null;records:{key:string;actor:string;payload:RecordData}[];tin:string;registered:boolean;connected:boolean};
export function bankLines(entries:Entry[],statements:Statement[],through:string){
  const used=new Set(statements.flatMap(s=>s.lines.map(l=>l.match)));
  return entries.filter(e=>e.day<=through).flatMap(e=>e.lines.map((l,i)=>({
    key:[e.journalId??"GL",e.no,i].join("/"),day:e.day,no:e.no,amount:l.amount,description:e.description,reference:e.reference,code:l.code
  }))).filter(l=>l.code==="1010"&&!used.has(l.key));
}
export function suggest(lines:StatementLine[],book:ReturnType<typeof bankLines>){
  const used=new Set(lines.map(l=>l.match).filter(Boolean));
  return lines.map(l=>{
    if(l.match) return l;
    const candidates=book.filter(b=>b.amount===l.amount&&!used.has(b.key));
    const ref=candidates.filter(b=>l.reference&&(b.reference===l.reference||b.no===l.reference));
    const exact=ref.length?ref:candidates.filter(b=>b.day===l.date);
    if(exact.length!==1) return l;
    used.add(exact[0].key);
    return {...l,match:exact[0].key};
  });
}
export function monthEnd(month:string,offset=0){
  const [y,m]=month.split("-").map(Number);
  return new Date(Date.UTC(y,m+offset,0)).toISOString().slice(0,10);
}
export function schedule(a:Asset){
  // Cumulative rounding allocates any remainder without depreciating past residual.
  const base=BigInt(a.cost-a.residual),life=BigInt(a.life);
  let previous=0;
  return Array.from({length:a.life},(_,i)=>{
    const accumulated=Number((base*BigInt(i+1)+life/2n)/life);
    const amount=accumulated-previous;
    previous=accumulated;
    return {day:monthEnd(a.day.slice(0,7),i),amount,accumulated,book:a.cost-accumulated,no:a.postings[i]?.no};
  });
}
export function taxReturn(entries:Entry[],month:string,tin:string){
  const rows=entries.filter(e=>e.day.startsWith(month)&&e.lines.some(l=>taxAccounts.includes(l.code)||l.code==="4000"||e.source==="Purchase"||e.source==="Receipt"))
    .map(e=>{
      const sum=(code:string)=>e.lines.reduce((n,l)=>l.code===code?safe(n+l.amount):n,0);
      return {day:e.day,no:e.no,reference:e.reference,source:e.source,manual:!!e.manual,
        sales:-sum("4000")||0,input:sum("1300"),output:-sum("2200")||0,withheld:-sum("2250")||0,credit:sum("1350")};
    }).sort((a,b)=>a.day.localeCompare(b.day)||a.no.localeCompare(b.no));
  // Manual tax account movements can include remittances. Show them separately.
  const sum=(k:"input"|"output"|"sales"|"withheld"|"credit")=>rows.reduce((n,r)=>r.manual?n:safe(n+r[k]),0);
  const output=sum("output"),input=sum("input");
  return {month,tin,currency:"UGX",scale:1000,sales:sum("sales"),output,input,net:safe(output-input),
    withheld:sum("withheld"),credit:sum("credit"),rows};
}
