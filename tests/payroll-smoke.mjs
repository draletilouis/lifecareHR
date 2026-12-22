// Isolated sample organisation only.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const {chromium}=createRequire(import.meta.url)("playwright");
const browser=await chromium.launch({channel:"chrome"});
const errors=[];
const button=(page,name)=>page.getByRole("button",{name,exact:true});
let active;
async function login(name){
  const page=active=await browser.newPage({baseURL:"http://127.0.0.1:"+port});
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  await page.goto("/signin",{timeout:60000});
  await page.locator('input[type="email"]').pressSequentially(name+"@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await button(page,"Sign in").click();
  await page.waitForURL(url=>url.pathname==="/");
  if(name==="eva"){await page.goto("/p/finance?view=payments");return page;}
  await button(page,name==="joel"?"Work":"People").click();
  await page.locator(".lc-flyout").getByRole("link",{name:name==="joel"?"My payslips":"Payroll",exact:true}).click();
  return page;
}
async function widths(page,name){
  for(const width of [1280,320]){
    await page.setViewportSize({width,height:820});
    if(process.env.FINANCE_SCREENSHOTS)await page.screenshot({path:".data/payroll-"+name+width+".png"});
    assert(await page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Overflow "+name+width);
  }
  await page.setViewportSize({width:1280,height:820});
}
try{
  const a=await login("daniel");
  await button(a,"Loans").click();
  await button(a,"New loan").click();
  await a.locator('select[name=no]').selectOption("EMP-0004");
  await a.locator('input[name=reference]').fill("L-01");
  await a.locator('input[name=principal]').fill("120000");
  await button(a,"Send for approval").click();
  await a.getByText("Loan sent for review.").waitFor();
  await button(a,"L-01").click();
  await widths(a,"loan");
  await button(a,"Time adjustments").click();
  await button(a,"Add adjustment").click();
  await a.getByLabel("Import adjustments CSV").setInputFiles({name:"time.csv",mimeType:"text/csv",buffer:Buffer.from("no,reference,hours,rate,unpaidDays\nEMP-0004,T-01,2,5000,1")});
  await a.getByText("T-01").waitFor();
  await button(a,"Send for approval").click();
  await a.getByText("Adjustment sent for review.").waitFor();
  const reviewer=await login("grace");
  for(const tab of ["Loans","Time adjustments"]){
    await button(reviewer,tab).click();
    await button(reviewer,"Approve").click();
    await reviewer.getByText("Approved. Recalculate affected drafts.").waitFor();
  }
  await reviewer.close();
  active=a;
  await button(a,"Pay runs").click();
  await button(a,"New pay run").click();
  await button(a,"Create draft").click();
  await button(a,"Submit for approval").waitFor();
  assert(await button(a,"Submit for approval").isDisabled());
  await widths(a,"draft");
  await button(a,"Inputs").click();
  const ids=await a.getByRole("table",{name:"Payroll lines"}).getByRole("button").allTextContents();
  assert.equal(ids.length,11);
  const rows=ids.map(no=>[no,10000,0,0,"Test"].join(","));
  await a.getByLabel("Import CSV").setInputFiles({name:"rows.csv",mimeType:"text/csv",buffer:Buffer.from(["no,extra,overtime,other,note",...rows].join("\n"))});
  a.once("dialog",d=>d.accept());
  await button(a,"Apply 11 rows").click();
  await a.getByText("Monthly inputs saved.").waitFor();
  await button(a,"Pay runs").click();
  await a.getByRole("button",{name:/^PAY-/}).click();
  await button(a,"Submit for approval").click();
  await a.getByText("Sent for independent approval.").waitFor();
  const b=await login("grace");
  await b.getByRole("button",{name:/^PAY-/}).click();
  await button(b,"Approve payroll").click();
  await b.getByText("Approved for posting.").waitFor();
  active=a;
  await button(a,"Refresh").click();
  a.once("dialog",d=>d.accept());
  await button(a,"Post payroll").click();
  await a.getByText("Posted. Private payslips published.").waitFor();
  await button(a,"Reports").click();
  await a.getByRole("toolbar").getByRole("button", {name:"Reports",exact:true}).click();
  await a.getByRole("menuitem",{name:"Export register"}).waitFor();
  await a.keyboard.press("Escape");
  await widths(a,"posted");
  // One employee moves to weekly pay from next month and gets a separate run.
  const next=await a.evaluate(()=>{const d=new Date();return new Date(Date.UTC(d.getFullYear(),d.getMonth()+1,1)).toISOString().slice(0,7);});
  await button(a,"Employee pay").click();
  await button(a,"EMP-0005").click();
  await a.getByLabel("Effective month").fill(next);
  await a.getByLabel("Pay cycle").selectOption("Weekly");
  assert.equal(await a.getByLabel("Base pay each week").inputValue(),"");
  await a.getByLabel("Base pay each week").fill("250000");
  await a.getByLabel("Allowances each week").fill("0");
  await a.getByLabel("Recurring deductions each week").fill("0");
  await widths(a,"cycle");
  await button(a,"Save profile").click();
  await a.getByText("Pay profile saved. Recalculate affected drafts.").waitFor();
  await button(a,"Pay runs").click();
  await button(a,"New pay run").click();
  await a.getByLabel("Pay cycle").selectOption("Weekly");
  await a.getByLabel("First day of the week").fill(next+"-01");
  await a.getByText("Pays for "+next+"-01 to "+next+"-07.").waitFor();
  assert.equal(await a.getByLabel("Pay date").inputValue(),next+"-07");
  await widths(a,"week");
  await button(a,"Create draft").click();
  await a.getByRole("heading",{name:/^PAY-W-/}).waitFor();
  assert.deepEqual(await a.getByRole("table",{name:"Payroll lines"}).getByRole("button").allTextContents(),["EMP-0005"]);
  await widths(a,"weekly");
  const officer=await login("eva");
  await officer.getByRole("button",{name:/^PAY-/}).click();
  await officer.getByRole("combobox",{name:/Payee/}).selectOption("EMP-0004");
  await officer.getByLabel("Amount (UGX)").fill("10000");
  await officer.getByLabel("Bank reference").fill("BANK-1");
  officer.once("dialog",d=>d.accept());
  await button(officer,"Record payment").click();
  await officer.getByText("BANK-1",{exact:true}).waitFor();
  await widths(officer,"payments");
  const csv=officer.waitForEvent("download");
  await button(officer,"Download bank CSV").click();
  assert((await csv).suggestedFilename().endsWith(".csv"));
  const employee=await login("joel");
  const file=employee.waitForEvent("download");
  await employee.getByRole("link",{name:"Download PDF"}).click();
  assert((await file).suggestedFilename().endsWith(".pdf"));
  await widths(employee,"mine");
  assert.deepEqual(errors,[]);
  console.log("Payroll passed preparation, independent approval, posting, PDF and mobile.");
}catch(e){console.error((await active.locator("body").innerText()).slice(0,800));throw e}
finally{await browser.close()}
