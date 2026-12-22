// Performance, recruitment, and joining and leaving in the browser, on a disposable demo server.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER||"chrome"});
const errors=[],base="http://127.0.0.1:"+port;let step="sign in",shown;
async function open(email){
  const page=await (await browser.newContext({baseURL:base,viewport:{width:1400,height:900}})).newPage();
  page.setDefaultTimeout(10000);page.on("pageerror",e=>errors.push(e.message));
  const at={page,panel:page.locator(".ws-detail"),button:name=>page.getByRole("button",{name,exact:true}),pick:name=>page.getByRole("combobox",{name,exact:true}),field:name=>page.getByLabel(name,{exact:true}),
    view:name=>page.locator(".ws-filters button").filter({hasText:new RegExp("^"+name+"( · \\d+)?$")}).click(),row:text=>page.locator(".ws-list button").filter({hasText:text}).first().click(),
    more:name=>page.locator(".ws-detail").getByText(name,{exact:true}).click()};
  if(email){
    await page.goto("/signin",{timeout:60000});await page.locator('input[type="email"]').fill(email);await page.locator('input[type="password"]').fill("Lifecare-demo-2026");await at.button("Sign in").click();
    await page.getByRole("heading",{name:"Activities",exact:true}).waitFor();
  }
  return at;
}
const shot=async(p,name)=>{if(process.env.SMOKE_SHOTS)await p.page.screenshot({path:process.env.SMOKE_SHOTS+"/h-"+name+".png",fullPage:true});};
const local=ms=>new Date(Date.now()+10800000+ms).toISOString();
try{
  const admin=await open("daniel@example.test"),hr=await open("grace@example.test");
  shown=admin;
  const who=async p=>(await p.page.locator(".lc-profile").getAttribute("aria-label")).replace("Signed in as ","");
  const adminName=await who(admin),hrName=await who(hr);

  step="cycle and goal";
  await admin.page.goto("/p/performance");await admin.view("Cycles");await admin.button("New cycle").click();
  await admin.field("Name").fill("Appraisal test");await shot(admin,"cycle");await admin.button("Save cycle").click();
  await admin.panel.getByRole("heading",{name:"Appraisal test"}).waitFor();
  await admin.view("Goals");await admin.button("New goal").click();
  await admin.pick("For").selectOption({label:hrName});await admin.field("Title").fill("Fill every post");await admin.pick("Type").selectOption("OKR");
  await admin.field("Key result 1").fill("Posts filled");await admin.field("To").last().fill("4");await admin.button("Save goal").click();
  await admin.panel.getByRole("heading",{name:"Fill every post"}).waitFor();
  await admin.view("Cycles");await admin.row("Appraisal test");await admin.button("Start reviews").click();
  await admin.panel.getByRole("table",{name:"Progress"}).waitFor();

  step="progress and self assessment";shown=hr;
  await hr.page.goto("/p/performance");await hr.view("Goals");await hr.row("Fill every post");
  await hr.page.getByLabel("Posts filled now").fill("2");await hr.field("What changed").fill("Two started");await hr.button("Record progress").click();
  await hr.panel.getByText("50% achieved").waitFor();
  await hr.view("To do");await hr.row("My review");
  for(const s of await hr.panel.locator("form select").all())await s.selectOption("4");
  await hr.field("Comment").fill("A steady year");await hr.button("Submit").click();
  await hr.panel.getByText("Your manager is reviewing.").waitFor();

  step="assessment";shown=admin;
  await admin.page.goto("/p/performance");await admin.view("Reviews");await admin.row(hrName);
  for(const s of await admin.panel.locator("form select").all())await s.selectOption("3");
  await admin.field("Comment").fill("Good work");await admin.button("Submit").click();
  await admin.panel.getByText(/^Rating 3 of 5/).waitFor();
  await admin.panel.getByText("Someone else in HR checks the review you scored.").waitFor();await shot(admin,"review");
  await admin.view("Scorecard");await admin.page.getByRole("table",{name:"Scorecard"}).getByText(hrName).waitFor();await shot(admin,"scorecard");
  // The employee must not see the score yet, even as HR.
  await hr.page.reload();await hr.view("Reviews");await hr.row("My review");await hr.panel.getByText("HR is checking the review.").waitFor();
  assert.equal(await hr.panel.getByText(/Rating/).count(),0);

  step="vacancy";shown=hr;
  await hr.page.goto("/p/recruitment");await hr.button("New vacancy").click();
  await hr.field("Job title").fill("Theatre nurse");await hr.field("The job").fill("Work in the operating theatre.");await hr.field("Requirements").fill("Diploma in nursing");
  await hr.field("Closes on").fill(local(14*864e5).slice(0,10));await hr.button("Save vacancy").click();
  const guest=await open();shown=guest;
  await guest.page.goto("/careers/lifecare");await guest.page.getByText("There are no open vacancies at the moment.").waitFor();
  assert.equal((await guest.page.goto("/careers/unknown")).status(),404);
  shown=hr;await hr.page.getByRole("checkbox",{name:/Show on the public careers page/}).check();await hr.button("Open vacancy").click();
  await hr.panel.getByText(/^Public at/).waitFor();await shot(hr,"vacancy");

  step="public application";shown=guest;
  await guest.page.goto("/careers/lifecare");await guest.page.getByText("Apply for this job").click();
  for(const [name,value] of [["Full name","Ruth Okello"],["Email","ruth@example.test"],["Phone","0700 000000"],["Why you want this job","Five years in theatre"]])await guest.field(name).fill(value);
  await guest.page.getByLabel(/^CV/).setInputFiles({name:"cv.exe.pdf",mimeType:"application/pdf",buffer:Buffer.from("MZ not a pdf")});
  await guest.page.getByRole("checkbox").check();await guest.button("Send application").click();await guest.page.getByText("Send your CV as a PDF or Word (.docx) file.").waitFor();
  await guest.page.getByLabel(/^CV/).setInputFiles({name:"cv.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\n%%EOF")});
  await shot(guest,"careers");await guest.button("Send application").click();await guest.page.getByText(/was received/).waitFor();
  // Too much data is refused even when the sender does not say how much is coming.
  const flood=await fetch(base+"/api/careers",{method:"POST",duplex:"half",headers:{"content-type":"multipart/form-data; boundary=x"},body:new ReadableStream({start(c){for(let i=0;i<8;i++)c.enqueue(new Uint8Array(1048576));c.close();}})}).then(r=>r.status,()=>413);
  assert.equal(flood,413);
  for(const width of [390,320]){await guest.page.setViewportSize({width,height:820});assert(await guest.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}

  step="interview";shown=hr;
  await hr.page.goto("/p/recruitment");await hr.view("Applications");await hr.row("Ruth Okello");await hr.panel.getByText("cv.pdf").waitFor();
  await hr.more("Plan an interview");await hr.field("Date and time").fill(local(-3600000).slice(0,16));await hr.field("Place or call link").fill("Board room");await hr.panel.getByLabel("Interviewers").selectOption([{label:hrName}]);await hr.button("Plan interview").click();
  await hr.pick("Score").selectOption("5");await hr.field("What you base it on").fill("Clear answers");await hr.button("Save score").click();
  await hr.more("Make an offer");await hr.field("First day").fill(local(0).slice(0,10));await hr.button("Save offer").click();
  await hr.panel.getByText("Someone else in HR confirms the offer you made.").waitFor();await shot(hr,"application");
  shown=admin;await admin.page.goto("/p/recruitment");await admin.view("Applications");await admin.row("Ruth Okello");await admin.button("Confirm and hire").click();
  await admin.panel.getByText("Hired",{exact:true}).waitFor();

  step="induction";
  await admin.page.goto("/p/lifecycle");await admin.view("Joining");await admin.row("Ruth Okello");
  await admin.panel.getByRole("checkbox").first().click();await admin.panel.getByRole("heading",{name:/Checklist · 1 of/}).waitFor();await shot(admin,"induction");

  step="resignation";
  const leaver=await open("joel@example.test");shown=leaver;
  await leaver.page.goto("/p/lifecycle");
  await leaver.button("Resign").click();
  await leaver.panel.getByLabel("Last working day").fill(local(0).slice(0,10));await leaver.panel.getByLabel("Letter").fill("I am moving to another town.");await leaver.button("Send resignation").click();
  await leaver.panel.getByText("Requested",{exact:true}).waitFor();
  const name=await who(leaver);
  shown=admin;await admin.page.reload();await admin.view("Leaving");await admin.row(name);await admin.button("Accept resignation").click();
  await admin.panel.getByRole("heading",{name:/Checklist · 0 of 6/}).waitFor();
  assert(await admin.button("Finish and end employment").isDisabled());
  for(let i=0;i<6;i++){await admin.panel.getByRole("checkbox").nth(i).click();await admin.panel.getByRole("heading",{name:"Checklist · "+(i+1)+" of 6"}).waitFor();}
  await shot(admin,"leaving");await admin.button("Finish and end employment").click();await admin.panel.getByText("Finished",{exact:true}).waitFor();

  step="reports";
  await admin.page.goto("/p/reports");
  const given=await admin.page.evaluate(async()=>{const r=await fetch("/api/time",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"Allocation",year:String(new Date().getFullYear()),label:"Annual",units:21,employee:"all",note:"Yearly leave"})});return r.status;});
  assert.equal(given,200);
  // Joel has left, so another request keeps the approvals list from being empty.
  await hr.page.goto("/p/lifecycle");await hr.button("Start").click();await hr.more("Send my own resignation");
  await hr.panel.getByLabel("Last working day").fill(local(0).slice(0,10));await hr.panel.getByLabel("Letter").fill("A new post.");await hr.button("Send resignation").click();await hr.panel.getByText("Requested",{exact:true}).waitFor();
  for(const id of ["leave-balances","pending-approvals"]){
    const r=await admin.page.evaluate(async id=>{const d=new Date().toISOString().slice(0,10),r=await fetch("/api/reports?report="+id+"&from="+d+"&to="+d);return {status:r.status,body:await r.json()};},id);
    assert.equal(r.status,200);assert(r.body.rows.length,id+" is empty");
  }
  assert.deepEqual(errors,[]);
  console.log("Passed goals, reviews, a hidden result, a public application with a CV, interview, hire by a second person, induction, resignation and HR reports.");
}catch(e){
  if(shown&&process.env.SMOKE_SHOTS)await shown.page.screenshot({path:process.env.SMOKE_SHOTS+"/h-failed.png",fullPage:true}).catch(()=>{});
  console.error("Failed at "+step+": "+e.message+"\n"+errors.join("\n"));process.exitCode=1;
}finally{await browser.close();}
