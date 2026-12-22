// Transfers and Department supplies in the browser, on a disposable demo server.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER||"chrome"});
const errors=[];let step="sign in",shown;
async function open(email){
  const page=await (await browser.newContext({baseURL:"http://127.0.0.1:"+port,viewport:{width:1400,height:900}})).newPage();
  page.setDefaultTimeout(10000);page.on("pageerror",e=>errors.push(e.message));
  const button=name=>page.getByRole("button",{name,exact:true}),pick=name=>page.getByRole("combobox",{name,exact:true}),field=name=>page.getByLabel(name,{exact:true}),panel=page.locator(".ws-detail");
  const call=(url,method,body)=>page.evaluate(async([url,method,body])=>{const r=await fetch(url,{method,headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};},[url,method,body]);
  await page.goto("/signin",{timeout:60000});await page.locator('input[type="email"]').fill(email);await page.locator('input[type="password"]').fill("Lifecare-demo-2026");await button("Sign in").click();
  await page.getByRole("heading",{name:"Activities",exact:true}).waitFor();
  return {page,button,pick,field,panel,call,view:name=>page.locator(".ws-filters button").filter({hasText:new RegExp("^"+name+"( · \\d+)?$")}).click(),
    row:text=>page.locator(".ws-list button").filter({hasText:text}).first().click(),is:text=>panel.locator("small").first().filter({hasText:text}).waitFor(),
    cells:async(table,n=0)=>panel.getByRole("table",{name:table}).locator("tbody tr").nth(n).locator("td").evaluateAll(l=>l.map(td=>td.querySelector("input")?.value??td.textContent))};
}
const shot=async(p,name)=>{if(process.env.SMOKE_SHOTS)await p.page.screenshot({path:process.env.SMOKE_SHOTS+"/s-"+name+".png",fullPage:true});};
try{
  const admin=await open("daniel@example.test");shown=admin;

  step="setup";
  const ok=async(p,url,body)=>{const r=await p.call(url,"POST",body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
  await ok(admin,"/api/inventory",{action:"Setup",kind:"Location",code:"WARD9",name:"Ward nine store"});
  const {setup}=(await admin.call("/api/inventory","GET")).body,code=kind=>setup.find(x=>x.kind===kind).code,unit=code("Unit");
  const made=await ok(admin,"/api/inventory",{action:"Item",name:"Test dressing",unit,category:code("Category"),cost:500,price:1000,reorder:0,target:0,tracked:false});
  const opening=await ok(admin,"/api/inventory",{action:"Draft",kind:"Opening",location:"MAIN",reason:"Start",lines:[{itemId:made.id,quantity:100,unit,cost:500,lot:"",expiry:""}]});
  await ok(admin,"/api/inventory",{action:"Post",id:opening.id,revision:0});
  // Joel keeps the ward store: an operator confirms deliveries but cannot send stock.
  const joel=(await admin.call("/api/t/users?q=joel","GET")).body.rows[0];
  const changed=await admin.call("/api/t/users/"+joel.id,"PATCH",{field:"inventoryRole",value:"operator"});
  assert.equal(changed.status,200,JSON.stringify(changed.body));
  const stock=async at=>(await admin.call("/api/inventory","GET")).body.entries.filter(e=>e.itemId===made.id&&e.location===at).reduce((n,e)=>n+e.quantity,0)/1000;
  assert.equal(await stock("MAIN"),100);

  step="new transfer";
  await admin.page.goto("/p/transfers");await admin.button("New transfer").click();
  await admin.pick("To").selectOption("WARD9");await admin.field("Reason").fill("Ward top-up");
  await admin.pick("Item 1").selectOption(made.id);await admin.field("Quantity 1").fill("500");await admin.button("Save draft").click();
  await admin.is("Draft");await admin.button("Dispatch").click();
  await admin.panel.getByRole("alert").waitFor();assert.equal(await stock("MAIN"),100);
  await admin.button("Cancel transfer").click();await admin.is("Cancelled");
  await admin.button("New transfer").click();await admin.pick("To").selectOption("MAIN");await admin.field("Reason").fill("Same place");
  await admin.pick("Item 1").selectOption(made.id);await admin.field("Quantity 1").fill("1");await admin.button("Save draft").click();
  await admin.panel.getByText("Choose two different locations.").waitFor();
  await admin.pick("To").selectOption("WARD9");await admin.field("Reason").fill("Ward top-up");await admin.field("Quantity 1").fill("30");await admin.button("Save draft").click();
  await admin.is("Draft");await admin.button("Dispatch").click();await admin.is("In transit");
  assert.equal(await stock("MAIN"),70);assert.equal(await stock("WARD9"),0);

  step="receive in parts";
  const store=await open("joel@example.test");shown=store;
  await store.page.goto("/p/transfers");await store.row("Test dressing");await store.is("In transit");
  assert.equal(await store.button("Write off the rest").count(),0);
  const arrived=store.page.getByLabel(/^Quantity to confirm/);
  await arrived.fill("31");await store.button("Confirm receipt").click();await store.panel.getByText(/Quantity exceeds what is open/).waitFor();
  await arrived.fill("20");await store.button("Confirm receipt").click();await store.panel.getByText(/· Receipt ·/).waitFor();
  await arrived.fill("6");await store.field("Note or reason").fill("Torn packs");await store.button("Reject back to MAIN").click();
  await store.panel.getByText("Torn packs").waitFor();await shot(store,"transfer");
  assert.equal(await stock("WARD9"),20);assert.equal(await stock("MAIN"),76);
  shown=admin;await admin.page.reload();await admin.view("In transit");await admin.row("Test dressing");
  await admin.field("Note or reason").fill("Lost on the way");await admin.button("Write off the rest").click();await admin.is("Completed");
  assert.deepEqual((await admin.cells("Reconciliation")).slice(2),["30","20","6","4","0"]);

  step="requisition";shown=store;
  await store.page.goto("/p/supplies");await store.button("New requisition").click();await store.pick("Department").selectOption("NURSING");
  await store.field("Purpose").fill("Weekly dressings");await store.pick("Item 1").selectOption(made.id);await store.field("Quantity 1").fill("10");await store.button("Save draft").click();
  await store.is("Draft");await store.button("Submit for approval").click();await store.is("Submitted");
  assert.equal(await store.button("Approve").count(),0);

  step="approve";
  const head=await open("ruth@example.test");shown=head;
  await head.page.goto("/p/supplies");await head.view("To approve");await head.row("Weekly dressings");
  await head.button("Reject").click();await head.panel.getByRole("alert").waitFor();
  await head.field("Quantity for Test dressing").fill("11");await head.button("Approve").click();await head.panel.getByText("Approve no more than was requested.").waitFor();
  await head.field("Quantity for Test dressing").fill("8");await head.button("Approve").click();await head.is("Approved");
  assert.equal(await head.button("Issue").count(),0);

  step="issue and return";shown=store;
  await store.page.reload();await store.view("To issue");await store.row("Weekly dressings");
  await store.field("Quantity for Test dressing").fill("9");await store.button("Issue").click();await store.panel.getByText(/Issue no more than is approved/).waitFor();
  await store.field("Quantity for Test dressing").fill("5");await store.button("Issue").click();await store.panel.getByRole("table",{name:"Lots issued"}).waitFor();
  assert.equal(await stock("MAIN"),71);
  await store.page.getByLabel(/^Return for lot/).fill("2");await store.field("Note or reason").fill("Not needed");await store.button("Take back returns").click();
  await store.panel.getByText("Not needed").waitFor();
  assert.equal(await stock("MAIN"),73);await shot(store,"supplies");
  shown=admin;await admin.page.goto("/p/supplies");await admin.view("To issue");await admin.row("Weekly dressings");
  await admin.field("Note or reason").fill("Enough for now");await admin.button("Close the rest").click();await admin.is("Closed");
  await admin.view("Consumption");
  const used=await admin.cells("Consumption by cost centre");assert.match(used[2],/Test dressing 5 \/ 2/);assert.equal(used[3],"1,500");await shot(admin,"consumption");

  step="ledger and narrow screens";
  const books=(await admin.call("/api/finance","GET")).body;
  assert.equal(books.entries.reduce((n,e)=>n+e.lines.reduce((m,l)=>m+l.amount,0),0),0);
  for(const path of ["transfers","supplies"]){await admin.page.goto("/p/"+path);await admin.view("All");await admin.row("Test dressing");
    for(const width of [390,320]){await admin.page.setViewportSize({width,height:820});assert(await admin.page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),path+" overflows at "+width);}
    await admin.page.setViewportSize({width:1400,height:900});}
  assert.deepEqual(errors,[]);
  console.log("Passed transfer dispatch, part receipt by another person, rejection and write-off, and department request, approval, issue, return, close and consumption.");
}catch(e){
  if(shown&&process.env.SMOKE_SHOTS)await shown.page.screenshot({path:process.env.SMOKE_SHOTS+"/s-failed.png",fullPage:true}).catch(()=>{});
  console.error("Failed at "+step+": "+e.message+"\n"+errors.join("\n"));process.exitCode=1;
}finally{await browser.close();}
