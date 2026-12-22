// Read-only survey on a disposable sample server.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
const {chromium}=createRequire(import.meta.url)("playwright");
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const browser=await chromium.launch({channel:"chrome"});
const issues=[],metrics=new Set(),screens=new Set();
const page=await browser.newPage({baseURL:"http://127.0.0.1:"+port});
page.setDefaultTimeout(90000);
page.on("pageerror",e=>issues.push(e.message));
async function audit(name){
  screens.add(name);
  for(const width of [1366,768,320]){
    await page.setViewportSize({width,height:850});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const {failures,commands}=await page.evaluate(()=>{
      const failures=[],commands=[];
      for(const el of document.querySelectorAll("body,main,.pc,.iv,.workspace,.iv-body,.lc-header,.lc-nav,.iv-bar,[role=toolbar],.ws-bar,button")){
        const box=el.getBoundingClientRect();
        if(!box.width || !el.checkVisibility() || el.closest("details:not([open]) > :not(summary)"))continue;
        const label=el.getAttribute("aria-label")||el.innerText.trim().slice(0,32);
        if(el.scrollWidth>el.clientWidth+2&&!el.closest("table"))failures.push("overflow "+el.tagName+" "+label);
        if(el.tagName!=="BUTTON")continue;
        if(!label&&!el.title&&!el.getAttribute("aria-labelledby")&&![...el.labels??[]].some(l=>l.textContent.trim()))failures.push("unnamed "+el.outerHTML.slice(0,70));
        if(el.closest("[role=toolbar]"))commands.push([Math.round(box.height),getComputedStyle(el).fontSize].join("/"));
        if(!el.closest("table,.iv-scroll,.lc-nav")&&(box.x< -1||box.right>innerWidth+1))failures.push("offscreen "+label);
      }
      return {failures,commands};
    });
    for(const m of commands){
      metrics.add(width+" "+m);
      if(m!==(width===320?"38/13px":"34/13px"))issues.push([name,width,"unexpected toolbar "+m]);
    }
    for(const f of new Set(failures))issues.push([name,width,f]);
    if(process.env.FINANCE_SCREENSHOTS&&width!==768)await page.screenshot({path:".data/design-"+name+width+".png"});
  }
  await page.setViewportSize({width:1366,height:850});
}
async function login(name){
  await page.locator('input[type="email"]').fill(name+"@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
}
try{
  await page.goto("/signin",{timeout:60000});
  await page.locator('input[type="email"]').waitFor();
  await audit("signin");
  await login("daniel");
  await page.getByRole("heading", { name: "Activities", exact: true }).waitFor();
  await audit("home");
  const routes="employees departments employment-history contracts employee-contracts vendor-contracts vendors tasks transfers supplies expenses cashbook deposits cashflow attendance leave roster performance recruitment lifecycle payroll payslips inventory purchases sales deals restaurant signatures communications reports enterprise linked-transfers finance modules users no-series change-log".split(" ");
  for(const route of routes){
    console.log(route);
    await page.goto("/p/"+route);
    await page.locator("main h1").first().waitFor();
    await page.locator("main").evaluate(async el=>{await document.fonts.ready;});
    await audit(route);
    if(route==="tasks"){
      await page.getByRole("button",{name:"Refresh",exact:true}).click();
      await page.getByRole("button",{name:/^Inquiries ·/}).click();
      await page.getByRole("button",{name:"New task or inquiry",exact:true}).click();
      await page.locator(".ws-detail").waitFor();
      assert.equal(await page.locator('select[name="kind"]').inputValue(),"Inquiry");
      await audit("task-form");
      await page.getByRole("button",{name:"Close panel",exact:true}).click();
      await page.keyboard.press("Alt+q");
      const input=page.getByRole("combobox",{name:"Tell me what you want to do"});
      for(const term of ["Expense claims","Transfers","Sales returns","Services","Cashbook","Deposits","Cash flow","Department supplies"]){
        await input.fill(term);
        await page.getByRole("option",{name:new RegExp(term,"i")}).first().waitFor();
      }
      await input.press("Enter");
      await page.waitForURL("**/p/supplies");
    }
    if(route==="sales"){
      const limits=page.locator("summary").filter({hasText:"Discount limits"});
      await limits.click();
      await page.getByRole("button",{name:"Save limits"}).waitFor();
      await audit("sales-discount-limits");
      await limits.click();
    }
    if(["inventory","sales","purchases","finance","payroll","attendance","leave","roster"].includes(route)){
      const tabs=page.locator(".iv > nav button");
      for(let i=1;i<await tabs.count();i++){
        await tabs.nth(i).click();
        await page.locator(".iv > nav button[aria-pressed=true]").filter({hasText:await tabs.nth(i).innerText()}).first().waitFor();
        await audit(route+"-"+i);
      }
    }
  }
  for(const card of ["employee","user","contract","vendor","department","no-series-card"]){
    await page.goto("/p/"+card+"/new");
    await page.locator(".lc-page h1").first().waitFor();
    if(card==="contract")await page.getByRole("combobox",{name:/Contract with/}).waitFor();
    await audit(card+"-card");
  }
  for(const view of ["ledger","aging","periods","bank","payments","filing"]){
    await page.goto("/p/finance?view="+view);
    await page.locator(".fn-pages [aria-current=page]").waitFor();
    await audit("finance-"+view);
  }
  await page.goto("/platform");
  await login("platform");
  await page.locator(".pc-row").first().waitFor();
  await audit("platform");
  console.log(screens.size,"screens. Command sizes",Array.from(metrics),"issues",JSON.stringify(issues.slice(0,25)));
  assert.equal(issues.length,0);
}finally{console.log(page.url());await browser.close()}
