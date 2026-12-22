import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import * as schema from "../src/db/schema.ts";
import type { Db } from "../src/db/client.ts";
import { ensureTenant, inTenant } from "../src/db/tenancy.ts";
import { databaseReady } from "../src/db/ready.ts";
import { seedTenant } from "../src/db/seed.ts";
import { changeModule, settings } from "../src/server/modules.ts";
import { readPerformance, updatePerformance } from "../src/server/performance.ts";
import { applyPublicly, openings, readRecruitment, updateRecruitment } from "../src/server/recruitment.ts";
import { readLifecycle, updateLifecycle } from "../src/server/lifecycle.ts";
import { hrQueue } from "../src/server/hrReports.ts";
import { buildReport } from "../src/server/reports.ts";
import { updateTime } from "../src/server/time.ts";
import { addDays, criteriaScore, goalScore, measureProgress, rate } from "../src/shared/hr.ts";
import { kampalaToday } from "../src/shared/validate.ts";
import type { SessionUser } from "../src/shared/meta.ts";

const today = kampalaToday(), year = today.slice(0, 4);

async function world() {
  const pg = new PGlite(), database = drizzle(pg, { schema });
  await migrate(database, { migrationsFolder: "drizzle" });
  const db = database as unknown as Db;
  const tenant = async (slug: string) => {
    const t = await ensureTenant(db, { slug, name: slug.toUpperCase() });
    await inTenant(db, t.id, async tx => { await seedTenant(tx, {}); await tx.insert(schema.departments).values([{ code: "OPD", name: "Outpatient" }, { code: "LAB", name: "Laboratory" }]); });
    return t;
  };
  const alpha = await tenant("alpha"), beta = await tenant("beta");
  let n = 0;
  async function person(t: typeof alpha, name: string, role: string, department = "OPD", manager = "") {
    const no = "E" + String(++n).padStart(3, "0");
    return inTenant(db, t.id, async tx => {
      const [e] = await tx.insert(schema.employees).values({ no, firstName: name, fullName: name, jobTitle: "Nurse", departmentCode: department, managerNo: manager, employmentDate: "2020-01-01" }).returning();
      const [u] = await tx.insert(schema.users).values({ fullName: name, email: name.toLowerCase() + "@example.test", role, employeeNo: no }).returning();
      return { id: u.id, employee: e.id, no, tenant: t };
    });
  }
  type P = Awaited<ReturnType<typeof person>>;
  const run = <R>(p: P, fn: (tx: Db, u: SessionUser) => Promise<R>) => inTenant(db, p.tenant.id, async tx => {
    const [u] = await tx.select().from(schema.users).where(eq(schema.users.id, p.id)), [e] = await tx.select().from(schema.employees).where(eq(schema.employees.no, u.employeeNo)), config = await settings(tx);
    return fn(tx, { id: u.id, fullName: u.fullName, email: u.email, role: u.role as SessionUser["role"], inventoryRole: "", financeRole: "", payrollRole: "", tenantId: p.tenant.id, tenantName: p.tenant.name, modules: config.enabled, moduleRevision: config.revision, employeeNo: u.employeeNo || null, departmentCode: e?.departmentCode ?? null });
  });
  const does = (fn: (tx: Db, u: SessionUser, input: Record<string, unknown>) => Promise<{ id: string }>) => (p: P, action: string, data: object = {}) => run(p, (tx, u) => fn(tx, u, { action, ...data }));
  return { pg, db, alpha, beta, person, run, perform: does(updatePerformance), recruit: does(updateRecruitment), cycle: does(updateLifecycle) };
}

test("a review moves from goals to a shared result, and nobody decides their own", async () => {
  const { pg, alpha, beta, person, run, perform } = await world();
  try {
    const hana = await person(alpha, "Hana", "hr", "LAB"), hugo = await person(alpha, "Hugo", "hr", "LAB"), head = await person(alpha, "Hilda", "head"), nurse = await person(alpha, "Nora", "staff"), peer = await person(alpha, "Pete", "staff"), other = await person(beta, "Otto", "hr");
    const card = [{ name: "Quality", weight: 60 }, { name: "Teamwork", weight: 40 }], base = { name: "Year " + year, starts: year + "-01-01", ends: year + "-12-31", goalShare: 50 };
    await assert.rejects(perform(head, "Cycle", { ...base, criteria: card }), /Only HR/);
    await assert.rejects(perform(hana, "Cycle", { ...base, criteria: [{ name: "Quality", weight: 60 }] }), /add up to 100/);
    const { id: cycleId } = await perform(hana, "Cycle", { ...base, criteria: card });
    const goal = { cycleId, employee: nurse.employee, title: "Shorter queue", due: year + "-06-30", weight: 100, kind: "KPI", measures: [{ name: "Waiting time", unit: "min", start: 60, target: 30 }] };
    await assert.rejects(perform(peer, "Goal", goal), /people you manage/);
    await assert.rejects(perform(nurse, "Goal", { ...goal, due: "2019-01-01" }), /inside the cycle/);
    const mine = await perform(nurse, "Goal", goal), goals = async (p = nurse) => (await run(p, readPerformance)).goals;
    assert.equal((await goals())[0].status, "Proposed");
    await assert.rejects(perform(nurse, "Agree", { id: mine.id, revision: 0 }), /manager or HR/);
    assert.equal((await run(head, hrQueue)).performance, 1);
    await perform(head, "Agree", { id: mine.id, revision: 0 });
    await assert.rejects(perform(nurse, "Goal", { ...goal, id: mine.id, revision: 1, title: "Easier" }), /Ask your manager/);
    await perform(nurse, "Progress", { id: mine.id, revision: 1, current: ["45"], note: "New triage desk" });
    assert.equal((await goals())[0].progress, 50);
    assert.equal((await goals(peer)).length, 0); assert.equal((await run(other, readPerformance)).cycles.length, 0);

    await perform(hana, "Start", { id: cycleId });
    await assert.rejects(perform(hana, "Start", { id: cycleId }), /already has a review/);
    await assert.rejects(perform(hana, "Cycle", { ...base, id: cycleId, revision: 0, criteria: [{ name: "Quality", weight: 100 }] }), /fixed/);
    const review = async (p: typeof nurse) => (await run(p, readPerformance)).reviews.find(r => r.employee === nurse.employee)!;
    let r = await review(nurse);
    await perform(nurse, "Self", { id: r.id, revision: 0, scores: { c1: 5 }, comment: "Draft" });
    assert.equal((await review(head)).self, null, "a draft is private");
    await assert.rejects(perform(nurse, "Self", { id: r.id, revision: 1, scores: { c1: 5 }, comment: "x", submit: true }), /Score every line/);
    await perform(nurse, "Self", { id: r.id, revision: 1, scores: { c1: 5, c2: 5 }, comment: "A good year", submit: true });
    await assert.rejects(perform(nurse, "Assess", { id: r.id, revision: 2, scores: { c1: 5, c2: 5 }, comment: "x", submit: true }), /your own review/);
    await perform(head, "Assess", { id: r.id, revision: 2, scores: { c1: 4, c2: 3 }, comment: "Steady", submit: true });
    r = await review(nurse);
    assert.equal(r.manager, null); assert.equal(r.result, null, "hidden until shared");
    await assert.rejects(perform(nurse, "Progress", { id: mine.id, revision: 2, current: ["30"], note: "x" }), /fixed/);
    await assert.rejects(perform(head, "Share", { id: r.id, revision: 3 }), /Only HR/);
    await perform(hana, "Return", { id: r.id, revision: 3, note: "Add an example" });
    await perform(hana, "Assess", { id: r.id, revision: 4, scores: { c1: 4, c2: 4 }, comment: "Better", submit: true });
    await assert.rejects(perform(hana, "Share", { id: r.id, revision: 5 }), /Someone else in HR/);
    await perform(hugo, "Share", { id: r.id, revision: 5 });
    r = await review(nurse);
    assert.deepEqual(r.result, { criteria: 4, goals: 3, goalShare: 50, rating: 3.5 });
    await perform(nurse, "Acknowledge", { id: r.id, revision: 6, response: "Thank you" });

    // HR cannot see the result of their own review early either.
    const own = (await run(hana, readPerformance)).reviews.find(x => x.own)!;
    await perform(hugo, "Skip self", { id: own.id, revision: 0, note: "On leave" });
    await perform(hugo, "Assess", { id: own.id, revision: 1, scores: { c1: 1, c2: 1 }, comment: "Weak", submit: true });
    assert.equal((await run(hana, readPerformance)).reviews.find(x => x.own)!.manager, null);
    await assert.rejects(perform(hana, "Share", { id: own.id, revision: 2 }), /your own review/);
    await assert.rejects(run(await person(alpha, "Ada", "admin"), (tx, u) => changeModule(tx, u, { id: "performance", enabled: false, revision: u.moduleRevision })), /Close the review cycle/);
    await perform(hugo, "Close", { id: cycleId, revision: 0, note: "Done" });
    const after = (await run(hana, readPerformance)).reviews;
    assert.equal(after.find(x => x.own)!.status, "Cancelled"); assert.equal(after.find(x => x.own)!.manager, null); assert.equal(after.find(x => x.id === r.id)!.status, "Acknowledged");
    const log = await run(hana, tx => tx.select().from(schema.changeLogEntries).where(eq(schema.changeLogEntries.tableId, "performance")));
    assert.ok(!/Weak|Steady|Thank you|A good year/.test(JSON.stringify(log)));
  } finally { await pg.close(); }
});

test("someone applies in public, is interviewed and hired by two people, and nothing else is public", async () => {
  const { pg, db, alpha, beta, person, run, recruit, cycle } = await world();
  try {
    const hana = await person(alpha, "Hana", "hr"), hugo = await person(alpha, "Hugo", "hr"), head = await person(alpha, "Lena", "head", "LAB"), panel = await person(alpha, "Paul", "staff"), nurse = await person(alpha, "Nora", "staff"), stranger = await person(beta, "Otto", "hr");
    const draft = { title: "Lab assistant", departmentCode: "LAB", employment: "Permanent", places: 1, description: "Help in the laboratory", requirements: "Diploma", closesOn: addDays(today, 14) };
    await assert.rejects(recruit(nurse, "Vacancy", draft), /HR manages/);
    await assert.rejects(recruit(head, "Vacancy", { ...draft, departmentCode: "OPD" }), /their own department/);
    const v = await recruit(head, "Vacancy", draft);
    assert.equal((await run(hana, hrQueue)).recruitment, 1);
    await assert.rejects(recruit(head, "Open", { id: v.id, revision: 0, isPublic: true }), /Only HR/);
    await recruit(hana, "Open", { id: v.id, revision: 0 });
    assert.deepEqual((await openings(db, "alpha"))!.vacancies, [], "open inside is not public");
    const me = { vacancy: v.id, name: "Ruth Ann Okello", email: "ruth@example.test", phone: "0700", letter: "I would like to apply", consent: "on" };
    await assert.rejects(applyPublicly(db, "alpha", me), /not open/);
    await recruit(hana, "Open", { id: v.id, revision: 1, isPublic: true });
    const page = (await openings(db, "alpha"))!;
    assert.deepEqual(Object.keys(page.vacancies[0]).sort(), ["closesOn", "department", "description", "employment", "id", "no", "places", "requirements", "title"]);
    assert.equal(await openings(db, "nobody"), null);
    await assert.rejects(applyPublicly(db, "beta", me), /not open/, "a vacancy belongs to one organisation");
    await assert.rejects(applyPublicly(db, "alpha", { ...me, consent: "" }), /Agree/);
    await assert.rejects(applyPublicly(db, "alpha", me, async () => { throw new Error("disk full"); }), /disk full/);
    await applyPublicly(db, "alpha", me);
    await assert.rejects(applyPublicly(db, "alpha", { ...me, email: "RUTH@example.test" }), /already an application/);
    const extra = await recruit(hana, "Application", { vacancyId: v.id, name: "Sam", email: "sam@example.test", phone: "0701" });

    const list = async (p = hana) => (await run(p, readRecruitment)).applications, ruth = async (p = hana) => (await list(p)).find(a => a.name.startsWith("Ruth"))!;
    assert.equal((await list(nurse)).length + (await list(head)).length + (await list(stranger)).length, 0);
    let a = await ruth();
    await assert.rejects(recruit(hana, "Offer", { id: a.id, revision: a.revision, jobTitle: "Assistant", departmentCode: "LAB", startsOn: today }), /interview score/);
    const past = new Date(Date.now() + 10_800_000 - 3_600_000).toISOString().slice(0, 16);
    await recruit(hana, "Interview", { id: a.id, revision: a.revision, at: past, place: "Board room", panel: [panel.id, hana.id] });
    a = await ruth();
    const key = a.interviews[0].key;
    await recruit(hana, "Score", { id: a.id, key, score: 4, recommend: "Yes", note: "Strong" });
    const seen = await ruth(panel);
    assert.equal(seen.email, ""); assert.equal(seen.interviews[0].scores.length, 0, "scores before seeing others'");
    await assert.rejects(recruit(nurse, "Score", { id: a.id, key, score: 1, note: "x" }), /not found/);
    await recruit(panel, "Score", { id: a.id, key, score: 5, recommend: "Yes", note: "Excellent" });
    a = await ruth();
    await recruit(hana, "Offer", { id: a.id, revision: a.revision, jobTitle: "Lab assistant", departmentCode: "LAB", startsOn: today });
    a = await ruth();
    await assert.rejects(recruit(hana, "Hire", { id: a.id, revision: a.revision }), /Someone else in HR/);
    await recruit(hugo, "Hire", { id: a.id, revision: a.revision });
    const staff = await run(hana, tx => tx.select().from(schema.employees)), made = staff.find(e => e.lastName === "Okello")!;
    assert.equal(made.middleName, "Ann"); assert.equal(made.departmentCode, "LAB"); assert.equal((await run(hana, readRecruitment)).vacancies[0].status, "Filled");
    assert.equal((await openings(db, "alpha"))!.vacancies.length, 0);
    const joining = (await run(hana, readLifecycle)).cases;
    assert.equal(joining.length, 1); assert.equal(joining[0].kind, "Joining"); assert.ok(joining[0].steps.length > 5);
    const step = joining[0].steps.find(s => s.owner === "Manager")!;
    await assert.rejects(cycle(panel, "Step", { id: joining[0].id, revision: 0, key: step.key, done: true }), /not found/);
    await cycle(head, "Step", { id: joining[0].id, revision: 0, key: step.key, done: true });
    await assert.rejects(cycle(head, "Step", { id: joining[0].id, revision: 1, key: joining[0].steps.find(s => s.owner === "HR")!.key, done: true }), /belongs to HR/);

    // The other applicant is turned down and later erased.
    await assert.rejects(recruit(hana, "Erase", { id: extra.id, revision: 0 }), /Only a rejected/);
    await recruit(hana, "Stage", { id: extra.id, revision: 0, stage: "Rejected", note: "Position filled" });
    await recruit(hana, "Erase", { id: extra.id, revision: 1 });
    const all = JSON.stringify([await list(), await run(hana, tx => tx.select().from(schema.changeLogEntries))]);
    assert.ok(!all.includes("sam@example.test"));
  } finally { await pg.close(); }
});

test("a resignation ends employment only when everything is done", async () => {
  const { pg, alpha, person, run, cycle } = await world();
  try {
    const hana = await person(alpha, "Hana", "hr"), hugo = await person(alpha, "Hugo", "hr"), head = await person(alpha, "Hilda", "head"), nurse = await person(alpha, "Nora", "staff"), peer = await person(alpha, "Pete", "staff");
    const find = async (p: typeof nurse) => (await run(p, readLifecycle)).cases.find(c => c.employee === nurse.employee);
    await assert.rejects(cycle(nurse, "Resign", { day: "2020-01-01", letter: "Bye" }), /from today/);
    const first = await cycle(nurse, "Resign", { day: today, letter: "Moving to another town" });
    await assert.rejects(cycle(nurse, "Resign", { day: today, letter: "Again" }), /already open/);
    await cycle(nurse, "Withdraw", { id: first.id, revision: 0 });
    const { id } = await cycle(nurse, "Resign", { day: today, letter: "Moving to another town" });
    assert.equal(await run(peer, readLifecycle).then(d => d.cases.length), 0);
    const open = (p: typeof nurse) => run(p, readLifecycle).then(d => d.cases.find(c => c.id === id)!);
    assert.equal((await open(head)).letter, ""); assert.equal((await open(head)).reason, "");
    assert.equal((await run(hana, hrQueue)).lifecycle, 1);
    await assert.rejects(cycle(nurse, "Accept", { id, revision: 0, day: today }), /Only HR/);
    await cycle(hana, "Accept", { id, revision: 0, day: today });
    await assert.rejects(cycle(nurse, "Withdraw", { id, revision: 1 }), /not accepted/);
    await cycle(nurse, "Interview", { id, revision: 1, answers: { why: "Family", improve: "Rota" } });
    assert.equal((await open(head)).interview, null); assert.equal((await open(hana)).interview!.answers.why, "Family");
    await assert.rejects(cycle(hana, "Finish", { id, revision: 2 }), /still open/);
    let c = await open(hana);
    for (const s of c.steps) await cycle(hana, "Step", { id, revision: (c = await open(hana)).revision, key: s.key, done: true });
    c = await open(hana);
    assert.equal(c.account, true, "HR is told the sign-in account is still active");
    await cycle(hana, "Finish", { id, revision: c.revision });
    const [e] = await run(hana, tx => tx.select().from(schema.employees).where(eq(schema.employees.id, nurse.employee)));
    assert.equal(e.status, "terminated"); assert.equal(e.terminationDate, today);
    const history = await run(hana, tx => tx.select().from(schema.employmentHistory).where(eq(schema.employmentHistory.employeeNo, nurse.no)));
    assert.match(history[0].newValue, /Resignation/);
    void find;
    // HR does not process their own departure, and a future last day waits.
    const later = await cycle(hugo, "Resign", { day: addDays(today, 30), letter: "New post" });
    await assert.rejects(cycle(hugo, "Accept", { id: later.id, revision: 0, day: today }), /Someone else in HR/);
    await assert.rejects(run(await person(alpha, "Ada", "admin"), (tx, u) => changeModule(tx, u, { id: "lifecycle", enabled: false, revision: u.moduleRevision })), /Finish or cancel/);
    await cycle(hana, "Template", { kind: "Leaving", steps: [{ title: "Keys back", owner: "HR", days: 0 }] });
    await cycle(hana, "Accept", { id: later.id, revision: 0, day: addDays(today, 30) });
    const h = (await run(hana, readLifecycle)).cases.find(x => x.id === later.id)!;
    assert.deepEqual(h.steps.map(s => [s.title, s.due]), [["Keys back", addDays(today, 30)]]);
    await cycle(hana, "Step", { id: later.id, revision: 1, key: h.steps[0].key, done: true });
    await assert.rejects(cycle(hana, "Finish", { id: later.id, revision: 2 }), /on or after the last day/);
  } finally { await pg.close(); }
});

test("HR reports show leave left and every approval that waits", async () => {
  const { pg, alpha, person, run, cycle, recruit } = await world();
  try {
    const hana = await person(alpha, "Hana", "hr"), nurse = await person(alpha, "Nora", "staff"), head = await person(alpha, "Lena", "head", "LAB"), time = (p: typeof nurse, body: object) => run(p, (tx, u) => updateTime(tx, u, body as Record<string, unknown>));
    await time(hana, { action: "Allocation", year, label: "Annual", units: 21, employee: nurse.employee, note: "Year" });
    // A Monday this year, whichever day the test runs.
    let monday = addDays(today, 7); while (new Date(monday).getUTCDay() !== 1) monday = addDays(monday, 1);
    if (monday.slice(0, 4) !== year) { monday = year + "-11-02"; while (new Date(monday).getUTCDay() !== 1) monday = addDays(monday, 1); }
    await time(nurse, { action: "Leave", employee: nurse.employee, label: "Annual", day: monday, end: addDays(monday, 2) });
    const report = (id: string, p = hana) => run(p, (tx, u) => buildReport(tx, u, id, today, today));
    assert.deepEqual((await report("leave-balances")).rows.find(r => r[0] === nurse.no && r[3] === "Annual"), [nurse.no, "Nora", "OPD", "Annual", 21, 0, 3, 18]);
    await cycle(nurse, "Resign", { day: today, letter: "Bye" });
    await recruit(head, "Vacancy", { title: "Lab assistant", departmentCode: "LAB", employment: "Permanent", places: 1, description: "x", closesOn: today });
    assert.deepEqual((await report("pending-approvals")).rows.map(r => r[1]).sort(), ["Joining & leaving", "Leave", "Recruitment"]);
    await assert.rejects(report("pending-approvals", nurse), /not available/);
  } finally { await pg.close(); }
});

test("scores and progress", () => {
  assert.equal(measureProgress({ start: 60, target: 30, current: 45 }), 50); assert.equal(measureProgress({ start: 0, target: 10, current: 15 }), 100); assert.equal(measureProgress({ start: 10, target: 20, current: 5 }), 0);
  assert.equal(goalScore([{ status: "Proposed", weight: 100, progress: 100 }]), null);
  assert.equal(goalScore([{ status: "Agreed", weight: 3, progress: 100 }, { status: "Agreed", weight: 1, progress: 0 }]), 4);
  assert.equal(criteriaScore([{ key: "a", name: "", weight: 70 }, { key: "b", name: "", weight: 30 }], { a: 5, b: 1 }), 3.8);
  assert.deepEqual(rate([{ key: "a", name: "", weight: 100 }], { a: 4 }, [], 60), { criteria: 4, goals: null, goalShare: 0, rating: 4 });
});

test("the health check needs the newest migration of this version, and accepts a newer database", async () => {
  const pg = new PGlite(), db = drizzle(pg, { schema }) as unknown as Db;
  await assert.rejects(databaseReady(db));
  await migrate(drizzle(pg, { schema }), { migrationsFolder: "drizzle" });
  assert.equal(await databaseReady(db), true);
  assert.equal(await databaseReady(db, 1), true);
  await pg.query("delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations)");
  assert.equal(await databaseReady(db), false);
});
