import assert from 'node:assert/strict';
const review='/roster-approvals';
const head='ruth@example.test',charge='grace@example.test';
export async function sendRoster({go,submit,until,js},day,view){
 await go('/planner?day='+day+'&view='+view,'Roster planner');
 await submit({},'Submit '+view+' roster');
 await until(()=>js('location.pathname==="/roster-approvals" && document.body.innerText.includes("Nursing · Submitted")'));
}
export async function approveRoster(ctx,day,view){
 await sendRoster(ctx,day,view);
 await ctx.login(charge);await ctx.go(review,'Roster approvals');
 await ctx.submit({comments:'Coverage reviewed.'},'Approve and publish');
 await ctx.until(()=>ctx.js('!Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="Approve and publish")'));
}
export async function verifyApproval(ctx){
 const {go,login,js,submit,shot,size,until}=ctx;
 const day='2027-06-16',planner='/planner?view=day&day='+day;
 const text=t=>js('document.querySelector("main").innerText.includes('+JSON.stringify(t)+')');
 await size(1440,1000);await login(head);await go('/roster?day='+day,'Duty roster');
 assert.equal(await js('Array.from(document.querySelectorAll("select[name=employee] option")).some(o=>o.value==="demo-6")'),false);
 await js('document.querySelector("select[name=employee]").add(new Option("Diagnostics employee","demo-6"))');
 await submit({employee:'demo-6',start:day+'T08:00',end:day+'T16:00',grace:5},'Save draft shift');await until(()=>text('Choose an active employee in your department and branch.'));
 await submit({employee:'demo-5',start:day+'T08:00',end:day+'T16:00',grace:5},'Save draft shift');await until(()=>text('Saved.'));
 await go(planner,'Roster planner');await shot('33-department-draft');await sendRoster(ctx,day,'day');
 await login('daniel@example.test');await go(review,'Roster approvals');assert.equal(await text('Approve and publish'),false);
 await login('peter@example.test');await go(review,'Roster approvals');assert.equal(await text('Nursing · Submitted'),false);
 await login('joel@example.test');await go(planner,'Roster planner');assert.equal(await js('document.querySelectorAll(".planner-shift").length'),0);
 await login(charge);await go(review,'Roster approvals');await shot('34-incharge-review');
 await submit({comments:''},'Return for revision');await until(()=>text('Enter a comment'));
 await submit({comments:'Please extend evening cover until 18:00.'},'Return for revision');await until(()=>text('Nursing · Returned'));
 await login(head);await go(review,'Roster approvals');await until(()=>text('Please extend evening cover'));await shot('35-returned-roster');
 await go(planner,'Roster planner');const url=await js('document.querySelector(".planner-shift").getAttribute("href")');await go(url,'Roster planner');
 await submit({departure:'18:00',scope:'one'},'Save changes');await until(()=>text('Saved.'));
 await approveRoster(ctx,day,'day');await shot('36-approved-roster');
 await login('joel@example.test');await go(planner,'Roster planner');await until(()=>text('08:00–18:00'));
 await go('/work/inbox','Notifications');await until(()=>text('Roster published'));
 await login(head);await go(planner,'Roster planner');await go(await js('document.querySelector(".planner-shift").getAttribute("href")'),'Roster planner');
 await submit({arrival:'07:30',scope:'one'},'Save changes');await until(()=>text('Saved.'));
 await sendRoster(ctx,day,'day');
 await login('joel@example.test');await go(planner,'Roster planner');await until(()=>text('08:00–18:00'));assert.equal(await text('07:30–18:00'),false);
 await login(charge);await go(review,'Roster approvals');await submit({comments:'Earlier start confirmed.'},'Approve and publish');await until(()=>text('Earlier start confirmed.'));
 await login('joel@example.test');await go(planner,'Roster planner');await until(()=>text('07:30–18:00'));await go('/work/inbox','Notifications');await until(()=>text('Shift changed from'));
 console.log('PASS department scope, single approver, private draft, required return comment, revision, approval, publication and employee notice.');
}
