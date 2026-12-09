import {approveRoster} from './approval-walkthrough.mjs';
import assert from 'node:assert/strict';

export async function verifyRoster({go,login,js,submit,shot,size,until}) {
  const day = new Date(Date.now()-14*86400000).toISOString().slice(0,10);
  const start = day+'T08:00', end = day+'T16:00';
  const roster = () => go('/roster?day='+day,'Duty roster');
  const corrections = () => go('/corrections','Punch corrections');
  const has = text => js('document.querySelector("main.wrap").innerText.includes('+JSON.stringify(text)+')');
  const row = (name,status) => js('Array.from(document.querySelectorAll("tbody tr")).some(r=>r.innerText.includes('+JSON.stringify(name)+') && r.cells[4]?.innerText==='+JSON.stringify(status)+')');
  await size(1420,1000);
  await login('ruth@example.test');
  await roster();
  for(const [employee,name] of [['demo-5','Joel'],['demo-8','Anna']]){
    await roster();await submit({employee,start,end,grace:5},'Save draft shift');
    await until(()=>has('Saved.'));
  }
  await approveRoster({go,login,js,submit,until},day,'day');
  await login('joel@example.test');
  await roster();
  assert.equal(await has('Anna Lema'),false);
  assert.equal(await has('Schedule shift'),false);
  await corrections();
  await submit({start:day+'T08:14',end,reason:'Missed both punches during ward handover.'},'Request correction');
  await until(()=>has('Joel Tako · Pending'));
  await login('grace@example.test');
  await roster();
  assert.equal(await row('Joel','Absent'),true);
  await corrections();
  await shot('17-punch-review');
  await submit({note:'Confirmed arrival and departure with the ward supervisor.'},'Approve correction');
  await until(()=>has('Approved by Grace Amani'));
  await roster();
  await until(()=>row('Joel','Late'));
  assert.equal(await row('Anna','Absent'),true);
  await shot('16-duty-roster');
  await login('joel@example.test');
  await corrections();
  const punch=await js('Array.from(document.querySelector("select[name=punch]").options).find(o=>o.text.includes("08:14")).value');
  await submit({punch,start,end,reason:'Please review my arrival time again.'},'Request correction');
  await until(()=>has('Joel Tako · Pending'));
  await login('grace@example.test');
  await corrections();
  await submit({note:'Supervisor confirmed the original 08:14 arrival.'},'Reject correction');
  await until(()=>has('Rejected by Grace Amani'));
  await login('joel@example.test');
  await corrections();
  assert.equal(await has('Approved by Grace Amani'),true);
  await until(()=>has('Rejected by Grace Amani'));
  await shot('18-punch-history');
  await roster();
  assert.equal(await row('Joel','Late'),true);
  await login('grace@example.test');
  await go('/work/audit','Activity log');
  for(const event of ['Duty scheduled','Punch correction requested','Punch correction approved','Punch correction rejected']){
    assert.equal(await has(event),true,event);
  }
  console.log('Roster, staff visibility, missed punch approval, rejection and decision history passed.');
}
