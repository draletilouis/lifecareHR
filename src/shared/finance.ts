// Signed amounts are debits in thousandths of UGX. Negative amounts are credits.
export type Line={code:string;amount:number};
export type Account={code:string;name:string;kind:string};
export type Entry={
  no:string;day:string;source:string;description:string;reference:string;actor:string;
  lines:Line[];href?:string;journalId?:string;reverses?:string|null;manual?:boolean;
};
export type Bill={no:string;party:string;due:string;posted:string;voided:string;amount:number;
  href:string;side:string;payments:{date:string;amount:number}[]};
export const kinds=["Asset","Liability","Equity","Income","Expense"];
export const chart:Account[]=[
  ["1000","Cash","Asset"],["1010","Bank","Asset"],["1020","Mobile money","Asset"],["1030","Card clearing","Asset"],
  ["1100","Accounts receivable","Asset"],["1200","Inventory","Asset"],["1300","Input VAT","Asset"],
  ["1350","Withholding tax credits","Asset"],["1400","Supplier deposits","Asset"],["1450","Employee loans","Asset"],["1480","Linked organisations","Asset"],["1500","Fixed assets","Asset"],
  ["1510","Accumulated depreciation","Asset"],["5400","Depreciation expense","Expense"],
  ["2000","Accounts payable","Liability"],["2050","Unmatched receipts","Liability"],["2100","Loans payable","Liability"],
  ["2200","Output VAT","Liability"],["2250","Withholding tax payable","Liability"],["2300","Customer deposits","Liability"],
  ["2400","Net salaries payable","Liability"],["2410","PAYE payable","Liability"],["2420","Social security payable","Liability"],
  ["2430","Other payroll deductions","Liability"],["2440","Local service tax payable","Liability"],
  ["5500","Salaries and allowances","Expense"],["5510","Employer contributions","Expense"],
  ["3000","Owner equity","Equity"],["3100","Retained earnings","Equity"],["4000","Sales income","Income"],
  ["4100","Other income","Income"],["5000","Cost of goods sold","Expense"],["5100","Operating expenses","Expense"],
  ["5200","Bank & payment fees","Expense"],["5300","Inventory adjustments","Expense"]
].map(([code,name,kind])=>({code,name,kind}));
export const funds=["1000","1010","1020","1030"];
export const taxAccounts=["1300","1350","2200","2250"];
export const controlled=["2400","5500","5510","1510","5400","1100","1200","2000","4000","5000"];
export const views={accounts:"Chart of accounts",ledger:"G/L entries",cash:"Cash book",bank:"Bank reconciliation",payments:"Payroll payments",assets:"Fixed assets",aging:"Receivables & payables",tax:"Tax balances",filing:"Tax filing",reports:"Financial reports",periods:"Periods"};
export function safe(n:number){
  if(!Number.isSafeInteger(n)) throw new RangeError("Ledger amount exceeds the reporting limit.");
  return n;
}
export function total(lines:Line[]){
  return lines.reduce((n,l)=>safe(n+l.amount),0);
}
export function balances(entries:Entry[],from="",to=""){
  const amounts=new Map<string,number>();
  for(const e of entries) if(e.day>=from&&(!to||e.day<=to))
    for(const l of e.lines) amounts.set(l.code,safe((amounts.get(l.code)??0)+l.amount));
  return (code:string)=>amounts.get(code)??0;
}
export function aged(bills:Bill[],day:string){
  return bills.filter(b=>b.posted<=day&&(!b.voided||b.voided>day)).map(b=>{
    const days=(Date.parse(day)-Date.parse(b.due))/86400000;
    const open=b.amount-b.payments.filter(p=>p.date<=day).reduce((n,p)=>n+p.amount,0);
    return {...b,open,bucket:days<=0?"Current":days<=30?"1–30":days<=60?"31–60":days<=90?"61–90":"Over 90"};
  }).filter(b=>b.open>0).sort((a,b)=>a.due.localeCompare(b.due));
}
