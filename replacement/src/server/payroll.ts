import {z} from "zod";
import type {Person} from "./hr";
import {ready} from "./hr";

export type Deduction={label:string;amount:number};
export function readDeductions(form:FormData){
 const labels=form.getAll("deductionType"),amounts=form.getAll("deductionAmount");
 if(labels.length!==amounts.length||labels.length>50)throw Error("Invalid deduction lines");
 const items:Deduction[]=[];
 for(const [i,raw] of labels.entries()){
  const label=String(raw).trim(),value=String(amounts[i]).trim();
  if(!label&&!value)continue;
  if(!value||items.some(x=>x.label.toLowerCase()===label.toLowerCase()))throw Error("Incomplete or duplicate deduction");
  items.push({label:z.string().min(1).max(80).parse(label),amount:z.coerce.number().int().positive().max(99999999999).parse(value)});
 }
 return {total:items.reduce((n,item)=>n+item.amount,0),json:JSON.stringify(items)};
}
export async function statement(id:string,user:Person){
 const db=await ready();
 return (await db.query<{id:string;employee:string;period:string;base:string;allowance:string;deduction:string;items:Deduction[];status:string}>(
 `select p.id,concat_ws(' ',u.first_name,u.last_name) employee,to_char(p.period,'YYYY-MM') period,p.base,p.allowance,p.deduction,p.items,
 case when approved_by is null then 'Draft' else 'Approved' end status from hr_pay p join hr_users u on u.id=p.employee
 where p.id=$1 and ($2::boolean or (p.employee=$3 and p.approved_by is not null))`,[id,["HR","SUPER_ADMIN"].includes(user.role),user.id])).rows[0];
}
export const ugx=(n:number|string)=>"UGX "+Number(n).toLocaleString("en-GB");
export function statementLines(p:NonNullable<Awaited<ReturnType<typeof statement>>>){
 const gross=Number(p.base)+Number(p.allowance);
 return [["Base pay",ugx(p.base)],["Allowances",ugx(p.allowance)],["Gross pay",ugx(gross)],
 ...p.items.map(i=>[i.label,ugx(i.amount)]),["Total deductions",ugx(p.deduction)],["Net pay",ugx(gross-Number(p.deduction))]];
}
