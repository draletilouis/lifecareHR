import { and, count, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { lifecycleCases, lifecycleTemplates, users } from "../db/schema.ts";
import { addDays, caseOpen, defaultSteps, exitQuestions, exitReasons, stepOwners, type Step, type TemplateStep } from "../shared/hr.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { calendarDay, futureDay, oneOf, sameRevision, text, validId, type Input } from "./input.ts";
import { guard, settings } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { endEmployment, event, logHr, staffOf } from "./staff.ts";

type Case = typeof lifecycleCases.$inferSelect;
const kinds = ["Joining", "Leaving"] as const;

async function context(db: Db, user: SessionUser, changing = false) {
  if (changing) await settings(db, true);
  await guard(db, user, "lifecycle");
  await guard(db, user, "employees");
  const who = await staffOf(db, user);
  if (!who.hr && !who.me) throw new UserError("Link your user to an employee first.", 403);
  return who;
}
const templateOf = async (db: Db, kind: string): Promise<TemplateStep[]> => (await db.select().from(lifecycleTemplates).where(eq(lifecycleTemplates.kind, kind)))[0]?.steps ?? defaultSteps[kind];
const checklist = async (db: Db, kind: string, day: string): Promise<Step[]> => (await templateOf(db, kind)).map(s => ({ key: crypto.randomUUID(), title: s.title, owner: s.owner, due: addDays(day, s.days), done: null }));

/** Opens a case with its checklist. Also used when recruitment hires someone. */
export async function startCase(db: Db, user: SessionUser, c: { employee: string; employeeNo: string; kind: string; reason: string; day: string; letter?: string; status?: string }) {
  const [open] = await db.select({ no: lifecycleCases.no }).from(lifecycleCases).where(and(eq(lifecycleCases.employee, c.employee), eq(lifecycleCases.kind, c.kind), inArray(lifecycleCases.status, ["Requested", "Open"]))).limit(1);
  if (open) throw new UserError(open.no + " is already open for this employee.", 409);
  const status = c.status ?? "Open";
  const [made] = await db.insert(lifecycleCases).values({ no: await getNextNo(db, "LIFECYCLE"), employee: c.employee, kind: c.kind, reason: c.reason, letter: c.letter ?? "", day: c.day, status,
    steps: status === "Open" ? await checklist(db, c.kind, c.day) : [], history: [event(user, status === "Open" ? "Started" : "Resigned")] }).returning();
  await logHr(db, user, "lifecycle", made, made.no + " " + c.employeeNo, "Start", "", c.kind + " · " + status);
  return { id: made.id };
}

export async function readLifecycle(db: Db, user: SessionUser) {
  const { staff, me, hr, leads } = await context(db, user);
  const all = (await db.select().from(lifecycleCases).orderBy(desc(lifecycleCases.createdAt))).filter(c => hr || c.employee === me?.id || leads(c.employee));
  const accounts = hr ? await db.select({ no: users.employeeNo }).from(users).where(eq(users.blocked, false)) : [];
  return {
    hr, me: me?.id ?? "", today: kampalaToday(), canResign: !!me && me.status !== "terminated" && !all.some(c => c.employee === me.id && c.kind === "Leaving" && caseOpen(c.status)),
    people: hr ? staff.filter(e => e.status !== "terminated").map(e => ({ id: e.id, no: e.no, name: e.name })) : [],
    templates: hr ? { Joining: await templateOf(db, "Joining"), Leaving: await templateOf(db, "Leaving") } : null,
    cases: all.map(c => {
      const e = staff.find(x => x.id === c.employee), own = c.employee === me?.id;
      // A manager sees that someone is leaving and what is left to do, not the letter, the reason or the exit interview.
      const open = hr || own;
      return { ...c, person: e?.name ?? "", personNo: e?.no ?? "", job: e?.job ?? "", own, manager: leads(c.employee), account: hr && accounts.some(a => a.no === e?.no), reason: open || c.kind === "Joining" ? c.reason : "", letter: open ? c.letter : "", interview: open ? c.interview : null,
        history: open ? c.history : c.history.map(h => ({ ...h, note: "" })) };
    }),
  };
}

export async function updateLifecycle(db: Db, user: SessionUser, input: Input) {
  const { me, hr, person, leads } = await context(db, user, true), action = text(input.action, 20), today = kampalaToday();
  const needHr = () => { if (!hr) throw new UserError("Only HR can do this.", 403); };
  if (action === "Resign") {
    if (!me || me.status === "terminated") throw new UserError("Only a current employee can resign.", 403);
    return startCase(db, user, { employee: me.id, employeeNo: me.no, kind: "Leaving", reason: "Resignation", day: futureDay(input.day, "Choose your last working day from today."), letter: text(input.letter, 4000), status: "Requested" });
  }
  if (action === "Template") {
    needHr();
    const kind = oneOf(input.kind, kinds, "Choose a checklist.");
    if (!Array.isArray(input.steps) || !input.steps.length || input.steps.length > 40) throw new UserError("Add 1 to 40 steps.");
    const steps = input.steps.map(s => {
      const days = Number(s?.days);
      if (!Number.isInteger(days) || Math.abs(days) > 365 || String(s?.days ?? "").trim() === "") throw new UserError("Enter whole days, from -365 to 365.");
      return { title: text(s?.title, 160), owner: oneOf(s?.owner, stepOwners, "Choose who does each step."), days };
    });
    await db.insert(lifecycleTemplates).values({ kind, steps }).onConflictDoUpdate({ target: [lifecycleTemplates.tenantId, lifecycleTemplates.kind], set: { steps, updatedAt: new Date() } });
    await logHr(db, user, "lifecycle", { id: user.tenantId }, kind + " checklist", action, "", steps.length + " steps");
    return { id: "" };
  }
  if (action === "Start") {
    needHr();
    const e = person(input.employee), kind = oneOf(input.kind, kinds, "Choose joining or leaving."), day = calendarDay(input.day);
    if (e.status === "terminated") throw new UserError("This employee has already left.", 409);
    if (kind === "Leaving" && e.id === me?.id) throw new UserError("Someone else in HR handles your own leaving. Send a resignation instead.", 403);
    return startCase(db, user, { employee: e.id, employeeNo: e.no, kind, day, reason: kind === "Leaving" ? oneOf(input.reason, exitReasons, "Choose the reason.") : "New employee" });
  }

  const [c] = validId(input.id) ? await db.select().from(lifecycleCases).where(eq(lifecycleCases.id, input.id)).for("update") : [];
  const own = !!c && c.employee === me?.id, manager = !!c && leads(c.employee);
  if (!c || !(hr || own || manager)) throw new UserError("Record not found.", 404);
  sameRevision(c, input);
  const save = async (values: Partial<Case>, note = "") => {
    await db.update(lifecycleCases).set({ ...values, history: [...c.history, event(user, action, note)], revision: c.revision + 1, updatedAt: new Date() }).where(eq(lifecycleCases.id, c.id));
    if (values.status) await logHr(db, user, "lifecycle", c, c.no + " " + person(c.employee).no, action, c.status, values.status);
    return { id: c.id };
  };
  const other = () => { needHr(); if (own && c.kind === "Leaving") throw new UserError("Someone else in HR handles your own leaving.", 403); };
  if (!caseOpen(c.status)) throw new UserError("This record is closed.", 409);
  if (action === "Withdraw") {
    if (!own || c.status !== "Requested") throw new UserError("Only a resignation that HR has not accepted can be withdrawn.", 409);
    return save({ status: "Withdrawn" }, text(input.note ?? "", 250, false));
  }
  if (action === "Cancel") { other(); return save({ status: "Cancelled" }, text(input.note, 250)); }
  if (action === "Accept") {
    other();
    if (c.status !== "Requested") throw new UserError("This resignation is already accepted.", 409);
    const day = calendarDay(input.day);
    return save({ status: "Open", day, steps: await checklist(db, "Leaving", day) }, "Last day " + day);
  }
  if (c.status !== "Open") throw new UserError("Accept the resignation first.", 409);
  if (action === "Step") {
    const step = c.steps.find(s => s.key === input.key);
    if (!step) throw new UserError("Step not found.", 404);
    if (!(hr || (step.owner === "Manager" && manager) || (step.owner === "Employee" && own))) throw new UserError("This step belongs to " + (step.owner === "HR" ? "HR" : "the " + step.owner.toLowerCase()) + ".", 403);
    const done = input.done === true ? { by: user.fullName, at: new Date().toISOString(), note: text(input.note ?? "", 250, false) } : null;
    return save({ steps: c.steps.map(s => s === step ? { ...s, done } : s) }, (done ? "Done: " : "Reopened: ") + step.title);
  }
  if (action === "Interview") {
    if (c.kind !== "Leaving" || !(hr || own)) throw new UserError("The exit interview is between the employee and HR.", 403);
    const given = (input.answers ?? {}) as Record<string, unknown>, answers = Object.fromEntries(exitQuestions.map(([k]) => [k, text(given[k] ?? "", 2000, false)]));
    if (!Object.values(answers).some(Boolean)) throw new UserError("Answer at least one question.");
    return save({ interview: { answers, by: user.fullName, at: new Date().toISOString() } });
  }
  needHr();
  if (action === "Add step") {
    if (c.steps.length >= 60) throw new UserError("This checklist is full.");
    return save({ steps: [...c.steps, { key: crypto.randomUUID(), title: text(input.title, 160), owner: oneOf(input.owner, stepOwners, "Choose who does the step."), due: calendarDay(input.due), done: null }] });
  }
  if (action === "Finish") {
    other();
    const left = c.steps.filter(s => !s.done).length;
    if (left) throw new UserError(left + (left === 1 ? " step is" : " steps are") + " still open.", 409);
    if (c.kind === "Leaving") {
      if (c.day > today) throw new UserError("Finish this on or after the last day, " + c.day + ".", 409);
      await endEmployment(db, user, c.employee, c.day, c.reason);
    }
    return save({ status: "Finished" });
  }
  throw new UserError("Action unavailable.", 409);
}

/** Resignations to accept and overdue steps this person owns. */
export async function lifecycleQueue(db: Db, user: SessionUser) {
  const { cases, hr, today } = await readLifecycle(db, user);
  return cases.filter(c => hr && !c.own && c.status === "Requested" || c.status === "Open" && c.steps.some(s => !s.done && s.due <= today && (s.owner === "HR" ? hr && !c.own : s.owner === "Manager" ? c.manager : c.own))).length;
}
export const openCases = async (db: Db) => (await db.select({ n: count() }).from(lifecycleCases).where(inArray(lifecycleCases.status, ["Requested", "Open"])))[0].n;
