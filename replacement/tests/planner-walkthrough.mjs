import {approveRoster} from './approval-walkthrough.mjs';
import assert from 'node:assert/strict';
export async function verifyPlanner({go,login,js,submit,shot,size,until}){
  const month='/planner?day=2027-02-01&view=month';
  const chips=()=>js('Array.from(document.querySelectorAll(".planner-day")).flatMap(d=>Array.from(d.querySelectorAll(".planner-shift")).map(s=>({day:d.firstElementChild.textContent,text:s.innerText,url:s.getAttribute("href")})))');
  const waitStatus=text=>until(()=>js('document.querySelector("[role=status]")?.textContent.includes('+JSON.stringify(text)+')'));
  const pattern=async(days,employees)=>{
    for(const [key,values] of Object.entries({weekday:days,employee:employees})){
      await js('document.querySelectorAll("input[name='+key+']").forEach(e=>e.checked='+JSON.stringify(values)+'.includes(e.value))');
    }
  };
  await size(1440,1000);await login('ruth@example.test');await go(month,'Roster planner');
  await pattern(['1','3','5'],['demo-5','demo-8']);await submit({arrival:'07:00',departure:'15:00',grace:'5'},'Create shifts');
  await waitStatus('Saved');assert.equal((await chips()).length,24);
  await go(month,'Roster planner');await pattern(['2','3'],['demo-5']);await submit({},'Create shifts');
  await waitStatus('Overlapping');assert.equal((await chips()).length,24);
  async function openShift(day){
    const shift=(await chips()).find(s=>s.day===day&&s.text.includes('Joel'));
    await go(shift.url,'Roster planner');await until(()=>js('!!document.querySelector("#edit")'));
  }
  await openShift('5');await submit({arrival:'20:00',departure:'06:00',scope:'one'},'Save changes');await waitStatus('Saved');
  await openShift('3');await shot('21-edit-recurring-shift');
  await submit({arrival:'08:30',departure:'16:30',scope:'following'},'Save changes');await waitStatus('Saved');
  const shifts=await chips();assert.equal(shifts.filter(s=>s.text.includes('Anna')&&s.text.includes('07:00')).length,12);
  assert.equal(shifts.filter(s=>s.text.includes('Joel')&&s.text.includes('08:30')).length,10);
  assert(shifts.some(s=>s.day==='5'&&s.text.includes('20:00–06:00 +1')));
  await go(month,'Roster planner');await shot('20-month-planner');
  await go('/planner?day=2027-02-02&view=week','Roster planner');assert.equal((await chips()).length,6);await shot('19-week-planner');
  await login('joel@example.test');await go(month,'Roster planner');assert.equal((await chips()).length,0);
  await login('ruth@example.test');await go('/planner?day=2027-02-02&view=week','Roster planner');
  await approveRoster({go,login,js,submit,until},'2027-02-02','week');
  await login('joel@example.test');await go(month,'Roster planner');assert.equal((await chips()).length,3);
  await login('ruth@example.test');await go(month,'Roster planner');await approveRoster({go,login,js,submit,until},'2027-02-01','month');await login('ruth@example.test');await go(month,'Roster planner');
  assert(await js('document.body.innerText.includes("24 published · 0 draft")'));await shot('22-roster-publication');
  await go('/roster?day=2027-02-03','Duty roster');assert(await js('document.querySelector("tbody").innerText.includes("08:30")'));
  await login('joel@example.test');await go(month,'Roster planner');assert.equal((await chips()).length,12);assert(!(await js('!!document.querySelector("#pattern")')));
  console.log('PASS week/month scheduling, multi-employee recurrence, atomic conflict rollback, individual and following edits, overnight exception, daily roster and staff visibility');
}
