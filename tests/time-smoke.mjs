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
  return page;
}
async function widths(page,name){
  for(const width of [1280,320]){
    await page.setViewportSize({width,height:820});
    if(process.env.FINANCE_SCREENSHOTS)await page.screenshot({path:".data/time-"+name+width+".png"});
    assert(await page.locator("main").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Overflow "+name+width);
  }
  await page.setViewportSize({width:1280,height:820});
}

async function visit(p,group,label){
  active=p;
  await button(p,group).click();
  await p.locator(".lc-flyout").getByRole("link",{name:label,exact:true}).click();
  await p.locator(".time-book").waitFor();
}
try{
  const hr=await login("grace");
  await visit(hr,"People","Leave");
  await button(hr,"Balances").click();
  await button(hr,"Allocate days").click();
  await hr.locator("form select").first().selectOption("all");
  await hr.locator('input[name=units]').fill("20");
  await hr.locator('input[name=note]').fill("Opening");
  await button(hr,"Post").click();
  await hr.getByText("Allocation saved.").waitFor();
  const a=await login("joel");
  await visit(a,"Work","My leave");
  await button(a,"Request leave").click();
  await widths(a,"request");
  const year=(await a.locator("form input[type=date]").first().inputValue()).slice(0,4);
  const day=year+"-04-10";
  await a.locator("form input[type=date]").first().fill(day);
  await a.locator("form input[type=date]").last().fill(year+"-04-14");
  await button(a,"Send for approval").click();
  await a.getByText("Leave saved.").waitFor();
  const head=await login("ruth");
  await head.goto("/");await head.getByRole("link",{name:/^Leave requests\s*1$/}).waitFor();
  await visit(head,"People","Leave");
  await button(head,"Joel Okello").click();
  await button(head,"Approve").click();
  await head.getByText("Approve saved.").waitFor();
  active=hr;
  await button(hr,"Requests").click();
  await button(hr,"Refresh").click();
  await button(hr,"Joel Okello").click();
  await button(hr,"Approve").click();
  await hr.getByText("Approve saved.").waitFor();
  await visit(a,"Work","My attendance");
  await button(a,"Clock in").click();
  await button(a,"Clock out").waitFor();
  await widths(a,"register");
  await visit(hr,"People","Attendance");
  const charged=[10,11,12,13,14].map(d=>year+"-04-"+d).find(d=>![0,6].includes(new Date(d).getUTCDay()));
  await hr.locator('.time-book input[type=date]').fill(charged);
  await hr.getByText("On leave",{exact:true}).waitFor();
  await button(hr,"Timesheets").click();
  await hr.getByText("On leave",{exact:true}).first().waitFor();
  await button(hr,"Daily register").click();
  await button(hr,"Import biometric CSV").click();
  await hr.getByLabel("Device file").setInputFiles({name:"device.csv",mimeType:"text/csv",buffer:Buffer.from("no,day,startTime,finish\nEMP-0004,"+charged+",08:00,17:00")});
  await hr.getByText("Leave conflict",{exact:true}).waitFor();
  await button(hr,"Send for approval").click();
  await hr.getByText("Punches sent for independent review.").waitFor();
  await visit(head,"People","Duty roster");
  await button(head,"New shift").click();
  await widths(head,"shift");
  await button(head,"Create draft").click();
  await head.getByText("Shift saved.").waitFor();
  assert.deepEqual(errors,[]);
  console.log("Time and leave workflow passed");
}catch(e){console.error((await active.locator("body").innerText()).slice(0,900));throw e}
finally{await browser.close()}
