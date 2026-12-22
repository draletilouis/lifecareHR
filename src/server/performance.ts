import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { performanceCycles, performanceGoals, performanceReviews } from "../db/schema.ts";
import { goalKinds, measured, rate, reviewOpen, type Assessment, type Criterion, type Measure } from "../shared/hr.ts";
import type { SessionUser } from "../shared/meta.ts";
import { UserError } from "./errors.ts";
import { calendarDay, oneOf, sameRevision, text, validId, whole, type Input } from "./input.ts";
import { guard, settings } from "./modules.ts";
import { event, logHr, staffOf } from "./staff.ts";

type Review = typeof performanceReviews.$inferSelect;
const number = (v: unknown) => {
  if (!/^-?\d{1,9}(\.\d{1,3})?$/.test(String(v ?? ""))) throw new UserError("Enter numbers with up to three decimal places.");
  return Number(v);
};

async function context(db: Db, user: SessionUser, changing = false) {
  if (changing) await settings(db, true);
  await guard(db, user, "performance");
  await guard(db, user, "employees");
  const who = await staffOf(db, user);
  if (!who.hr && !who.me) throw new UserError("Link your user to an employee first.", 403);
  return who;
}

export async function readPerformance(db: Db, user: SessionUser) {
  const { staff, me, hr, manages } = await context(db, user);
  const mine = staff.filter(e => e.id === me?.id || manages(e.id)), ids = mine.map(e => e.id), name = (id: string) => staff.find(e => e.id === id)?.name ?? "";
  const cycles = await db.select().from(performanceCycles).orderBy(desc(performanceCycles.starts));
  const goals = ids.length ? await db.select().from(performanceGoals).where(inArray(performanceGoals.employee, ids)).orderBy(performanceGoals.createdAt) : [];
  const reviews = ids.length ? await db.select().from(performanceReviews).where(inArray(performanceReviews.employee, ids)).orderBy(desc(performanceReviews.updatedAt)) : [];
  return {
    hr, me: me?.id ?? "", people: mine.map(e => ({ id: e.id, no: e.no, name: e.name, department: e.department, active: e.status === "active", manage: manages(e.id) })), cycles,
    goals: goals.map(g => ({ ...g, person: name(g.employee), can: manages(g.employee) })),
    reviews: reviews.map(r => {
      const own = r.employee === me?.id, shared = ["Shared", "Acknowledged"].includes(r.status);
      // Nobody sees their own result before it is shared, HR included, and a reviewer sees the self assessment once it is sent.
      return { ...r, person: name(r.employee), can: manages(r.employee), own, self: own || r.self?.submitted ? r.self : null, manager: own && !shared ? null : r.manager, result: own && !shared ? null : r.result,
        reviewerId: undefined, reviewedByMe: r.reviewerId === user.id, history: own && !shared ? r.history.map(h => ({ ...h, note: h.by === user.fullName ? h.note : "" })) : r.history };
    }),
  };
}

function scorecard(v: unknown): Criterion[] {
  if (!Array.isArray(v) || !v.length || v.length > 12) throw new UserError("Add 1 to 12 scorecard lines.");
  const list = v.map((c, i) => ({ key: "c" + (i + 1), name: text(c?.name, 100), weight: whole(c?.weight, 1, 100, "Give each scorecard line a weight from 1 to 100.") }));
  if (list.reduce((n, c) => n + c.weight, 0) !== 100) throw new UserError("Scorecard weights must add up to 100.");
  if (new Set(list.map(c => c.name.toLowerCase())).size !== list.length) throw new UserError("Name each scorecard line once.");
  return list;
}

export async function updatePerformance(db: Db, user: SessionUser, input: Input) {
  const who = await context(db, user, true), { me, hr, person, manages } = who, action = text(input.action, 20);
  const needHr = () => { if (!hr) throw new UserError("Only HR can do this.", 403); };
  const cycleOf = async (id: unknown, open = true) => {
    const [c] = validId(id) ? await db.select().from(performanceCycles).where(eq(performanceCycles.id, id)) : [];
    if (!c) throw new UserError("Choose a review cycle.");
    if (open && c.status !== "Open") throw new UserError("This review cycle is closed.", 409);
    return c;
  };

  if (action === "Cycle") {
    needHr();
    const starts = calendarDay(input.starts), ends = calendarDay(input.ends);
    if (starts >= ends) throw new UserError("The cycle must end after it starts.");
    const values = { name: text(input.name, 80), starts, ends, goalShare: whole(input.goalShare, 0, 100, "Enter how much goals count, from 0 to 100."), criteria: scorecard(input.criteria) };
    const same = (await db.select().from(performanceCycles)).find(c => c.name.toLowerCase() === values.name.toLowerCase());
    if (same && same.id !== input.id) throw new UserError("A cycle with this name exists.", 409);
    if (input.id === undefined) {
      const [c] = await db.insert(performanceCycles).values(values).returning();
      await logHr(db, user, "performance", c, c.name, action, "", "Open");
      return { id: c.id };
    }
    const c = await cycleOf(input.id);
    sameRevision(c, input);
    const [started] = await db.select({ id: performanceReviews.id }).from(performanceReviews).where(eq(performanceReviews.cycleId, c.id)).limit(1);
    const fixed = (x: { goalShare: number; criteria: Criterion[] }) => JSON.stringify([x.goalShare, x.criteria.map(k => [k.name, k.weight])]);
    if (started && fixed(c) !== fixed(values)) throw new UserError("Reviews have started, so the scorecard and the share of goals are fixed.", 409);
    await db.update(performanceCycles).set({ ...values, revision: c.revision + 1, updatedAt: new Date() }).where(eq(performanceCycles.id, c.id));
    await logHr(db, user, "performance", c, c.name, action, c.name, values.name);
    return { id: c.id };
  }
  if (action === "Start") {
    needHr();
    const c = await cycleOf(input.id), department = text(input.department ?? "", 20, false);
    const have = new Set((await db.select({ e: performanceReviews.employee }).from(performanceReviews).where(eq(performanceReviews.cycleId, c.id))).map(r => r.e));
    const list = who.staff.filter(e => e.status === "active" && !have.has(e.id) && (!department || e.department === department));
    if (!list.length) throw new UserError("Everyone active already has a review in this cycle.", 409);
    await db.insert(performanceReviews).values(list.map(e => ({ cycleId: c.id, employee: e.id, status: "Self assessment", history: [event(user, "Started")] })));
    await logHr(db, user, "performance", c, c.name, "Start reviews", "", list.length + (list.length === 1 ? " person" : " people"));
    return { id: c.id };
  }
  if (action === "Close") {
    needHr();
    const c = await cycleOf(input.id), note = text(input.note, 250);
    sameRevision(c, input);
    // Results that were never shared stay unshared. The person is told the review was cancelled, not what was in it.
    for (const r of await db.select().from(performanceReviews).where(eq(performanceReviews.cycleId, c.id)))
      if (reviewOpen(r.status)) await db.update(performanceReviews).set({ status: "Cancelled", history: [...r.history, event(user, "Cancelled", "The cycle was closed")], revision: r.revision + 1, updatedAt: new Date() }).where(eq(performanceReviews.id, r.id));
    await db.update(performanceCycles).set({ status: "Closed", revision: c.revision + 1, updatedAt: new Date() }).where(eq(performanceCycles.id, c.id));
    await logHr(db, user, "performance", c, c.name, "Close", "Open", "Closed · " + note);
    return { id: c.id };
  }

  const reviewFor = async (cycleId: string, employee: string) => (await db.select().from(performanceReviews).where(and(eq(performanceReviews.cycleId, cycleId), eq(performanceReviews.employee, employee))).for("update"))[0] as Review | undefined;
  // Goals stop moving once the manager has scored them, so the result keeps the figures it was based on.
  const goalsOpen = async (cycleId: string, employee: string) => {
    const r = await reviewFor(cycleId, employee);
    if (r && !["Self assessment", "Manager review"].includes(r.status)) throw new UserError("The review is past the manager's stage, so its goals are fixed.", 409);
  };
  if (action === "Goal") {
    let old: typeof performanceGoals.$inferSelect | undefined;
    if (input.id !== undefined) {
      [old] = validId(input.id) ? await db.select().from(performanceGoals).where(eq(performanceGoals.id, input.id)).for("update") : [];
      if (!old) throw new UserError("Goal not found.", 404);
      sameRevision(old, input);
    }
    const e = person(old?.employee ?? input.employee), own = e.id === me?.id;
    if (!own && !manages(e.id)) throw new UserError("You can set goals for yourself and the people you manage.", 403);
    if (own && old && old.status !== "Proposed") throw new UserError("Ask your manager to change an agreed goal.", 403);
    if (old && !["Proposed", "Agreed"].includes(old.status)) throw new UserError("A cancelled goal cannot be edited.", 409);
    if (!old && e.status !== "active") throw new UserError("Choose an active employee.");
    const c = await cycleOf(old?.cycleId ?? input.cycleId);
    await goalsOpen(c.id, e.id);
    const kind = oneOf(input.kind, goalKinds, "Choose a type of goal."), due = calendarDay(input.due);
    if (due < c.starts || due > c.ends) throw new UserError("Choose a due date inside the cycle, " + c.starts + " to " + c.ends + ".");
    const given = Array.isArray(input.measures) ? input.measures.slice(0, 7) : [];
    if (given.length > 6 || (kind !== "Goal" && !given.length)) throw new UserError(kind === "KPI" ? "A KPI needs a measure." : "Add 1 to 6 key results.");
    if (kind === "KPI" && given.length > 1) throw new UserError("A KPI has one measure. Use an OKR for several.");
    const measures: Measure[] = kind === "Goal" ? [] : given.map((m, i) => ({ name: text(m?.name, 120), unit: text(m?.unit ?? "", 20, false), start: number(m?.start), target: number(m?.target), current: old?.measures[i]?.name === m?.name ? old!.measures[i].current : number(m?.start) }));
    if (measures.some(m => m.start === m.target)) throw new UserError("The target must differ from the start.");
    const values = { kind, due, measures, title: text(input.title, 160), detail: text(input.detail ?? "", 1000, false), weight: whole(input.weight, 1, 100, "Enter a weight from 1 to 100."), progress: kind === "Goal" ? old?.kind === "Goal" ? old.progress : 0 : measured(measures) };
    if (old) {
      await db.update(performanceGoals).set({ ...values, history: [...old.history, event(user, "Edited")], revision: old.revision + 1, updatedAt: new Date() }).where(eq(performanceGoals.id, old.id));
      return { id: old.id };
    }
    const status = own ? "Proposed" : "Agreed";
    const [g] = await db.insert(performanceGoals).values({ ...values, cycleId: c.id, employee: e.id, status, history: [event(user, status === "Agreed" ? "Set" : "Proposed")] }).returning();
    await logHr(db, user, "performance", g, e.no + " goal", action, "", status);
    return { id: g.id };
  }
  if (["Agree", "Cancel goal", "Progress"].includes(action)) {
    const [g] = validId(input.id) ? await db.select().from(performanceGoals).where(eq(performanceGoals.id, input.id)).for("update") : [];
    const own = g?.employee === me?.id;
    if (!g || (!own && !manages(g.employee))) throw new UserError("Goal not found.", 404);
    sameRevision(g, input);
    await cycleOf(g.cycleId);
    await goalsOpen(g.cycleId, g.employee);
    const save = async (values: Partial<typeof g>, note = "") => {
      await db.update(performanceGoals).set({ ...values, history: [...g.history, event(user, action, note)], revision: g.revision + 1, updatedAt: new Date() }).where(eq(performanceGoals.id, g.id));
      if (values.status) await logHr(db, user, "performance", g, person(g.employee).no + " goal", action, g.status, values.status);
      return { id: g.id };
    };
    if (action === "Progress") {
      if (g.status !== "Agreed") throw new UserError("Record progress once the goal is agreed.", 409);
      const note = text(input.note, 500);
      if (g.kind === "Goal") { const progress = whole(input.progress, 0, 100, "Enter progress from 0 to 100."); return save({ progress }, g.progress + "% to " + progress + "% · " + note); }
      const current = Array.isArray(input.current) ? input.current : [];
      if (current.length !== g.measures.length) throw new UserError("Enter where each measure stands.");
      const measures = g.measures.map((m, i) => ({ ...m, current: number(current[i]) })), progress = measured(measures);
      return save({ measures, progress }, g.progress + "% to " + progress + "% · " + note);
    }
    if (own && !(action === "Cancel goal" && g.status === "Proposed")) throw new UserError("Your manager or HR decides this.", 403);
    if (action === "Agree") {
      if (g.status !== "Proposed") throw new UserError("This goal is already decided.", 409);
      return save({ status: "Agreed" });
    }
    if (g.status === "Cancelled") throw new UserError("This goal is already cancelled.", 409);
    return save({ status: "Cancelled" }, text(input.note, 250));
  }

  const [r] = validId(input.id) ? await db.select().from(performanceReviews).where(eq(performanceReviews.id, input.id)).for("update") : [];
  const own = !!r && r.employee === me?.id;
  if (!r || (!own && !manages(r.employee))) throw new UserError("Review not found.", 404);
  sameRevision(r, input);
  const c = await cycleOf(r.cycleId, action !== "Acknowledge"), key = person(r.employee).no + " " + c.name;
  const save = async (values: Partial<Review>, note = "") => {
    await db.update(performanceReviews).set({ ...values, history: [...r.history, event(user, action === "Self" ? values.status ? "Self assessment" : "Self assessment draft" : action === "Assess" ? values.status ? "Assessment" : "Assessment draft" : action, note)], revision: r.revision + 1, updatedAt: new Date() }).where(eq(performanceReviews.id, r.id));
    if (values.status) await logHr(db, user, "performance", r, key, action, r.status, values.status);
    return { id: r.id };
  };
  const at = (status: string) => { if (r.status !== status) throw new UserError("This review is at " + r.status + ". Refresh and try again.", 409); };
  const assess = (submitted: boolean): Assessment => {
    const given = (input.scores ?? {}) as Record<string, unknown>, scores: Record<string, number> = {};
    for (const k of c.criteria) if (submitted || given[k.key]) scores[k.key] = whole(given[k.key], 1, 5, "Score every line from 1 to 5.");
    return { scores, comment: text(input.comment ?? "", 3000, submitted), by: user.fullName, at: new Date().toISOString(), submitted };
  };
  const goalsNow = () => db.select().from(performanceGoals).where(and(eq(performanceGoals.cycleId, c.id), eq(performanceGoals.employee, r.employee)));

  if (action === "Self") {
    if (!own) throw new UserError("Only the employee writes the self assessment.", 403);
    at("Self assessment");
    const self = assess(input.submit === true);
    return save({ self, ...self.submitted && { status: "Manager review" } });
  }
  if (action === "Acknowledge") {
    if (!own) throw new UserError("Only the employee can acknowledge this.", 403);
    at("Shared");
    return save({ status: "Acknowledged", response: text(input.response ?? "", 2000, false) });
  }
  if (own) throw new UserError("Someone else handles your own review.", 403);
  if (action === "Skip self") {
    at("Self assessment");
    return save({ status: "Manager review" }, text(input.note, 250));
  }
  if (action === "Assess") {
    at("Manager review");
    const manager = assess(input.submit === true);
    if (!manager.submitted) return save({ manager });
    return save({ manager, reviewerId: user.id, result: rate(c.criteria, manager.scores, await goalsNow(), c.goalShare), status: "HR check" });
  }
  needHr();
  if (action === "Cancel review") {
    if (!reviewOpen(r.status)) throw new UserError("This review is finished.", 409);
    return save({ status: "Cancelled" }, text(input.note, 250));
  }
  at("HR check");
  if (r.reviewerId === user.id) throw new UserError("Someone else in HR checks a review you scored.", 403);
  if (action === "Return") return save({ status: "Manager review", result: null }, text(input.note, 500));
  if (action === "Share") return save({ status: "Shared" });
  throw new UserError("Action unavailable for this review.", 409);
}

/** What waits for this person, shown on Home. */
export async function performanceQueue(db: Db, user: SessionUser) {
  const { reviews, goals, cycles, hr } = await readPerformance(db, user), open = (id: string) => cycles.some(c => c.id === id && c.status === "Open");
  return reviews.filter(r => r.own ? ["Self assessment", "Shared"].includes(r.status) && (r.status === "Shared" || open(r.cycleId)) : r.status === "Manager review" && r.can || r.status === "HR check" && hr && !r.reviewedByMe).length
    + goals.filter(g => g.can && g.status === "Proposed" && open(g.cycleId)).length;
}
