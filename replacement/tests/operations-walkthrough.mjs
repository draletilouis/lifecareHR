import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
export async function verifyOperations({base,deviceSecret,go,login,js,submit,shot,size,until,cmd}){
 const open=(module,title)=>go('/work/'+module,title);
 const contains=text=>js('document.body.innerText.includes('+JSON.stringify(text)+')');
 async function save(route,title,fields,button,expected){
   await open(route,title);await submit(fields,button);
   await until(()=>js('location.search.includes("result=")'));
   assert.equal(await js('location.search'),'?result=saved',button);
   if(expected)await until(()=>contains(expected));
   console.log('PASS',button);
 }
 await size(1360,960);await login('admin@example.test');
 await save('payroll','Payroll',{employee:'demo-5',period:'2027-01',base:1200000,allowance:150000,deductionType:'Loan repayment',deductionAmount:90000},'Prepare payroll','1260000');
 await open('payroll','Payroll');await submit({},'Approve statement');await until(()=>js('location.search.includes("invalid")'));
 await login('grace@example.test');await save('payroll','Payroll',{},'Approve statement','Approved');await shot('05-payroll');
 await save('payroll','Payroll',{employee:'demo-5',base:1200000,allowance:150000,deductionType:'Loan repayment',deductionAmount:90000},'Set recurring pay');
 await save('payroll','Payroll',{period:'2027-02'},'Generate monthly run','2027-02');
 await save('attendance','Attendance',{},'Clock in',undefined);await save('attendance','Attendance',{},'Clock out','Grace');await shot('06-attendance');
 const deviceEvent={employee:'demo-5',event:randomUUID(),direction:'in',timestamp:new Date().toISOString()};
 async function post(event,sign=true){const body=JSON.stringify(event);return (await fetch(base+'/api/attendance/device',{method:'POST',body,headers:{'x-reader-signature':sign?createHmac('sha256',deviceSecret).update(body).digest('hex'):'invalid'}})).status}
 assert.equal(await post(deviceEvent,false),401);assert.equal(await post(deviceEvent),200);assert.equal(await post(deviceEvent),200);
 assert.equal(await post({...deviceEvent,event:randomUUID(),direction:'out',timestamp:new Date().toISOString()}),200);
 await save('performance','Performance',{employee:'demo-5',goal:'Complete clinical training',framework:'KPI',target:4,due:'2027-02-01'},'Assign goal','Complete clinical training');
 await save('performance','Performance',{actual:4,feedback:'All four modules completed'},'Complete appraisal','All four modules completed');await shot('07-performance');
 await save('recruitment','Recruitment',{title:'Registered nurse',branch:'arua'},'Open vacancy','Registered nurse');
 await go('/careers','Current vacancies');await submit({name:'Public Demo',email:'public@example.test'},'Apply for this position');await until(()=>contains('Application received.'));
 await save('recruitment','Recruitment',{name:'Amina Demo',email:'amina@example.test'},'Record application','Applied');
 await save('recruitment','Recruitment',{due:'2027-01-14'},'Schedule interview','Interview');
 await save('recruitment','Recruitment',{},'Record hire','Hired');await shot('08-recruitment');
 await save('lifecycle','Employee lifecycle',{employee:'demo-5',kind:'Onboarding',title:'Read clinical induction policy',due:'2027-01-15'},'Assign task','Read clinical induction policy');
 await login('joel@example.test');await save('lifecycle','Employee lifecycle',{},'Complete task','Complete');
 await save('lifecycle','Employee lifecycle',{title:'Sample notice',due:'2027-02-10'},'Submit resignation','Sample notice');await shot('09-lifecycle');
 await open('payroll','Payroll');assert(await contains('1260000'));
 await open('inbox','Notifications');assert(await contains('Your payroll statement is approved.'));
 await login('admin@example.test');await save('organisation','Companies & branches',{company:'Demo Health Group',branchName:'East Clinic'},'Add branch','East Clinic');
 await open('organisation','Companies & branches');const branch=await js('Array.from(document.querySelectorAll("option")).find(o=>o.textContent.includes("East Clinic")).value');
 await save('organisation','Companies & branches',{employee:'demo-9',branch},'Assign branch','East Clinic');await shot('10-branches');
 await save('leave-policy','Leave policies',{type:'Study',route:'HR only'},'Save leave policy','STUDY');
 await login('joel@example.test');await go('/leave','Leave management');await submit({type:'STUDY',start:'2027-03-01',end:'2027-03-01',reason:'Training'},'Submit request');await until(()=>js('Array.from(document.querySelectorAll("section p,.card p")).some(p=>p.textContent.includes("STUDY")&&p.textContent.includes("PENDING"))'));
 await login('grace@example.test');await go('/leave','Leave management');await submit({},'Approve');await until(()=>js('!Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="Approve")'));
 await open('reports','Reports');await shot('11-reports');
 async function report(name){const result=await cmd('Runtime.evaluate',{expression:'fetch("/api/reports/'+name+'").then(async r=>({status:r.status,body:await r.text()}))',returnByValue:true,awaitPromise:true});return result.result.value}
 assert((await report('payroll')).body.includes('1260000'));
 for(const name of ['attendance','performance','lifecycle','organisation','recruitment'])assert.equal((await report(name)).status,200);
 await open('audit','Activity log');assert(await contains('approve-pay'));await shot('12-audit');
 await login('joel@example.test');assert.equal((await report('payroll')).status,403);
 await open('inbox','Notifications');await size(390,844);await shot('13-mobile-inbox');
}
