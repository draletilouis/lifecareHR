// Run only against a fresh, disposable demo database.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const port = Number(process.env.LIFECARE_TEST_PORT);
assert(Number.isInteger(port) && port > 0 && port < 65536);
const baseURL = "http://127.0.0.1:" + port;
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({channel: process.env.LIFECARE_TEST_BROWSER || "chrome"});
const errors = [];
async function login(name) {
  const page = await browser.newPage({baseURL});
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("/signin");
  await page.getByText("Local test accounts", {exact:true}).waitFor();
  await page.locator('input[type="email"]').fill(name+"@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("heading", { name: "Activities", exact: true }).waitFor();
  return page;
}
try {
  const admin = await login("daniel");
  await admin.getByRole("button", {name:"More actions"}).click();
  await admin.getByRole("menuitem", {name:"Manage modules"}).click();
  const module = admin.locator(".ws-module").filter({hasText:"Tasks & Inquiries"});
  async function toggle(enable) {
    await module.getByRole("button",{name:enable ? "Add" : "Remove",exact:true}).click();
    await Promise.all([admin.waitForEvent("load"),module.getByText(enable ? "Confirm addition" : "Confirm removal").click()]);
    await module.getByText(enable ? "Enabled" : "Available",{exact:true}).waitFor();
  }
  await module.getByText("Enabled",{exact:true}).waitFor();
  await toggle(false);
  await toggle(true);
  await admin.goto("/p/tasks");
  await admin.getByText("New task or inquiry").click();
  await admin.getByLabel("Subject").fill("Check stock");
  await admin.locator("select[name=assignee]").selectOption({label:"Joel Okello"});
  await admin.getByText("Send",{exact:true}).click();
  await admin.getByText("Activity",{exact:true}).waitFor();
  const staff = await login("joel");
  await staff.goto("/p/tasks");
  await staff.locator(".ws-list button").first().click();
  await staff.getByLabel("Response or reason").fill("Count confirmed");
  await staff.getByText("Submit for approval").click();
  await staff.getByText("Count confirmed",{exact:true}).first().waitFor();
  await admin.goto("/p/tasks?view=Review");
  await admin.locator(".ws-list button").first().click();
  await admin.getByText("Approve & close").click();
  await admin.getByText("Reopen",{exact:true}).waitFor();
  const access = () => staff.evaluate(async () => (await fetch("/api/tasks")).status);
  assert.equal(await access(),200);
  await admin.goto("/p/modules");
  await toggle(false);
  assert.equal(await access(),403);
  await toggle(true);
  assert.deepEqual(errors,[]);
  console.log("Passed module activation, assignment, submission, approval and revocation.");
} finally {
  await browser.close();
}
