// Release F in the browser, on a disposable demo server: convert a deal, verify a signed version, share it,
// settle a check, and cancel a scheduled report by disabling its source.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER||"chrome"});
const page=await browser.newPage({baseURL:"http://127.0.0.1:"+port,viewport:{width:1400,height:900}});
page.setDefaultTimeout(8000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const button=name=>page.getByRole("button",{name,exact:true});
const field=name=>page.getByLabel(name,{exact:true});
const pick=name=>page.getByRole("combobox",{name,exact:true});
const panel=page.locator(".ws-detail");
const view=name=>page.locator(".ws-filters button").filter({hasText:new RegExp("^"+name+"( · \\d+)?$")}).click();
// Fetched inside the page, so the sign-in cookie goes along as it does for a click.
const load=url=>page.evaluate(async url=>{const r=await fetch(url);return {status:r.status,start:String.fromCharCode(...new Uint8Array(await r.arrayBuffer()).slice(0,8))};},url);
const shot=async name=>{if(process.env.SMOKE_SHOTS)await page.screenshot({path:process.env.SMOKE_SHOTS+"/f-"+name+".png"});};
const day=new Date(Date.now()+20*864e5).toISOString().slice(0,10);
let step="sign in";
try{
  await page.goto("/signin",{timeout:60000});
  await page.locator('input[type="email"]').fill("daniel@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await button("Sign in").click();
  await page.getByRole("heading",{name:"Activities",exact:true}).waitFor();

  step="deal";
  await page.goto("/p/deals");
  await button("New deal").click();
  await field("Title").fill("Ward refurbishment");
  await pick("Customer").selectOption({label:"Sample Community Clinic"});
  await field("Value (UGX)").fill("900000");
  await field("Expected close").fill(day);
  await button("Save").click();
  await panel.getByRole("heading",{name:"Ward refurbishment"}).waitFor();
  await panel.getByText("Create a quote",{exact:true}).click();
  await pick("Item 1").selectOption({index:1});
  await button("Save quote").click();
  await panel.getByText("Change the quote",{exact:true}).waitFor();
  await shot("deal");
  await button("Win and make order").click();
  await panel.getByText("Sales order",{exact:false}).first().waitFor();
  await panel.getByText(/Won on/).waitFor();

  step="signature";
  await page.goto("/p/signatures");
  await view("Signers");
  const me=(await page.locator(".lc-profile").getAttribute("aria-label")).replace("Signed in as ","");
  await pick("User").selectOption({label:me});
  await field("Title").fill("Director");
  await button("Save signer").click();
  await page.getByRole("table",{name:"Signers"}).getByText("Director").waitFor();
  await view("Unsigned");
  await page.locator(".ws-list button").filter({hasText:"Quotation"}).first().click();
  await field("Your password").fill("Lifecare-demo-2026");
  await button("Sign this version").click();
  await panel.getByText("Valid for the current document",{exact:true}).waitFor();
  await shot("signature");

  step="sharing";
  await page.goto("/p/communications");
  await page.getByText(/Public links are off/).waitFor();
  await view("Setup");
  await page.getByRole("checkbox",{name:/Public links/}).check();
  await button("Save").click();
  await button("Share a document").click();
  const signed=pick("Document").locator("option").filter({hasText:"Quote"}).first();
  await pick("Document").selectOption(await signed.getAttribute("value"));
  await button("Create link").click();
  const url=await field("Public link").inputValue();
  assert.match(url,new RegExp("^http://127\\.0\\.0\\.1:"+port+"/share/lifecare\\."));
  const guest=await browser.newContext(),outside=await guest.newPage();
  outside.on("pageerror",e=>errors.push(e.message));
  const answer=await outside.goto(url);
  assert.match(answer.headers()["cache-control"],/no-store/);
  await outside.getByText(/Signed version 1/).waitFor();
  assert.equal(await outside.locator('meta[name="robots"]').getAttribute("content"),"noindex, nofollow");
  for(const width of [1200,320]){
    await outside.setViewportSize({width,height:800});
    assert(await outside.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),"Shared page overflow at "+width);
  }
  if(process.env.SMOKE_SHOTS)await outside.screenshot({path:process.env.SMOKE_SHOTS+"/f-share.png"});
  await button("Close panel").click();
  await view("Active");
  await page.locator(".ws-list button").first().click();
  await button("Revoke link").click();
  await panel.getByText(/^Revoked on/).waitFor();
  await outside.reload();
  await outside.getByRole("heading",{name:"This link is not available"}).waitFor();

  step="restaurant";
  await page.goto("/p/restaurant");
  await view("Menu");
  await button("New menu item").click();
  await field("Name").fill("Chicken pilau");
  await field("Category").fill("Mains");
  await field("Price (UGX, tax included)").fill("18000");
  await button("Save").click();
  await page.locator(".ws-list button").filter({hasText:"Chicken pilau"}).waitFor();
  await view("Open checks");
  await button("New check").click();
  await field("Table or guest").fill("Table 7");
  await button("Open check").click();
  await pick("Menu item 1").selectOption({index:1});
  await field("Quantity 1").fill("2");
  await button("Add to check").click();
  await button("Send order").click();
  await panel.getByText(/1 line not ready yet/).waitFor();
  await view("Kitchen");
  await page.getByRole("article",{name:"2 Chicken pilau"}).waitFor();
  await shot("kitchen");
  await button("Ready").click();
  await button("Served").click();
  await page.getByText("The kitchen queue is empty.").waitFor();
  await view("Open checks");
  await page.locator(".ws-list button").filter({hasText:"Table 7"}).click();
  await shot("check");
  await button("Settle and invoice").click();
  await panel.getByText(/Settled by/).waitFor();
  assert.match(await panel.getByRole("link").first().innerText(),/^SI/);

  step="reports";
  await page.goto("/p/reports");
  await page.locator(".ws-list button").filter({hasText:"Profit by item"}).click();
  await page.getByRole("table",{name:"Profit by item"}).getByText("Chicken pilau").waitFor();
  await shot("report");
  for(const [label,mark] of [["CSV","\u00ef\u00bb\u00bf"],["Excel","PK"],["PDF","%PDF"]]){
    const link=await panel.getByRole("link",{name:label,exact:true}).getAttribute("href");
    const file=await load(link);
    assert.equal(file.status,200,label);
    assert(file.start.startsWith(mark),label);
  }
  await view("Schedules");
  await button("New schedule").click();
  await field("Name").fill("Weekly profit");
  await button("Save schedule").click();
  await panel.getByText(/^Next run/).waitFor();
  await page.goto("/p/modules");
  for(const name of ["Deals","Restaurant","Services","Sales"]){
    const row=page.locator(".ws-module").filter({has:page.getByRole("heading",{name:new RegExp("^"+name)})}).first();
    await row.getByRole("button",{name:"Remove",exact:true}).click();
    await button("Confirm removal").click();
    await row.getByRole("button",{name:"Add",exact:true}).waitFor();
  }
  await page.goto("/p/reports");
  await view("Schedules");
  await page.locator(".ws-list button").filter({hasText:"Sales was removed"}).waitFor();
  await shot("schedule");
  assert.equal((await load("/api/deals")).status,403);
  assert.deepEqual(errors,[]);
  console.log("Passed deal to order, signing, public link and revocation, kitchen to invoice, report files, and a schedule cancelled with its source.");
}catch(e){
  console.error("Failed at "+step);
  if(process.env.SMOKE_SHOTS)await page.screenshot({path:process.env.SMOKE_SHOTS+"/f-failed.png"});
  throw e;
}finally{await browser.close();}
