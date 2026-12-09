import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

export async function verifyDownloads({go,login,js,submit,shot,size,until,cmd}){
 const dir=await mkdtemp(path.join(tmpdir(),'lifecare-exports-'));
 await cmd('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
 async function download(label,stem){
  await js('Array.from(document.querySelectorAll("button,a")).find(e=>e.textContent.trim()==='+JSON.stringify(label)+').click()');
  const name=await until(async()=>(await readdir(dir)).find(n=>n.startsWith(stem)&&!n.endsWith('.crdownload')));
  return readFile(path.join(dir,name));
 }
 const payroll=()=>go('/work/payroll','Payroll');
 async function setup(button){
  const f='Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(button)+').form';
  await js('Array.from('+f+'.querySelectorAll("button")).find(b=>b.textContent.includes("Add deduction")).click()');
  await until(()=>js(f+'.querySelectorAll("[name=deductionType]").length===2'));
  await js('(()=>{const form='+f+';for(const [i,[label,amount]] of [["Staff loan",50000],["Pension contribution",40000]].entries()){form.querySelectorAll("[name=deductionType]")[i].value=label;form.querySelectorAll("[name=deductionAmount]")[i].value=amount}})()');
 }
 await size(1440,1000);await login('admin@example.test');await payroll();await setup('Set recurring pay');
 await submit({employee:'demo-6',base:1250000,allowance:150000},'Set recurring pay');await until(()=>js('location.search.includes("saved")'));
 await payroll();await submit({period:'2027-04'},'Generate monthly run');await until(()=>js('location.search.includes("saved")'));
 const row='Array.from(document.querySelectorAll("tbody tr")).find(r=>r.innerText.includes("Sarah")&&r.innerText.includes("2027-04"))';
 const href=await js(row+'.querySelector("a").getAttribute("href")');const id=href.split('/').pop();
 const response=async()=>{const r=await cmd('Runtime.evaluate',{expression:'fetch("/api/statements/'+id+'").then(r=>r.status)',returnByValue:true,awaitPromise:true});return r.result.value};
 await login('sarah@example.test');assert.equal(await response(),404);
 await login('grace@example.test');await payroll();
 const select=await js('Array.from(document.querySelectorAll("select[name=record] option")).find(o=>o.textContent.includes("Sarah")&&o.textContent.includes("2027-04")).value');
 await submit({record:select},'Approve statement');await until(()=>js('location.search.includes("saved")'));
 await payroll();await setup('Prepare payroll');await js('document.querySelector("form input[name=deductionType]").scrollIntoView({block:"center"})');await shot('29-payroll-deductions');
 await login('sarah@example.test');await go(href,'Pay statement');assert(await js('document.body.innerText.includes("UGX 1,310,000")'));
 await shot('30-itemised-statement');const pdf=await download('Download statement PDF','pay-statement-2027-04');for(const s of ['%PDF','Staff loan','Pension contribution','1,310,000','Approved'])assert(pdf.includes(s),s);
 console.log('Sample PDF for visual check: '+path.join(dir,'pay-statement-2027-04-'+id+'.pdf'));
 await login('joel@example.test');assert.equal(await response(),404);
 await go('/planner?day=2027-02-05&view=month','Roster planner');
 const roster=(await download('Download roster CSV','roster-month')).toString();assert(roster.includes('Joel'));assert(!roster.includes('Anna'));
 await login('grace@example.test');await go('/planner?day=2027-02-05&view=week','Roster planner');await shot('31-roster-download');
 const week=(await download('Download roster CSV','roster-week')).toString();assert(week.includes('Joel')&&week.includes('Anna'));
 await go('/roster?day=2027-02-05','Duty roster');assert((await download('Download daily roster CSV','duty-roster')).includes('First punch'));
 await login('joel@example.test');await go('/leave','Leave management');assert((await download('Download record PDF','leave-')).includes('Leave application'));
 await go('/swaps','Shift swaps');assert((await download('Download CSV','shift-swaps')).includes('Joel'));
 await go('/corrections','Punch corrections');assert((await download('Download CSV','punch-corrections')).includes('Joel'));
 await go('/service-desk','Employee service desk');assert((await download('Download CSV','service-desk-mine')).includes('induction'));
 await go('/work/performance','Performance');assert((await download('Download record PDF','appraisal-')).includes('Performance appraisal'));
 console.log('PASS itemised recurring snapshot, approval, totals, draft and cross-employee access, statement PDF, scoped rosters and form exports.');
}
