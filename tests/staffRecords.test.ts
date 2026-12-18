import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword, passwordProblem, verifyPassword } from "../src/server/password.ts";
import { validateField } from "../src/shared/validate.ts";
import { canDelete, canInsert, fieldOf, fieldVisible, fieldWritable, isOwnRecord, tables } from "../src/shared/meta.ts";

const emp = tables.employees;
const f = (n: string) => fieldOf(emp, n);

test("passwords are salted and verify only with the right password", async () => {
  const a = await hashPassword("correct horse battery");
  const b = await hashPassword("correct horse battery");
  assert.notEqual(a, b);
  assert.ok(await verifyPassword("correct horse battery", a));
  assert.ok(!(await verifyPassword("wrong password!", a)));
  assert.ok(!(await verifyPassword("anything at all", "")));
});

test("weak passwords are refused", () => {
  assert.match(passwordProblem("short") ?? "", /at least 10/);
  assert.match(passwordProblem("aaaaaaaaaaaa") ?? "", /repeated/);
  assert.equal(passwordProblem("Lifecare-demo-2026"), undefined);
});

test("field checks for the new types", () => {
  assert.equal(validateField(f("status"), "Suspended").value, "suspended");
  assert.ok(validateField(f("status"), "on holiday").error);
  assert.equal(validateField(f("employmentDate"), "2026-02-28").value, "2026-02-28");
  assert.ok(validateField(f("employmentDate"), "2026-02-30").error);
  assert.equal(validateField(f("workEmail"), " Grace.Atim@Example.test ").value, "grace.atim@example.test");
  assert.ok(validateField(f("workEmail"), "grace@").error);
  assert.ok(validateField(f("workPhone"), "call me").error);
  assert.equal(validateField(f("departmentCode"), "nursing").value, "NURSING");
});

test("department heads never see personal or identity details of their team", () => {
  for (const n of ["personalPhone", "homeAddress", "birthDate", "nationalId", "bankAccountNo"]) {
    assert.equal(fieldVisible("head", emp, f(n)), false, n);
  }
  assert.equal(fieldVisible("head", emp, f("workPhone")), true);
  assert.equal(fieldVisible("hr", emp, f("bankAccountNo")), true);
});

test("staff see and edit only what is theirs", () => {
  const me = { employeeNo: "EMP-0004" };
  const mine = { no: "EMP-0004" };
  const other = { no: "EMP-0005" };
  assert.ok(isOwnRecord(me, emp, mine));
  assert.ok(!isOwnRecord(me, emp, other));
  assert.ok(fieldVisible("staff", emp, f("bankAccountNo"), true));
  assert.ok(fieldWritable("staff", emp, f("personalPhone"), true));
  assert.ok(!fieldWritable("staff", emp, f("personalPhone"), false));
  assert.ok(!fieldWritable("staff", emp, f("jobTitle"), true));
  assert.ok(!fieldWritable("staff", emp, f("bankAccountNo"), true));
  assert.ok(!canInsert("staff", emp));
});

test("only administrators delete employees; HR terminates them instead", () => {
  assert.ok(canDelete("admin", emp));
  assert.ok(!canDelete("hr", emp));
  assert.ok(canInsert("hr", emp));
  assert.ok(!fieldWritable("hr", emp, f("no"), false));
});

test("every menu entry opens a page the role may read", async () => {
  const { roles, pages, accessTo } = await import("../src/shared/meta.ts");
  for (const role of Object.values(roles)) {
    for (const area of role.areas) {
      for (const item of [...area.items, ...(area.setup ?? []), ...(area.reports ?? [])]) {
        const page = pages[item.page];
        assert.ok(page, `${role.id}: ${item.page} is not a page`);
        assert.ok(accessTo(role.id, page.table), `${role.id} cannot read ${item.caption}`);
      }
    }
  }
});
