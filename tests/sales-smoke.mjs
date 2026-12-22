// Use an isolated embedded demo. This test posts and reverses a sales invoice.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0 && port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER || "chrome"});
const page=await browser.newPage({baseURL:"http://127.0.0.1:"+port});
page.setDefaultTimeout(30000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const button=name=>page.getByRole("button",{name,exact:true});
const checkWidth=async(name)=>{
  if(name && process.env.SALES_SCREENSHOTS){
    await page.setViewportSize({width:1170,height:780});
    await page.screenshot({path:".data/"+name+".png"});
  }
  for (const width of [1280,390,320]) {
    await page.setViewportSize({width,height:850});
    if(name && width===320 && process.env.SALES_SCREENSHOTS) await page.screenshot({path:".data/"+name+"-mobile.png"});
    assert(await page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Content overflow at "+width);
  }
};
try {
  await page.goto("/signin",{timeout:60000,waitUntil:"load"});
  await page.locator('input[type="email"]').pressSequentially("daniel@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await button("Sign in").click();
  await page.setViewportSize({width:1500,height:850});

  await button("Operations").click();
  await page.locator(".lc-flyout").getByRole("link",{name:"Inventory",exact:true}).click();
  await button("Taxes").click();
  await button("Tax setup").click();
  await page.getByLabel("VAT registered",{exact:true}).check();
  await page.getByLabel("Organisation TIN").fill("TEST123");
  await page.getByLabel("Default to recoverable input VAT").check();
  await page.getByLabel("Receipt costs include VAT").uncheck();
  await page.getByLabel("Selling prices include VAT").uncheck();
  await button("Save tax setup").click();
  await page.getByText("Changes saved.",{exact:true}).waitFor();

  await page.setViewportSize({width:1500,height:850});
  const go=async name=>{await button("Operations").click();await page.locator(".lc-flyout").getByRole("link",{name,exact:true}).click();};
  for(const name of ["Purchases","Inventory","Sales"]){
    await go(name);
    await page.getByRole("heading",{name,exact:true}).waitFor();
    assert.equal(await page.locator(".iv-cues").count(),0);
    if(name!=="Sales") await checkWidth("sales-"+name);
    await page.setViewportSize({width:1500,height:850});
  }
  await button("Sample Community Clinic").waitFor();
  await checkWidth("sales-list");
  await page.getByRole("toolbar").getByRole("button", { name: "Actions", exact:true }).click();
  await page.getByRole("menuitem", { name: "New customer", exact:true }).click();
  await page.getByLabel("Customer name").fill("QA Clinic");
  await page.getByLabel("Credit limit (UGX)").fill("25000");
  await button("Create customer").click();
  await button("New sale").click();
  await page.getByRole("combobox",{name:"Document type"}).selectOption("Quote");
  await page.getByPlaceholder("Scan barcode or enter SKU").fill("SM0002");
  await button("Add by code").click();
  await page.getByLabel("Quantity",{exact:true}).fill("2");
  await page.getByLabel("Unit price",{exact:true}).fill("11000");
  await page.getByLabel("Discount per unit").fill("1000");
  await page.getByLabel("VAT treatment").selectOption("VAT-STD");
  await page.getByLabel("Sales totals").locator("div").filter({hasText:"Total (UGX)"}).getByText("23,600",{exact:true}).waitFor();
  await checkWidth("sales-editor");
  await button("Save quote").click();
  await button("Convert to order").click();
  await button("Release").click();
  await button("Reopen").waitFor();
  await button("Post invoice").click();
  await page.getByLabel("Settlement").selectOption("Partial");
  await page.getByLabel("Amount received").fill("3600");
  await button("Confirm posting").click();
  await button("Record payment").waitFor();
  await checkWidth("sales-invoice");
  await button("Record payment").click();
  assert.equal(await page.getByLabel("Amount received").inputValue(),"20000");
  await button("Save payment").click();
  await page.getByText("Paid",{exact:true}).waitFor();
  await page.getByRole("link",{name:"G/L entries"}).click();
  await button("Show all entries").waitFor();
  await page.getByRole("table",{name:"G/L entries"}).getByText("2200 · Output VAT").waitFor();
  await page.getByRole("button",{name:/^SI-/}).first().click();
  await page.getByRole("link",{name:"Open source document"}).click();
  await page.getByRole("link",{name:"Open inventory journal"}).click();
  await page.getByRole("table",{name:"Posted entries"}).getByText("-2",{exact:true}).waitFor();
  assert.equal(await button("Reverse").count(),0);
  await page.getByRole("link",{name:"Open sales invoice"}).click();
  await button("Credit entire invoice").click();
  await page.getByLabel("Return reason").fill("Returned");
  await page.getByLabel(/All items have been returned/).check();
  await page.getByLabel(/Payments have been refunded/).check();
  await button("Post credit note").click();
  await page.getByText("Credited",{exact:true}).waitFor();
  await page.getByRole("link",{name:"Sales VAT register"}).click();
  const tax=page.getByRole("table",{name:"Sales VAT"});
  await tax.getByText("-3,600",{exact:true}).waitFor();
  await tax.getByText("3,600",{exact:true}).waitFor();
  await checkWidth("sales-register");
  const file=page.waitForEvent("download");
  await page.getByRole("toolbar").getByRole("button", { name: "Reports", exact:true }).click();
  await page.getByRole("menuitem", { name: "Export CSV", exact:true }).click();
  assert.equal((await file).suggestedFilename(),"sales-tax.csv");
  assert.deepEqual(errors,[]);
  console.log("Passed sales quote, order, payment, journal, credit, tax export and mobile checks.");
} catch(error){
  console.error(errors,await page.locator("main").innerText().catch(()=>""));
  throw error;
} finally {await browser.close();}
