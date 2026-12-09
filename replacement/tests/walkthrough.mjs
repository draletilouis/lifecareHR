import {verifyOperations} from "./operations-walkthrough.mjs";
import {verifyRoster} from "./roster-walkthrough.mjs";
import {verifyPlanner} from "./planner-walkthrough.mjs";
import {verifySwaps} from "./swaps-walkthrough.mjs";
import {verifyDownloads} from "./payroll-downloads.mjs";
import {approveRoster,verifyApproval} from "./approval-walkthrough.mjs";
import {verifyDesk} from "./desk-walkthrough.mjs";
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
const dir=await mkdtemp(path.join(tmpdir(),'lifecare-preview-'));
const out=path.resolve('../screenshots');await mkdir(out,{recursive:true});
const deviceSecret=randomBytes(32).toString('hex');const password=randomBytes(20).toString('hex');
const base='http://127.0.0.1:3498';
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3498'],{windowsHide:true,stdio:'inherit',env:{...process.env,ATTENDANCE_DEVICE_BRANCH:'arua',ATTENDANCE_DEVICE_SECRET:deviceSecret,DOCUMENT_KEY:randomBytes(32).toString('hex'),DATABASE_URL:'',DATA_DIR:dir,STORAGE_DIR:path.join(dir,'documents'),DEMO_MODE:'true',SEED_ADMIN_EMAIL:'admin@example.test',SEED_PASSWORD:password}});
const edge=spawn(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking','--remote-debugging-port=9498','--user-data-dir='+path.join(dir,'browser'),'about:blank'],{windowsHide:true,stdio:'ignore'});
async function until(fn){let last;for(let i=0;i<150;i++){try{const value=await fn();if(value)return value}catch(e){last=e}await sleep(250)}throw Error('Wait timed out: '+(last?.message||fn))}
try{
 await until(async()=> (await fetch(base+'/login')).ok);
 const tab=await until(async()=>(await(await fetch('http://127.0.0.1:9498/json/list')).json()).find(x=>x.type==='page'));
 const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail});
 let seq=0;const pending=new Map();ws.onmessage=({data})=>{const r=JSON.parse(data);if(pending.has(r.id)){const [ok,fail]=pending.get(r.id);pending.delete(r.id);r.error?fail(Error(r.error.message)):ok(r.result)}};
 const cmd=(method,params={})=>new Promise((ok,fail)=>{const id=++seq;pending.set(id,[ok,fail]);ws.send(JSON.stringify({id,method,params}))});
 const js=async(expression)=>{const r=await cmd('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value};
 const go=async(route,heading)=>{await cmd('Page.navigate',{url:base+route});await until(()=>js('document.querySelector("h1")?.innerText.includes('+JSON.stringify(heading)+')'))};
 const size=(width,height)=>cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
 const shot=async(name)=>{await sleep(350);const {data}=await cmd('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,name+'.png'),Buffer.from(data,'base64'))};
 async function submit(fields,button){await js('(()=>{const b=Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(button)+');const f=b.form;for(const [k,v] of Object.entries('+JSON.stringify(fields)+'))f.elements[k].value=v;f.requestSubmit(b)})()')}
 async function login(email){await cmd('Network.clearBrowserCookies');await go('/login','Sign in');await submit({email,password},'Sign in');await until(()=>js('document.querySelector("h1")?.innerText.includes("Welcome")'))}
 const approvalContext={go,login,js,submit,shot,size,until};
 await verifyApproval(approvalContext);
 await size(1360,900);await login('admin@example.test');await shot('01-overview');
 await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Collapse sidebar").click()');
 await until(()=>js('document.querySelector(".side.desktop").classList.contains("compact")'));
 await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Expand sidebar").click()');
 await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Use dark theme").click()');
 await until(()=>js('document.documentElement.classList.contains("dark")'));
 await go('/staff','Staff directory');await until(()=>js('document.documentElement.classList.contains("dark")'));
 await shot('14-dark-directory');
 await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Use light theme").click()');
 await size(390,844);await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Open navigation").click()');
 await until(()=>js('document.querySelector("dialog").open'));
 await shot('15-mobile-navigation');
 await js('Array.from(document.querySelectorAll("button")).find(b=>b.ariaLabel==="Close navigation").click()');
 await until(()=>js('!document.querySelector("dialog").open'));
 await size(1360,900);await go('/staff','Staff directory');await shot('02-directory');
 await go('/staff/demo-5','Joel');await submit({year:2027,type:'ANNUAL',days:12},'Set allowance');await until(()=>js('location.search.includes("saved")'));
 await go('/documents','Documents');
 await js('(()=>{const dt=new DataTransfer();dt.items.add(new File(["%PDF-1.4 sample"],"sample.pdf",{type:"application/pdf"}));document.querySelector("input[type=file]").files=dt.files})()');
 await submit({title:'Sample nursing contract',type:'CONTRACT',staffId:'demo-5'},'Upload');
 await until(()=>js('Array.from(document.links).some(a=>a.pathname.startsWith("/api/documents/"))'));
 const doc=await js('Array.from(document.links).find(a=>a.pathname.startsWith("/api/documents/")).pathname');
 const downloaded=await cmd('Runtime.evaluate',{expression:'fetch('+JSON.stringify(doc)+').then(r=>r.text())',returnByValue:true,awaitPromise:true});
 if(downloaded.result.value!=='%PDF-1.4 sample')throw Error('Document download mismatch');
 const {readdir,readFile}=await import('node:fs/promises');const files=await readdir(path.join(dir,'documents'));
 if(files.length!==1||!files[0].endsWith('.enc')||(await readFile(path.join(dir,'documents',files[0]))).includes(Buffer.from('%PDF')))throw Error('Expected encrypted storage');
 await login('isaac@example.test');await cmd('Page.navigate',{url:base+doc});await until(()=>js('document.body.innerText.includes("Document unavailable")'));
 const overnightRoster='/roster?day=2027-01-10';
 const overnight={employee:'demo-5',start:'2027-01-10T22:00',end:'2027-01-11T06:00',grace:0};
 await login('ruth@example.test');await go(overnightRoster,'Duty roster');await submit(overnight,'Save draft shift');await until(()=>js('location.search.includes("Saved")'));await approveRoster(approvalContext,'2027-01-10','day');await go(overnightRoster,'Duty roster');
 await until(()=>js('document.querySelector("tbody")?.innerText.includes("Joel")'));
 await login('joel@example.test');await go('/leave','Leave management');await submit({type:'ANNUAL',start:'2027-01-11',end:'2027-01-12',reason:'Sample annual leave'},'Submit request');
 await until(()=>js('document.body.innerText.includes("PENDING")'));
 await login('ruth@example.test');await go('/leave','Leave management');await submit({},'Recommend');await until(()=>js('!Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="Recommend")'));
 await login('grace@example.test');await go(overnightRoster,'Duty roster');await until(()=>js('document.querySelector("tbody")?.innerText.includes("Joel")'));
 await go('/leave','Leave management');await until(()=>js('document.body.innerText.includes("MANAGER_APPROVED")'));await shot('03-approval');await submit({},'Approve');await until(()=>js('!Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="Approve")'));
 await go(overnightRoster,'Duty roster');await until(()=>js('document.body.innerText.includes("No shifts scheduled")'));
 await login('ruth@example.test');await go(overnightRoster,'Duty roster');await submit(overnight,'Save draft shift');await until(()=>js('document.body.innerText.includes("overlaps approved leave")'));
 await login('grace@example.test');await go('/work/inbox','Notifications');await until(()=>js('document.body.innerText.includes("Cover needed for Joel")'));
 await login('joel@example.test');await go('/leave','Leave management');await until(()=>js('document.body.innerText.includes("APPROVED")'));
 await size(390,844);await shot('04-mobile-leave');console.log('PASS: employee request, manager recommendation, HR approval and employee history. Four screenshots saved.');
 await verifyOperations({base,deviceSecret,go,login,js,submit,shot,size,until,cmd});
 await verifyRoster({go,login,js,submit,shot,size,until});
 await verifyPlanner({go,login,js,submit,shot,size,until});
 await verifySwaps({go,login,js,submit,shot,size,until});
 await login('ruth@example.test');await go('/planner?day=2027-01-10&view=month','Roster planner');
 await js('document.querySelectorAll("input[name=employee]").forEach(e=>e.checked=e.value==="demo-5");document.querySelectorAll("input[name=weekday]").forEach(e=>e.checked=true)');
 await submit({from:'2027-01-09',through:'2027-01-12'},'Create shifts');
 await until(()=>js('document.body.innerText.includes("overlaps approved leave")'));
 if(await js('document.querySelectorAll(".planner-shift").length'))throw Error('Conflicting recurring batch left partial shifts');
 await go('/roster?day=2027-01-11','Duty roster');
 await submit({employee:'demo-8',start:'2027-01-11T08:00',end:'2027-01-11T16:00',grace:0},'Save draft shift');await until(()=>js('location.search.includes("Saved")'));await approveRoster(approvalContext,'2027-01-11','day');await go('/roster?day=2027-01-11','Duty roster');
 await until(()=>js('document.querySelector("tbody")?.innerText.includes("Anna")'));
 await login('joel@example.test');await go('/swaps','Shift swaps');
 const wanted=await js('Array.from(document.querySelector("select[name=wanted]").options).find(o=>o.text.includes("11 Jan 2027")).value');
 await submit({wanted,reason:'Request the January day shift.'},'Request swap');
 await until(()=>js('document.body.innerText.includes("swap overlaps approved leave")'));
 console.log('PASS manager recommendation retains duty, final approval releases overnight duty, coverage notice, single assignment, recurring rollback and swap leave guard.');
 await verifyDesk({go,login,js,submit,shot,size,until});
 await verifyDownloads({go,login,js,submit,shot,size,until,cmd});
 ws.close();
}finally{edge.kill();server.kill()}






