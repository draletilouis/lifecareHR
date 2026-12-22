// Expense claims, Cashbook, Deposits and Cash flow in the browser, on a disposable demo server.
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
    row:text=>page.locator(".ws-list button").filter({hasText:text}).first().click(),fund:code=>page.getByRole("group",{name:"Cash and bank accounts"}).getByRole("button").filter({hasText:code})};
}
const shot=async(p,name)=>{if(process.env.SMOKE_SHOTS)await p.page.screenshot({path:process.env.SMOKE_SHOTS+"/c-"+name+".png",fullPage:true});};
try{
  const admin=await open("daniel@example.test"),nurse=await open("joel@example.test"),poster=await open("eva@example.test");shown=poster;
  const cash=async()=>(await admin.call("/api/finance","GET")).body.entries.reduce((n,e)=>n+e.lines.filter(l=>l.code==="1000").reduce((m,l)=>m+l.amount,0),0)/1000;
  const before=await cash();

  step="cashbook";
  await poster.page.goto("/p/cashbook");await poster.button("Receive money").click();
  await poster.pick("Received for").selectOption({index:1});await poster.field("Amount (UGX)").fill("500000");await poster.field("Description").fill("Opening float");await poster.button("Post").click();
  await poster.page.getByRole("cell",{name:"Opening float"}).waitFor();assert.equal(await cash(),before+500000);
  await poster.button("Pay out").click();await poster.pick("Paid for").selectOption({index:1});await poster.field("Amount (UGX)").fill("20000");await poster.field("Description").fill("Generator fuel");await poster.button("Post").click();
  await poster.page.getByRole("cell",{name:"Generator fuel"}).waitFor();assert.equal(await cash(),before+480000);
  await poster.fund("1010").click();await poster.button("Move between accounts").click();await poster.pick("From account").selectOption("1000");
  await poster.field("Amount (UGX)").fill("100000");await poster.field("Description").fill("Banked cash");await poster.button("Post").click();
  await poster.page.getByRole("cell",{name:"Banked cash"}).waitFor();assert.equal(await cash(),before+380000);
  await poster.fund("1000").getByText("UGX "+(before+380000).toLocaleString("en-GB")).waitFor();await shot(poster,"cashbook");

  step="expense claim";shown=nurse;
  await nurse.page.goto("/p/expenses");await nurse.button("New claim").click();
  await nurse.pick("Category").selectOption({index:1});await nurse.field("Amount (UGX)").fill("35000");await nurse.field("What was it for").fill("Taxi to the district store");await nurse.button("Save draft").click();
  await nurse.button("Submit for approval").click();await nurse.panel.getByText("Attach a receipt or other evidence before submitting.").waitFor();
  await nurse.panel.locator('input[type="file"]').setInputFiles({name:"receipt.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\n%%EOF")});
  await nurse.panel.getByText("receipt.pdf").first().waitFor();await nurse.button("Submit for approval").click();await nurse.panel.getByText("Waiting for approval.").waitFor();
  assert.equal(await nurse.button("Approve").count(),0);
  shown=poster;await poster.page.goto("/p/expenses");await poster.view("To approve");await poster.row("Taxi to the district store");
  await poster.button("Reject").click();await poster.panel.getByRole("alert").waitFor();
  await poster.button("Approve").click();await poster.panel.getByText(/^Approved by/).waitFor();
  assert.equal(await cash(),before+380000);
  await poster.pick("Pay from").selectOption("1000");await poster.button("Reimburse UGX 35,000").click();await poster.panel.getByText(/^Paid from/).waitFor();
  assert.equal(await cash(),before+345000);await shot(poster,"expense");
  shown=nurse;await nurse.page.reload();await nurse.view("Paid");await nurse.row("Taxi to the district store");

  step="deposit";shown=admin;
  const ok=async(url,body)=>{const r=await admin.call(url,"POST",body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
  await ok("/api/sales",{action:"Customer",name:"Deposit customer",terms:30,creditLimit:500000});
  const book=(await admin.call("/api/inventory","GET")).body,unit=book.setup.find(x=>x.kind==="Unit").code,category=book.setup.find(x=>x.kind==="Category").code;
  const item=await ok("/api/inventory",{action:"Item",name:"Sold item",unit,category,cost:500,price:1000,reorder:0,target:0,tracked:false});
  const opening=await ok("/api/inventory",{action:"Draft",kind:"Opening",location:"MAIN",reason:"Start",lines:[{itemId:item.id,quantity:100,unit,cost:500,lot:"",expiry:""}]});
  await ok("/api/inventory",{action:"Post",id:opening.id,revision:0});
  const customer=(await admin.call("/api/deposits","GET")).body.parties.find(p=>p.name==="Deposit customer");
  const taxRevision=(await admin.call("/api/sales","GET")).body.tax?.revision??null;
  const order=await ok("/api/sales",{action:"Save",taxRevision,customerId:customer.id,location:"MAIN",lines:[{itemId:item.id,quantity:40,unit,price:1000,discount:0}]});
  const revision=(await admin.call("/api/sales","GET")).body.documents.find(d=>d.id===order.id).revision;
  await ok("/api/sales",{action:"Post",id:order.id,revision,taxRevision,mode:"Credit"});
  await admin.page.goto("/p/deposits");await admin.button("New deposit").click();
  await admin.pick("Customer").selectOption(customer.id);await admin.field("Amount (UGX)").fill("60000");await admin.pick("Method").selectOption("Bank");await admin.button("Post").click();
  await admin.panel.getByText("Enter the payment reference.").waitFor();await admin.pick("Method").selectOption("Cash");await admin.button("Post").click();
  await admin.panel.getByText("UGX 60,000 left").waitFor();assert.equal(await cash(),before+405000);

  step="apply";
  const apply=admin.panel.locator("form").filter({hasText:"Apply to an invoice"});
  await apply.getByLabel("Amount (UGX)").fill("45000");await admin.button("Apply").click();await admin.panel.getByText(/Apply no more than the invoice/).waitFor();
  await apply.getByLabel("Amount (UGX)").fill("40000");await admin.button("Apply").click();await admin.panel.getByText("UGX 20,000 left").waitFor();
  await admin.panel.getByRole("table",{name:"Applications"}).waitFor();

  step="refund";
  await admin.field("Reason").first().fill("Overpaid");await admin.button("Request refund").click();
  await admin.panel.getByText("You requested this refund. Someone else approves it.").waitFor();
  assert.equal(await cash(),before+405000);
  shown=poster;await poster.page.goto("/p/deposits");await poster.view("Refunds to approve");await poster.row("Deposit customer");
  await poster.button("Approve refund of UGX 20,000").click();await poster.panel.getByText("UGX 0 left").waitFor();
  assert.equal(await cash(),before+385000);await shot(poster,"deposit");

  step="budget and forecast";
  await poster.page.goto("/p/cashflow");await poster.button("Edit budget").click();
  const inputs=poster.page.getByLabel(/^Budget for/);await inputs.last().fill("250000");await poster.page.getByRole("button",{name:/^Save budget for/}).click();
  await poster.button("Edit budget").waitFor();
  await poster.page.getByRole("table",{name:"Budget against actual"}).getByRole("cell",{name:"250,000",exact:true}).first().waitFor();
  await poster.page.getByRole("table",{name:"Cash forecast"}).locator("tbody tr").first().waitFor();await shot(poster,"cashflow");
  await poster.page.reload();await poster.page.getByRole("table",{name:"Budget against actual"}).getByRole("cell",{name:"250,000",exact:true}).first().waitFor();
  const funds=(await admin.call("/api/finance","GET")).body.entries.reduce((n,e)=>n+e.lines.filter(l=>/^10/.test(l.code)).reduce((m,l)=>m+l.amount,0),0)/1000;
  assert.equal(await poster.page.getByRole("table",{name:"Cash forecast"}).locator("tbody tr").first().locator("td").nth(1).innerText(),funds.toLocaleString("en-GB",{maximumFractionDigits:0}));

  step="ledger and narrow screens";
  const books=(await admin.call("/api/finance","GET")).body;
  assert.equal(books.entries.reduce((n,e)=>n+e.lines.reduce((m,l)=>m+l.amount,0),0),0);
  for(const path of ["cashbook","expenses","deposits","cashflow"]){await admin.page.setViewportSize({width:390,height:820});await admin.page.goto("/p/"+path);await admin.page.getByRole("heading",{level:1}).waitFor();
    for(const width of [390,320]){await admin.page.setViewportSize({width,height:820});assert(await admin.page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),path+" overflows at "+width);}}
  assert.deepEqual(errors,[]);
  console.log("Passed cashbook receipts, payments and transfers, an expense claim from receipt to reimbursement, a deposit applied and refunded by a second person, and the budget and forecast.");
}catch(e){
  if(shown&&process.env.SMOKE_SHOTS)await shown.page.screenshot({path:process.env.SMOKE_SHOTS+"/c-failed.png",fullPage:true}).catch(()=>{});
  console.error("Failed at "+step+": "+e.message+"\n"+errors.join("\n"));process.exitCode=1;
}finally{await browser.close();}
