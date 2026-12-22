// Release G in the browser, on a disposable demo server: link two organisations, sell in the linked shop,
// move stock between them, end the link and see everything disappear. Then the platform console and public registration.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER||"chrome"});
const errors=[],password="Lifecare-demo-2026";
async function open(base){
  const page=await (await browser.newContext({baseURL:base,viewport:{width:1400,height:900}})).newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror",e=>errors.push(e.message));
  const button=name=>page.getByRole("button",{name,exact:true}),pick=name=>page.getByRole("combobox",{name,exact:true}),field=name=>page.getByLabel(name,{exact:true});
  const view=name=>page.locator(".ws-filters button").filter({hasText:new RegExp("^"+name+"( · \\d+)?$")}).click();
  const post=(url,body)=>page.evaluate(async([url,body])=>{const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});return {status:r.status,body:await r.json()};},[url,body]);
  const get=url=>page.evaluate(async url=>{const r=await fetch(url);return {status:r.status,body:await r.json()};},url);
  const signIn=async email=>{
    await page.goto("/signin",{timeout:60000});
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await button("Sign in").click();
    await page.getByRole("heading",{name:"Activities",exact:true}).waitFor();
  };
  return {page,button,pick,field,view,post,get,signIn};
}
let step="sign in",shown;
const shot=async(p,name)=>{if(process.env.SMOKE_SHOTS)await p.page.screenshot({path:process.env.SMOKE_SHOTS+"/g-"+name+".png",fullPage:true});};
try{
  const care=await open("http://127.0.0.1:"+port),nile=await open("http://nile.localhost:"+port);
  await care.signIn("daniel@example.test"); shown=nile; await nile.signIn("alice@example.test");

  step="offer";
  await nile.page.goto("/p/enterprise"); await nile.view("Links");
  await nile.page.getByText("Share with another organisation",{exact:true}).click();
  for(const name of ["Stock","Finance","Central sales","Linked transfers"])await nile.page.getByRole("checkbox",{name:new RegExp("^"+name)}).first().check();
  await nile.button("Create a code").click();
  const code=(await nile.page.locator(".rg-code").innerText()).trim();
  assert(code.length>10);

  step="join"; shown=care;
  await care.page.goto("/p/enterprise"); await care.view("Links");
  await care.page.getByText("Join with a code",{exact:true}).click();
  await care.field("Code").fill(code); await care.button("Join").click();
  const row=care.page.getByRole("article",{name:"Nile Clinic"});
  await row.getByText("Active",{exact:true}).waitFor();
  await row.getByText("Manage",{exact:true}).click();
  const me=(await care.page.locator(".lc-profile").getAttribute("aria-label")).replace("Signed in as ","");
  await care.pick("Person").selectOption({label:me}); await care.pick("Can").selectOption("operate");
  await care.button("Save access").click();
  await row.getByText(new RegExp(me+" \\(can act\\)")).waitFor();
  await shot(care,"links");

  step="compare";
  await care.view("Overview");
  await care.page.getByRole("table",{name:"Comparison"}).getByRole("columnheader",{name:"Nile Clinic"}).waitFor();
  await shot(care,"overview");
  for(const [name,mark] of [["Stock",/Items with the same name|No stock/],["Statements",/Account 1480/],["Open invoices",/Organisation|No open/],["Ledger",/latest 200|No entries/],["Alerts",/Reorder/],["Approvals",/claims are waiting|UGX/],["Activity",/./]]){
    await care.view(name); await care.page.locator(".rg-body").getByText(mark).first().waitFor();
  }

  step="central sale";
  const setup=(await nile.get("/api/inventory")).body.setup,code1=kind=>setup.find(x=>x.kind===kind).code;
  const make=async(name,tracked)=>{
    const made=await nile.post("/api/inventory",{action:"Item",name,unit:code1("Unit"),category:code1("Category"),cost:500,price:1000,reorder:0,target:0,tracked});
    assert.equal(made.status,200,JSON.stringify(made.body));return made.body.id;
  };
  const sold=await make("Nile soap",false);
  const draft=await nile.post("/api/inventory",{action:"Draft",kind:"Opening",location:"MAIN",reason:"Start",lines:[{itemId:sold,quantity:10,unit:code1("Unit"),cost:500,lot:"",expiry:""}]});
  assert.equal(draft.status,200,JSON.stringify(draft.body));
  assert.equal((await nile.post("/api/inventory",{action:"Post",id:draft.body.id,revision:0})).status,200);
  const before=(await nile.get("/api/inventory")).body,item=before.items.find(i=>i.id===sold);
  await care.view("Central sales");
  await care.pick("Location").selectOption("MAIN");
  await care.pick("Item 1").selectOption(item.id);
  await care.button("Complete sale").click();
  await care.page.getByRole("status").filter({hasText:/Sold on invoice/}).waitFor();
  const stock=async()=>(await nile.get("/api/inventory")).body.entries.filter(e=>e.itemId===item.id).reduce((n,e)=>n+e.quantity,0);
  assert.equal(await stock(),before.entries.filter(e=>e.itemId===item.id).reduce((n,e)=>n+e.quantity,0)-1000);
  await shot(care,"sale");

  step="linked transfer";
  await care.page.goto("/p/transfers"); await care.page.getByText("Transfers with linked organisations",{exact:true}).click();
  await care.button("Send stock").click();
  await care.field("Reason").fill("Shared outreach");
  const choice=care.page.locator(".ws-detail").getByRole("combobox",{name:/^Item/}).first();
  const ours=(await care.get("/api/inventory")).body,tomorrow=new Date(Date.now()+2*864e5).toISOString().slice(0,10);
  const stocked=ours.items.find(i=>!i.blocked&&ours.entries.filter(e=>e.itemId===i.id&&e.location==="MAIN"&&(!e.expiry||e.expiry>tomorrow)).reduce((n,e)=>n+e.quantity,0)>=1000);
  assert.equal((await nile.post("/api/inventory",{action:"Item",name:stocked.name,unit:stocked.unit,category:code1("Category"),cost:500,price:1000,reorder:0,target:0,tracked:stocked.tracked})).status,200);
  await choice.selectOption(stocked.id);
  await care.page.locator(".ws-detail").getByLabel(/^Quantity/).first().fill("1");
  await care.button("Send").click();
  await care.page.locator(".ws-detail").getByRole("heading",{name:"In transit",exact:true}).waitFor();
  shown=nile;
  await nile.page.goto("/p/linked-transfers"); await nile.page.locator(".ws-list button").first().click();
  assert(await nile.page.getByRole("combobox",{name:"Your item",exact:true}).first().inputValue(),"The item with the same name is suggested");
  await nile.button("Receive").click();
  await nile.page.locator(".ws-detail").getByRole("heading",{name:/Completed|Received/}).waitFor();
  await shot(nile,"transfer");

  step="revoke";
  await nile.page.goto("/p/enterprise"); await nile.view("Links");
  const given=nile.page.getByRole("article",{name:"Life Care Hospital"});
  await given.getByText("Manage",{exact:true}).click();
  await given.getByLabel("Reason to end this link").fill("Trial over"); await given.getByRole("button",{name:"End link",exact:true}).click();
  await given.getByText("Ended",{exact:true}).waitFor();
  shown=care;
  await care.page.goto("/p/enterprise");
  await care.page.getByText(/No linked organisation yet/).waitFor();
  assert.equal(await care.page.getByRole("columnheader",{name:"Nile Clinic"}).count(),0);
  await care.view("Central sales"); await care.page.getByText(/No shop lets you sell/).waitFor();
  const link=(await care.get("/api/enterprise")).body.links[0].id;
  assert.equal((await care.get("/api/enterprise?view=shop&link="+link)).status>=400,true);
  await shot(care,"revoked");

  step="platform";
  const guest=await open("http://127.0.0.1:"+port); shown=guest;
  await guest.page.goto("/register"); await guest.page.getByRole("heading",{name:"Registration is closed"}).waitFor();
  assert.equal((await guest.post("/platform/api/billing",{id:"x"})).status,404);
  assert.equal((await guest.get("/platform/api/ops")).status,401);
  const ops=await open("http://127.0.0.1:"+port); shown=ops;
  await ops.page.goto("/platform"); await ops.field("Email").fill("platform@example.test"); await ops.field("Password").fill(password); await ops.button("Sign in").click();
  const area=name=>ops.page.getByRole("navigation",{name:"Platform areas"}).getByRole("button",{name,exact:true}).click();
  await area("Registrations"); await ops.button("Open form").click(); await ops.button("Close form").waitFor();
  await guest.page.reload();
  for(const [name,value] of [["Organisation name","West Clinic"],["Short name","west"],["Your name","Wendy"],["Email","wendy@example.test"],["Phone","0700 000000"]])await guest.field(name).fill(value);
  await shot(guest,"register");
  await guest.button("Send request").click(); await guest.page.getByRole("heading",{name:"Request received"}).waitFor();
  await ops.page.reload(); await area("Billing"); await ops.page.getByText("New plan",{exact:true}).click();
  const plans=ops.page.locator("section").filter({has:ops.page.getByRole("heading",{name:"Plans"})}).locator("details").last();
  await plans.getByLabel("Name",{exact:true}).fill("Small"); await plans.getByLabel("Price a month (UGX)").fill("100000"); await plans.getByRole("button",{name:"Save plan"}).click();
  await ops.page.getByText(/UGX 100,000 a month/).waitFor();
  await area("Registrations");
  const request=ops.page.getByRole("article",{name:"West Clinic"});
  await request.getByText("Verify or reject",{exact:true}).click(); await request.getByLabel("How you checked, or why not").fill("Called them"); await request.getByRole("button",{name:"Verify",exact:true}).click();
  await request.getByText("Create or reject",{exact:true}).click(); await request.getByLabel("Plan").selectOption({label:"Small"}); await request.getByLabel(/Initial password/).fill("Initial-pass-123"); await request.getByRole("button",{name:"Create organisation"}).click();
  await request.getByText("Provisioned",{exact:true}).waitFor();
  await area("Billing");
  const west=ops.page.getByRole("article",{name:"West Clinic"});
  await west.getByText("Record a payment",{exact:true}).click(); await west.getByLabel("Amount (UGX)").fill("100000"); await west.getByLabel("Reference").fill("BANK-1"); await west.getByRole("button",{name:"Record payment"}).click();
  await ops.page.getByRole("table",{name:"Payments"}).getByText("BANK-1").waitFor();
  await shot(ops,"billing");
  await area("Service"); await ops.page.getByRole("table",{name:"Health"}).getByText(/changes applied/).waitFor(); await shot(ops,"service");
  await area("Growth"); await ops.page.getByRole("table",{name:"Funnel"}).waitFor();

  step="support import";
  await area("Support");
  await ops.pick("Organisation").selectOption({label:"Nile Clinic"});
  const template=decodeURIComponent((await ops.page.getByText("Download the template").getAttribute("href")).split(",").slice(1).join(","));
  const rows=template.split("\r\n"),cells=rows[1].split(",");cells[0]="Support gauze";
  await ops.page.getByLabel("CSV file").setInputFiles({name:"items.csv",mimeType:"text/csv",buffer:Buffer.from(rows[0]+"\r\n"+cells.join(","))});
  await ops.page.getByLabel("Note for their administrator").fill("From your list"); await ops.button("Send for review").click();
  await ops.page.getByText("Saved.",{exact:true}).waitFor();
  await shot(ops,"support");
  shown=nile;
  await nile.page.goto("/p/modules"); await nile.page.getByText("Support gauze").waitFor(); await nile.button("Accept and create").click();
  await nile.page.getByRole("heading",{name:"Lists prepared by Lefori support"}).waitFor({state:"detached"});
  assert((await nile.get("/api/inventory")).body.items.some(i=>i.name==="Support gauze"));

  step="monitor"; shown=ops;
  await area("Team"); await ops.page.getByText("Add an account",{exact:true}).click();
  await ops.field("Email").fill("watch@example.test"); await ops.field("Initial password").fill("Initial-pass-123"); await ops.button("Add account").click();
  await ops.page.getByText("watch@example.test",{exact:true}).waitFor(); await shot(ops,"team");
  await ops.button("Sign out").click(); await ops.button("Sign in").waitFor();
  await ops.field("Email").fill("watch@example.test"); await ops.field("Password").fill("Initial-pass-123"); await ops.button("Sign in").click();
  await area("Billing"); await ops.page.getByText(/can view everything here/).waitFor();
  assert(await ops.page.locator("button",{hasText:"Save plan"}).first().isDisabled());
  await area("Organisations"); assert.equal(await ops.button("New organisation").count(),0);
  for(const name of ["Organisations","Registrations","Billing","Growth","Support","Service","Team"]){
    await area(name); await ops.page.waitForTimeout(150);
    for(const width of [1280,390,320]){await ops.page.setViewportSize({width,height:820});assert(await ops.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+" overflows at "+width);}
  }
  assert.deepEqual(errors,[]);
  console.log("Passed linking, comparison, central sale, linked transfer, revocation, registration, billing, support import and monitor access.");
}catch(e){
  if(shown&&process.env.SMOKE_SHOTS)await shown.page.screenshot({path:process.env.SMOKE_SHOTS+"/g-failed.png",fullPage:true}).catch(()=>{});
  console.error("Failed at "+step+": "+e.message+"\n"+errors.join("\n"));process.exitCode=1;
}finally{await browser.close();}
