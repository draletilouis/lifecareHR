import Link from "next/link";
import {notFound} from "next/navigation";
import {requireUser} from "../../../server/hr";
import {statement,statementLines,ugx} from "../../../server/payroll";
export default async function PayStatement({params}:{params:Promise<{id:string}>}){
 const p=await statement((await params).id,await requireUser());if(!p)notFound();
 const lines=statementLines(p),gross=Number(p.base)+Number(p.allowance);
 return <main className="wrap"><Link href="/work/payroll">← Payroll</Link><h1>Pay statement</h1><section className="card" style={{maxWidth:800}}><h2>{p.employee} · {p.period}</h2><p>{p.status} · Ugandan shillings</p>
 <table><thead><tr><th>Pay item</th><th>Amount</th></tr></thead><tbody>{lines.map(([label,value],i)=><tr key={i}><td>{label}</td><td>{value}</td></tr>)}</tbody></table>
 <p><strong>Net pay</strong> = {ugx(gross)} gross pay − {ugx(p.deduction)} deductions = <strong>{ugx(gross-Number(p.deduction))}</strong></p><a className="btn" href={"/api/statements/"+p.id}>Download statement PDF</a></section></main>
}
