import {approveRoster} from './approval-walkthrough.mjs';
import assert from 'node:assert/strict';
export async function verifySwaps({go,login,js,submit,shot,until}){
 const page=()=>go('/swaps','Shift swaps'),inbox=()=>go('/work/inbox','Notifications');
 const hr=()=>login('grace@example.test'),staff=()=>login('joel@example.test');
 const has=text=>js('document.body.innerText.includes('+JSON.stringify(text)+')');
 const status=text=>until(()=>has(text));
 const month='/planner?day=2027-02-01&view=month';
 async function edit(day,time){
   await login('ruth@example.test');await go(month,'Roster planner');
   const href=await js('Array.from(document.querySelectorAll(".planner-day")).find(d=>d.firstElementChild.textContent==='+JSON.stringify(day)+').querySelector(".planner-shift:last-child").getAttribute("href")');
   await go(href,'Roster planner');await submit({arrival:time,scope:'one'},'Save changes');await status('Saved.');await approveRoster({go,login,js,submit,until},'2027-02-'+day.padStart(2,'0'),'day');
 }
 async function request(day,why){
   await page();
   const values=await js('Object.fromEntries(["offered","wanted"].map(k=>[k,Array.from(document.querySelector("select[name="+k+"]").options).find(o=>o.text.includes('+JSON.stringify(day+" Feb 2027")+')).value]))');
   await submit({...values,reason:why},'Request swap');await status(why);
 }
 await hr();await edit('3','09:00');await staff();await inbox();await status('Roster published');assert(await has('Roster published'));
 await request('05','Please exchange my night shift for the morning shift.');
 await hr();await page();await shot('23-swap-review');await submit({note:'Ward coverage confirmed for both employees.'},'Approve swap');await status('Approved by Grace Amani');
 await staff();await inbox();await status('Shift swap approved');await shot('24-roster-notifications');
 await go('/roster?day=2027-02-05','Duty roster');assert(await js('document.querySelector("tbody").innerText.includes("07:00")'));
 await login('anna@example.test');await inbox();await status('Shift swap approved');await go('/roster?day=2027-02-05','Duty roster');assert(await js('document.querySelector("tbody").innerText.includes("20:00")'));
 await staff();await request('10','Please exchange my midweek duty.');
 await hr();await edit('10','09:15');await page();await submit({note:'Checking requested exchange.'},'Approve swap');await status('A shift has changed');
 await submit({note:'Roster changed since submission. Please request the revised times.'},'Reject swap');await status('Rejected by Grace Amani');
 await staff();await page();await status('Rejected by Grace Amani');assert(await has('Approved by Grace Amani'));await shot('25-swap-history');
 await login('isaac@example.test');await page();assert.equal(await has('Ward coverage confirmed'),false);
 await hr();await go('/work/audit','Activity log');for(const action of ['Shift swap requested','Shift swap approved','Shift swap rejected','Roster approved'])assert(await has(action),action);
 console.log('PASS publication notices, published edits, swap approval and reassignment, both notifications, stale approval protection, rejection, privacy and audit trail.');
}
