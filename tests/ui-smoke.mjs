// Run against a disposable sample database with Playwright available to Node.
// LIFECARE_TEST_PORT=3212 node tests/ui-smoke.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const port = Number(process.env.LIFECARE_TEST_PORT);
assert(Number.isInteger(port) && port > 0 && port < 65536, "Set LIFECARE_TEST_PORT to the isolated demo port.");
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch({ channel: process.env.LIFECARE_TEST_BROWSER || "chrome" });
try {
  const page = await browser.newPage({ baseURL: "http://127.0.0.1:" + port });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const button = name => page.getByRole("button", { name, exact: true });
  const rows = page.locator("tbody tr");
  await page.goto("/signin");
  await page.getByText("Local test accounts", { exact: true }).waitFor();
  await page.locator('input[type="email"]').fill("daniel@example.test");
  await page.locator('input[type="password"]').fill("Lifecare-demo-2026");
  await button("Sign in").click();
  await page.getByRole("heading", { name: "Activities", exact: true }).waitFor();
  const activities = page.getByRole("heading", {name: "Activities", exact: true}).locator("xpath=../..");
  const expired = activities.getByRole("link", {name: /Expired contracts/});
  assert.equal(await expired.getAttribute("href"), "/p/contracts?f.status=active&f.endDate=past");
  assert.equal(await expired.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(26, 56, 98)");
  assert.equal(await activities.getByRole("link").count(), 7);
  await page.getByRole("table", {name:"Contracts requiring attention"}).waitFor();
  const panel = page.locator(".lc-flyout:visible");
  for (const width of [1366, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const bar of ["header", "nav[aria-label=Main]"]) {
      assert(await page.locator(bar).evaluate(el => el.scrollWidth <= el.clientWidth), bar + " overflow at " + width);
    }
    await button("People").click();
    for (const label of ["Records", "Actions", "Setup"]) {
      await panel.getByRole("heading", { name: label }).waitFor();
    }
    const bounds = await panel.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= width + 1, "People menu outside screen");
    await panel.getByRole("link", { name: "Employees", exact: true }).click();
    await page.waitForURL("**/p/employees");
    await rows.first().waitFor();
    await button("Settings").click();
    await page.getByRole("menuitem", { name: "Views and columns" }).click();
    await page.getByRole("dialog").waitFor();
    await button("Close").click();
    await button("Notifications").click();
    await page.getByRole("menuitem", { name: /Expiring in 30 days/ }).click();
    await page.waitForURL("**/p/contracts?f.status=active&f.endDate=next30");
    await button("All menus").click();
    await panel.getByRole("link", { name: "Users", exact: true }).click();
    await page.waitForURL("**/p/users");
    await button("Search pages and actions").click();
    const search = page.getByRole("dialog").locator("input");
    await search.fill("departments");
    await search.press("Enter");
    await page.waitForURL("**/p/departments");
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await page.waitForURL("**/");
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  console.log("Passed desktop, tablet and mobile navigation.");
  await button("New").click();
  await page.getByRole("menuitem", { name: "New employee", exact: true }).click();
  const first = page.getByLabel(/First name/).first();
  await first.click();
  await first.fill("Incomplete");
  await first.press("Tab");
  await page.getByText("Not created yet").waitFor();
  assert(page.url().endsWith("/employee/new"));
  page.once("dialog", dialog => dialog.accept());
  await page.getByText("Home", { exact: true }).click();
  await page.waitForURL("**/");

  await page.goto("/p/contracts?f.status=active");
  await rows.first().waitFor();
  await button("View").waitFor();
  await button("Actions").click();
  assert(await page.getByRole("menuitem", { name: /^Delete/ }).isDisabled());
  await page.keyboard.press("Escape");
  await page.getByLabel("Contracts lines").press("Control+Delete");
  assert.equal(await page.getByRole("dialog").count(), 0);

  for (const width of [390, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/p/employees?f.status=active");
    await rows.first().waitFor();
    assert.equal(await page.locator("aside").count(), 0);
    await button("Filter").click();
    await button("Done").click();
    await button("Details").click();
    await button("Hide FactBox pane").click();
    await button("Edit").click();
    await page.getByLabel("Back", { exact: true }).click();
    await page.waitForURL("**/employees?*");
  }

  // Emulate the API's maximum page size without adding hundreds of real records.
  for (const total of [501, 1001]) {
    const pattern = "**/api/t/departments?*";
    await page.route(pattern, async route => {
      const query = new URL(route.request().url()).searchParams;
      if (query.get("limit") === "0") {
        assert.equal(query.has("f.name"), false);
        return route.fulfill({ json: { total: total + 1, rows: [] } });
      }
      assert.equal(query.get("f.name"), "Sample");
      const start = Number(query.get("offset"));
      const length = Math.min(500, Number(query.get("limit")), total - start);
      const records = Array.from({ length }, (_, i) => ({
        id: String(start + i), code: "QA" + (start + i), name: "Sample",
      }));
      await route.fulfill({ json: { total, rows: records } });
    });
    await page.goto("/p/departments?f.name=Sample");
    for (let i = 100; i < total; i += 100) {
      await button("Load more").click();
      await rows.nth(i).waitFor();
    }
    assert.equal(await rows.count(), total);
    await page.getByText(total + " of " + (total + 1) + " departments", {exact:true}).waitFor();
    const download = page.waitForEvent("download");
    await page.getByRole("toolbar").getByRole("button", { name: "More actions", exact:true }).click();
    await page.getByRole("menuitem", { name: "Export CSV", exact:true }).click();
    const csv = await readFile(await (await download).path(), "utf8");
    const lines = csv.split("\n").slice(1);
    assert.equal(lines.length, total);
    assert.equal(new Set(lines).size, total);
    await page.unroute(pattern);
  }
  assert.deepEqual(errors, []);
  console.log("Passed employee creation, contract locks, compact layouts, pagination and CSV export.");
} finally {
  await browser.close();
}
