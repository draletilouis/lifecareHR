// Use an isolated embedded demo. This test posts and reverses a purchase invoice.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0 && port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:process.env.LIFECARE_TEST_BROWSER || "chrome"});
const page=await browser.newPage({baseURL:"http://127.0.0.1:"+port});
page.setDefaultTimeout(12000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const button=name=>page.getByRole("button",{name,exact:true});
const checkWidth=async(name)=>{
  if(name && process.env.PURCHASE_SCREENSHOTS){
    await page.setViewportSize({width:1170,height:780});
    await page.screenshot({path:".data/"+name+".png"});
  }
  for (const width of [1280,390,320]) {
    await page.setViewportSize({width,height:850});
    if(name && width===320 && process.env.PURCHASE_SCREENSHOTS) await page.screenshot({path:".data/"+name+"-mobile.png"});
    assert(await page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Content overflow at "+width);
  }
};
try {
  await page.goto("/signin",{timeout:60000,waitUntil:"load"});
  await page.locator('input[type="email"]').pressSequentially("daniel@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await button("Sign in").click();

  await button("Operations").click();
  await page.locator(".lc-flyout").getByRole("link",{name:"Inventory",exact:true}).click();
  await button("Taxes").click();
  await button("Tax setup").click();
  await page.getByLabel("VAT registered",{exact:true}).check();
  await page.getByLabel("Organisation TIN").fill("TEST123");
  await page.getByLabel("Default to recoverable input VAT").check();
  await page.getByLabel("Receipt costs include VAT").uncheck();
  await button("Save tax setup").click();
  await page.getByText("Changes saved.",{exact:true}).waitFor();
  await page.setViewportSize({width:1420,height:850});
  await button("Operations").click();
  await page.locator(".lc-flyout").getByRole("link",{name:"Purchases",exact:true}).click();
  await button("Sample Medical Supplies").waitFor();
  await checkWidth("purchase-list");
  await page.getByRole("toolbar").getByRole("button", { name: "Actions", exact:true }).click();
  await page.getByRole("menuitem", { name: "New vendor", exact:true }).click();
  await page.getByLabel("Vendor name").fill("QA Supplies");
  await page.getByLabel("Vendor TIN").fill("TEST456");
  await button("Create vendor").click();
  await button("New purchase order").click();
  const item=page.getByRole("combobox",{name:"Item",exact:true});
  await item.selectOption({label:"ITM-00002 · Sterile gauze pads"});
  await page.getByLabel("Quantity",{exact:true}).fill("10");
  await page.getByLabel("VAT treatment").selectOption("VAT-STD");
  await page.getByLabel("Unit cost (UGX)").fill("1000");
  await checkWidth("purchase-editor");
  await button("Save draft").click();
  await button("Release").click();
  await button("Receive & invoice").click();
  await page.getByLabel("Invoice number").fill("INV-QA");
  await page.getByLabel("Qty. to receive").fill("5");
  await page.getByLabel("Lot no.").fill("QA123");
  await page.getByLabel("Expiry date").fill("2099-12-31");
  await checkWidth("purchase-receive");
  page.once("dialog",dialog=>dialog.accept());
  await button("Post receipt & invoice").click();
  await button("Record payment").waitFor();
  await checkWidth("purchase-invoice");
  await button("Record payment").click();
  await page.getByLabel("Amount paid (UGX)").fill("900");
  await page.getByLabel("Payment reference").fill("PAY-1");
  await button("Save payment").click();
  await page.getByText("Part paid",{exact:true}).waitFor();
  await page.getByText("5,000",{exact:true}).first().waitFor();
  await page.getByRole("link",{name:/Receipt IJ/}).click();
  await page.getByRole("table",{name:"Posted entries"}).getByText("5,000",{exact:true}).waitFor();
  assert.equal(await button("Reverse").count(),0);
  await page.getByRole("link",{name:"Open purchase invoice"}).click();
  await button("Reverse").click();
  await page.getByLabel("Reversal reason").fill("QA test correction");
  await page.getByLabel(/already been refunded/).check();
  await button("Confirm reversal").click();
  await page.getByText("Reversed",{exact:true}).waitFor();
  await page.getByRole("link",{name:"Purchase tax register"}).click();
  const register=page.getByRole("table",{name:"Purchase taxes"});
  for(const [kind,vat] of [["Receipt","900"],["Reversal","-900"]]){
    const cells=register.getByRole("row").filter({hasText:kind}).getByRole("cell");
    await cells.nth(6).waitFor();
    assert.equal(await cells.nth(6).innerText(),vat);
    assert.equal(await cells.nth(7).innerText(),vat);
  }
  await button("Replenishment").click();
  await page.getByRole("link",{name:"Create purchase order from replenishment"}).click();
  await page.getByText("New purchase order",{exact:true}).waitFor();
  assert(await page.getByLabel("Quantity",{exact:true}).count()>1);
  assert.deepEqual(errors,[]);
  console.log("Passed purchase list, vendor, order, partial receipt, payment, inventory, VAT reversal, replenishment and mobile checks.");
} catch(error){
  console.error(errors,await page.locator("main").innerText().catch(()=>""));
  throw error;
} finally {await browser.close();}
