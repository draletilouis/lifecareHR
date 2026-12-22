// Only run against a disposable local sample server.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)("playwright");
const port=Number(process.env.LIFECARE_TEST_PORT);
assert(port>0&&port<65536);
const browser=await chromium.launch({channel:"chrome"});
const base="http://saas.localhost:"+port;
const page=await browser.newPage({baseURL:base});
page.setDefaultTimeout(15000);
const password="Lifecare-demo-2026";
const signIn=async(code,email)=>{
  await page.locator('[name="organisation"]').fill(code);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
};
try{
  await page.goto("/signin",{timeout:60000});
  assert.equal(await page.title(),"Sign in · Lefori");
  assert(!/Life Care|Lifecare|Nile Clinic/.test(await page.locator("body").innerText()));
  await page.getByLabel("Organisation code").waitFor();
  for(const width of [1280,320]){
    await page.setViewportSize({width,height:800});
    assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await page.screenshot({path:".data/portal-"+width+".png"});
  }
  await signIn("unknown","alice@example.test");
  await page.getByText(/Check your organisation code/).waitFor();
  await signIn("NILE","alice@example.test");
  await page.waitForURL(base+"/");
  await page.locator(".lc-brand").getByText("Nile Clinic").or(page.locator(".lc-brand").filter({hasText:"Nile Clinic"})).first().waitFor();
  assert.match(await page.title(),/Nile Clinic/);
  await page.reload();
  await page.locator(".lc-brand").waitFor();
  await page.request.post("/api/auth/signout");
  // The page may already be sending itself to sign-in after a refused background request.
  await page.goto("/").catch(e=>{if(!/ERR_ABORTED|interrupted/.test(e.message))throw e;});
  await page.waitForURL(base+"/signin");
  await signIn("lifecare","daniel@example.test");
  await page.waitForURL(base+"/");
  await page.locator(".lc-brand").filter({hasText:"Life Care Hospital"}).waitFor();
  await page.goto("http://nile.localhost:"+port+"/signin");
  assert.equal(await page.locator('[name="organisation"]').count(),0);
  assert.equal(await page.title(),"Sign in · Lefori");
  assert.equal(await page.getByRole("heading",{level:1}).innerText(),"Lefori");
  console.log("Shared and dedicated sign-in, two organisations, wrong code, sign-out, reload and mobile passed");
}finally{await browser.close()}
