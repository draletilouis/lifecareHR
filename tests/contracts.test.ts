import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, expiryText } from "../src/shared/contracts.ts";
import { cleanFileName, sniffType } from "../src/server/fileTypes.ts";
import {
  actionAvailable,
  attachmentsVisible,
  canRunAction,
  fieldOf,
  fieldVisible,
  fieldWritable,
  isUnlocked,
  relationFor,
  tables,
} from "../src/shared/meta.ts";

const ctr = tables.contracts;
const action = (id: string) => ctr.actions!.find((a) => a.id === id)!;

test("addDays crosses months and years", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("expiry is described in plain words", () => {
  const today = "2026-12-18";
  const active = { status: "active", noExpiry: false };
  assert.equal(expiryText({ ...active, endDate: "2026-12-30" }, today), "Expires in 12 days");
  assert.equal(expiryText({ ...active, endDate: "2026-12-19" }, today), "Expires in 1 day");
  assert.equal(expiryText({ ...active, endDate: "2026-12-18" }, today), "Expires today");
  assert.equal(expiryText({ ...active, endDate: "2026-12-15" }, today), "Expired 3 days ago");
  assert.match(expiryText({ ...active, endDate: "2027-06-30" }, today), /^Until /);
  assert.equal(expiryText({ ...active, noExpiry: true, endDate: null }, today), "No end date");
  assert.equal(expiryText({ status: "draft", endDate: "2026-12-15" }, today), "Not active yet");
  assert.equal(expiryText({ status: "renewed" }, today), "Renewed");
});

test("a contract can only be edited while it is a draft", () => {
  assert.ok(isUnlocked(ctr, { status: "draft" }));
  assert.ok(!isUnlocked(ctr, { status: "active" }));
  const title = fieldOf(ctr, "title");
  assert.ok(fieldWritable("hr", ctr, title, false, { status: "draft" }));
  assert.ok(!fieldWritable("hr", ctr, title, false, { status: "active" }));
  assert.ok(!fieldWritable("hr", ctr, fieldOf(ctr, "status"), false, { status: "draft" }));
});

test("actions are offered only in the right status and to the right roles", () => {
  assert.ok(actionAvailable(action("activate"), { status: "draft" }));
  assert.ok(!actionAvailable(action("activate"), { status: "active" }));
  assert.ok(actionAvailable(action("renew"), { status: "active" }));
  assert.ok(!actionAvailable(action("terminate"), { status: "terminated" }));
  assert.ok(canRunAction("hr", ctr, action("activate")));
  assert.ok(!canRunAction("head", ctr, action("activate")));
  assert.ok(!canRunAction("staff", ctr, action("renew")));
});

test("the party lookup follows what the contract is with", () => {
  const party = fieldOf(ctr, "partyNo");
  assert.equal(relationFor(party, { partyType: "employee" })?.table, "employees");
  assert.equal(relationFor(party, { partyType: "contractor" })?.table, "contractors");
  assert.equal(relationFor(party, { partyType: "" }), undefined);
});

test("pay and files stay with HR and the person themself", () => {
  const amount = fieldOf(ctr, "amount");
  assert.ok(!fieldVisible("head", ctr, amount));
  assert.ok(fieldVisible("hr", ctr, amount));
  assert.ok(fieldVisible("staff", ctr, amount, true));
  assert.ok(!attachmentsVisible("head", ctr, false));
  assert.ok(attachmentsVisible("hr", ctr, false));
  assert.ok(attachmentsVisible("staff", ctr, true));
  assert.ok(attachmentsVisible("staff", tables.employees, true));
  assert.ok(!attachmentsVisible("head", tables.employees, false));
});

test("file types come from the content, not the name", () => {
  const pdf = Buffer.from("%PDF-1.7\n...");
  assert.equal(sniffType(pdf, "contract.pdf")?.contentType, "application/pdf");
  assert.equal(sniffType(pdf, "contract.exe")?.ext, "pdf");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(sniffType(png, "x.png")?.ext, "png");
  assert.equal(sniffType(Buffer.from("<html><script>alert(1)</script>"), "fake.pdf"), undefined);
  assert.equal(sniffType(Buffer.from("MZ\x90\x00"), "setup.pdf"), undefined);
});

test("file names are cleaned and given the real extension", () => {
  assert.equal(cleanFileName("../../etc/passwd.pdf", "pdf"), "passwd.pdf");
  assert.equal(cleanFileName("C:\\Users\\x\\Signed contract.exe", "pdf"), "Signed contract.pdf");
  assert.equal(cleanFileName('a<b>:"c".pdf', "pdf"), "abc.pdf");
  assert.equal(cleanFileName(".pdf", "pdf"), "file.pdf");
});

test("a contractor contract is never someone's own, even with a matching number", async () => {
  const { isOwnRecord } = await import("../src/shared/meta.ts");
  const joel = { employeeNo: "EMP-0004" };
  assert.ok(isOwnRecord(joel, ctr, { partyType: "employee", partyNo: "EMP-0004" }));
  assert.ok(!isOwnRecord(joel, ctr, { partyType: "contractor", partyNo: "EMP-0004" }));
});
