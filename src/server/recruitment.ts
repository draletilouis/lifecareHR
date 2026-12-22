import { and, asc, count, desc, eq, gt, ne } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { applications, attachments, departments, lifecycleCases, users, vacancies } from "../db/schema.ts";
import { activeOrganisation, inTenant } from "../db/tenancy.ts";
import { applicationOpen, employmentTypes, isHr, vacancyVisible, type Interview } from "../shared/hr.ts";
import type { SessionUser } from "../shared/meta.ts";
import { kampalaToday } from "../shared/validate.ts";
import { UserError } from "./errors.ts";
import { calendarDay, futureDay, oneOf, sameRevision, text, validId, whole, type Input } from "./input.ts";
import { startCase } from "./lifecycle.ts";
import { guard, settings } from "./modules.ts";
import { getNextNo } from "./noSeries.ts";
import { event, hireEmployee, logHr } from "./staff.ts";

type Application = typeof applications.$inferSelect;
const emailShape = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const onPanel = (a: { interviews: Interview[] }, id: string) => a.interviews.some(i => !i.cancelled && i.panel.some(p => p.id === id));
/** HR runs recruitment. A head of department asks for a vacancy in their own department and sees its progress in numbers. */
const heads = (user: SessionUser, department: string) => user.role === "head" && !!user.departmentCode && user.departmentCode === department;

export async function readRecruitment(db: Db, user: SessionUser) {
  await guard(db, user, "recruitment");
  const hr = isHr(user), today = kampalaToday();
  const all = await db.select().from(vacancies).orderBy(desc(vacancies.createdAt)), everyone = await db.select().from(applications).orderBy(desc(applications.createdAt));
  const files = await db.select({ id: attachments.recordId, n: count() }).from(attachments).where(eq(attachments.tableId, "applications")).groupBy(attachments.recordId);
  const title = (id: string) => all.find(v => v.id === id)?.title ?? "";
  return {
    hr, head: user.role === "head" && !!user.departmentCode, today, me: user.id,
    vacancies: all.filter(v => hr || heads(user, v.departmentCode) || (v.status === "Open" && v.closesOn >= today))
      .map(v => ({ ...v, history: hr || heads(user, v.departmentCode) ? v.history : [], requestedBy: undefined,
        counts: hr || heads(user, v.departmentCode) ? Object.fromEntries([...new Set(everyone.filter(a => a.vacancyId === v.id).map(a => a.stage))].map(s => [s, everyone.filter(a => a.vacancyId === v.id && a.stage === s).length])) : {} })),
    applications: everyone.filter(a => hr || (applicationOpen(a.stage) && onPanel(a, user.id))).map(a => ({ ...a, vacancy: title(a.vacancyId), files: files.find(f => f.id === a.id)?.n ?? 0,
      // An interviewer sees what they need to interview, and scores before seeing what others gave.
      ...!hr && { email: "", phone: "", offer: null, history: [], interviews: a.interviews.filter(i => i.panel.some(p => p.id === user.id)).map(i => ({ ...i, scores: i.scores.filter(s => s.userId === user.id) })) },
      offer: hr && a.offer ? { ...a.offer, byId: "", mine: a.offer.byId === user.id } : null })),
    departments: hr || user.role === "head" ? await db.select({ code: departments.code, name: departments.name }).from(departments).where(eq(departments.blocked, false)).orderBy(asc(departments.code)) : [],
    people: hr ? await db.select({ id: users.id, name: users.fullName }).from(users).where(eq(users.blocked, false)).orderBy(asc(users.fullName)) : [],
  };
}

export async function applicationAttachment(db: Db, user: SessionUser, id: string, write: boolean) {
  await guard(db, user, "recruitment");
  const [a] = validId(id) ? await db.select().from(applications).where(eq(applications.id, id)) : [];
  if (!a || !(isHr(user) || (!write && applicationOpen(a.stage) && onPanel(a, user.id)))) throw new UserError("Application unavailable.", 404);
  return { key: a.no };
}

export async function updateRecruitment(db: Db, user: SessionUser, input: Input) {
  await settings(db, true);
  await guard(db, user, "recruitment");
  const action = text(input.action, 20), hr = isHr(user), today = kampalaToday();
  const needHr = () => { if (!hr) throw new UserError("Only HR can do this.", 403); };
  const department = async (v: unknown) => {
    const code = text(v ?? "", 20, false);
    if (code && !(await db.select({ c: departments.code }).from(departments).where(and(eq(departments.code, code), eq(departments.blocked, false))))[0]) throw new UserError("Choose a department.");
    return code;
  };
  const vacancyOf = async (id: unknown) => {
    const [v] = validId(id) ? await db.select().from(vacancies).where(eq(vacancies.id, id)).for("update") : [];
    if (!v) throw new UserError("Vacancy not found.", 404);
    return v;
  };

  if (["Vacancy", "Open", "Close"].includes(action)) {
    const v = input.id === undefined ? undefined : await vacancyOf(input.id);
    if (v) sameRevision(v, input);
    if (action === "Vacancy") {
      const code = await department(input.departmentCode);
      if (!hr && !(heads(user, code) && (!v || (v.requestedBy === user.id && v.status === "Requested")))) throw new UserError("HR manages vacancies. A head of department can request one for their own department.", 403);
      if (v && !["Requested", "Draft", "Open"].includes(v.status)) throw new UserError("A closed vacancy cannot be edited.", 409);
      const values = { title: text(input.title, 100), departmentCode: code, employment: oneOf(input.employment, employmentTypes, "Choose the type of employment."), places: whole(input.places, 1, 200, "Enter how many people to hire."),
        description: text(input.description, 4000), requirements: text(input.requirements ?? "", 4000, false), closesOn: v && input.closesOn === v.closesOn ? v.closesOn : futureDay(input.closesOn, "Choose a closing date from today.") };
      if (v) {
        await db.update(vacancies).set({ ...values, history: [...v.history, event(user, "Edited")], revision: v.revision + 1, updatedAt: new Date() }).where(eq(vacancies.id, v.id));
        return { id: v.id };
      }
      const status = hr ? "Draft" : "Requested";
      const [made] = await db.insert(vacancies).values({ ...values, status, no: await getNextNo(db, "VACANCY"), requestedBy: user.id, history: [event(user, status)] }).returning();
      await logHr(db, user, "recruitment", made, made.no, action, "", status);
      return { id: made.id };
    }
    needHr();
    if (!v) throw new UserError("Vacancy not found.", 404);
    const save = async (status: string, isPublic: boolean, note: string) => {
      await db.update(vacancies).set({ status, isPublic, history: [...v.history, event(user, action, note)], revision: v.revision + 1, updatedAt: new Date() }).where(eq(vacancies.id, v.id));
      await logHr(db, user, "recruitment", v, v.no, action, v.status, status + (isPublic ? " · public" : ""));
      return { id: v.id };
    };
    if (action === "Close") {
      if (["Closed", "Filled"].includes(v.status)) throw new UserError("This vacancy is already closed.", 409);
      return save("Closed", false, text(input.note, 250));
    }
    if (v.closesOn < today) throw new UserError("Move the closing date before opening this vacancy.", 409);
    if (v.status === "Filled") throw new UserError("Every place is filled. Create a new vacancy.", 409);
    return save("Open", input.isPublic === true, input.isPublic === true ? "Shown on the public careers page" : "Inside the organisation only");
  }
  if (action === "Application") {
    needHr();
    const v = await vacancyOf(input.vacancyId);
    if (v.status !== "Open") throw new UserError("Open the vacancy first.", 409);
    return add(db, v, input, "Added by HR", user);
  }

  const [a] = validId(input.id) ? await db.select().from(applications).where(eq(applications.id, input.id)).for("update") : [];
  if (!a || !(hr || (applicationOpen(a.stage) && onPanel(a, user.id)))) throw new UserError("Application not found.", 404);
  const save = async (values: Partial<Application>, note = "") => {
    await db.update(applications).set({ ...values, history: [...a.history, event(user, action, note)], revision: a.revision + 1, updatedAt: new Date() }).where(eq(applications.id, a.id));
    if (values.stage && values.stage !== a.stage) await logHr(db, user, "recruitment", a, a.no, action, a.stage, values.stage);
    return { id: a.id };
  };
  const slot = () => {
    const i = a.interviews.find(x => x.key === input.key);
    if (!i || i.cancelled) throw new UserError("Interview not found.", 404);
    return i;
  };
  if (action === "Score") {
    // The row is locked, so two interviewers can score at the same moment without losing one.
    const i = slot();
    if (!i.panel.some(p => p.id === user.id)) throw new UserError("Only the interview panel gives scores.", 403);
    if (!applicationOpen(a.stage)) throw new UserError("This application is closed.", 409);
    if (Date.parse(i.at) > Date.now()) throw new UserError("Score the interview after it starts.", 409);
    const score = { userId: user.id, by: user.fullName, score: whole(input.score, 1, 5, "Give a score from 1 to 5."), recommend: input.recommend === "Yes", note: text(input.note, 1000), at: new Date().toISOString() };
    return save({ interviews: a.interviews.map(x => x === i ? { ...x, scores: [...x.scores.filter(s => s.userId !== user.id), score] } : x) });
  }
  needHr();
  sameRevision(a, input);
  if (action === "Erase") {
    // For people who were not hired: keep that someone applied, not who.
    if (applicationOpen(a.stage) || a.stage === "Hired") throw new UserError("Only a rejected or withdrawn application can be erased.", 409);
    const [file] = await db.select({ id: attachments.id }).from(attachments).where(and(eq(attachments.tableId, "applications"), eq(attachments.recordId, a.id))).limit(1);
    if (file) throw new UserError("Remove the attached files first.", 409);
    await db.update(applications).set({ name: "Erased applicant", email: "", phone: "", letter: "", interviews: [], offer: null, history: [event(user, "Personal details erased")], revision: a.revision + 1, updatedAt: new Date() }).where(eq(applications.id, a.id));
    await logHr(db, user, "recruitment", a, a.no, action, a.stage, "Erased");
    return { id: a.id };
  }
  if (action === "Stage") {
    const to = oneOf(input.stage, ["New", "Shortlisted", "Rejected", "Withdrawn"] as const, "Choose a stage.");
    if (a.stage === "Hired" || a.stage === to || a.name === "Erased applicant") throw new UserError("This change is not available.", 409);
    return save({ stage: to, offer: null }, text(input.note ?? "", 500, ["Rejected", "Withdrawn"].includes(to)));
  }
  if (!applicationOpen(a.stage)) throw new UserError("This application is closed.", 409);
  if (action === "Interview") {
    if (a.stage === "Offer") throw new UserError("Withdraw the offer before another interview.", 409);
    const at = text(input.at, 16);
    if (!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(at) || !Number.isFinite(Date.parse(at + ":00+03:00"))) throw new UserError("Choose the interview date and time.");
    calendarDay(at.slice(0, 10));
    const ids = Array.isArray(input.panel) ? [...new Set(input.panel)] : [], known = await db.select({ id: users.id, name: users.fullName }).from(users).where(eq(users.blocked, false));
    const panel = known.filter(u => ids.includes(u.id));
    if (!panel.length || panel.length !== ids.length || panel.length > 10) throw new UserError("Choose 1 to 10 interviewers.");
    return save({ stage: "Interview", interviews: [...a.interviews, { key: crypto.randomUUID(), at: new Date(at + ":00+03:00").toISOString(), place: text(input.place, 160), panel, scores: [], cancelled: false }] }, panel.map(p => p.name).join(", "));
  }
  if (action === "Cancel interview") {
    const i = slot();
    if (i.scores.length) throw new UserError("This interview has scores, so it stays on record.", 409);
    return save({ interviews: a.interviews.map(x => x === i ? { ...x, cancelled: true } : x) }, text(input.note, 250));
  }
  const v = await vacancyOf(a.vacancyId);
  if (action === "Offer") {
    if (!a.interviews.some(i => i.scores.length)) throw new UserError("Record an interview score before making an offer.", 409);
    if (v.status !== "Open" && v.status !== "Closed") throw new UserError("Every place on this vacancy is filled.", 409);
    return save({ stage: "Offer", offer: { jobTitle: text(input.jobTitle, 100), departmentCode: await department(input.departmentCode), startsOn: calendarDay(input.startsOn), note: text(input.note ?? "", 500, false), byId: user.id, by: user.fullName, at: new Date().toISOString() } });
  }
  if (action === "Hire") {
    if (a.stage !== "Offer" || !a.offer) throw new UserError("Make an offer first.", 409);
    if (a.offer.byId === user.id) throw new UserError("Someone else in HR confirms an offer you made.", 403);
    const hired = (await db.select({ n: count() }).from(applications).where(and(eq(applications.vacancyId, v.id), eq(applications.stage, "Hired"))))[0].n;
    if (hired >= v.places) throw new UserError("Every place on this vacancy is filled.", 409);
    // Without the People module the decision is recorded here and no staff record is made.
    const made = user.modules.includes("people") ? await hireEmployee(db, user, { ...a.offer, name: a.name, email: a.email, phone: a.phone }) : null;
    if (made && user.modules.includes("lifecycle")) await startCase(db, user, { employee: made.id, employeeNo: made.no, kind: "Joining", reason: "New employee", day: a.offer.startsOn });
    if (hired + 1 >= v.places) await db.update(vacancies).set({ status: "Filled", isPublic: false, history: [...v.history, event(user, "Filled")], revision: v.revision + 1, updatedAt: new Date() }).where(eq(vacancies.id, v.id));
    return save({ stage: "Hired", employee: made?.id ?? null }, made ? "Employee " + made.no : "");
  }
  throw new UserError("Action unavailable for this application.", 409);
}

async function add(db: Db, v: typeof vacancies.$inferSelect, input: Input, source: string, by: { fullName: string }) {
  const name = text(input.name, 120), email = text(input.email, 120).toLowerCase(), phone = text(input.phone, 40), letter = text(input.letter ?? "", 4000, false);
  if (!emailShape.test(email)) throw new UserError("Enter a valid email address.");
  const [same] = await db.select({ id: applications.id }).from(applications).where(and(eq(applications.vacancyId, v.id), eq(applications.email, email), ne(applications.stage, "Withdrawn"))).limit(1);
  if (same) throw new UserError("There is already an application for this vacancy with this email address.", 409);
  const [a] = await db.insert(applications).values({ vacancyId: v.id, no: await getNextNo(db, "APPLICANT"), name, email, phone, letter, source, history: [event(by, "Applied", source)] }).returning();
  await logHr(db, by, "recruitment", a, a.no, "Applied", "", source);
  return { id: a.id };
}

/** Interviews to score and, for HR, new applications and offers someone else must confirm. */
export async function recruitmentQueue(db: Db, user: SessionUser) {
  const d = await readRecruitment(db, user), now = new Date().toISOString();
  return d.applications.filter(a => applicationOpen(a.stage) && a.interviews.some(i => !i.cancelled && i.at <= now && i.panel.some(p => p.id === user.id) && !i.scores.some(s => s.userId === user.id))
    || d.hr && (a.stage === "New" || a.stage === "Offer" && !a.offer?.mine)).length + (d.hr ? d.vacancies.filter(v => v.status === "Requested").length : 0);
}

// ---------- The public careers page ----------

/** Openings HR chose to show. Null when there is no such organisation or it does not use Recruitment. */
export async function openings(db: Db, slug: string) {
  const org = await activeOrganisation(db, slug);
  if (!org) return null;
  return inTenant(db, org.id, async tx => {
    if (!(await settings(tx)).enabled.includes("recruitment")) return null;
    const today = kampalaToday(), places = await tx.select({ code: departments.code, name: departments.name }).from(departments);
    return { name: org.name, slug: org.slug, vacancies: (await tx.select().from(vacancies).where(eq(vacancies.status, "Open")).orderBy(asc(vacancies.closesOn))).filter(v => vacancyVisible(v, today))
      .map(v => ({ id: v.id, no: v.no, title: v.title, department: places.find(d => d.code === v.departmentCode)?.name ?? "", employment: v.employment, places: v.places, description: v.description, requirements: v.requirements, closesOn: v.closesOn })) };
  });
}

/** An application from outside. `attach` stores the CV in the same transaction. */
export async function applyPublicly(db: Db, slug: string, input: Input, attach?: (tx: Db, id: string, no: string) => Promise<void>) {
  const org = await activeOrganisation(db, slug);
  if (!org) throw new UserError("This vacancy is not open.", 404);
  return inTenant(db, org.id, async tx => {
    const config = await settings(tx);
    const [v] = validId(input.vacancy) ? await tx.select().from(vacancies).where(eq(vacancies.id, input.vacancy)).for("update") : [];
    if (!config.enabled.includes("recruitment") || !v || !vacancyVisible(v, kampalaToday())) throw new UserError("This vacancy is not open.", 404);
    if (input.consent !== "on") throw new UserError("Agree to how your details are used before applying.");
    const recent = (await tx.select({ n: count() }).from(applications).where(and(eq(applications.source, "Careers page"), gt(applications.createdAt, new Date(Date.now() - 3_600_000)))))[0].n;
    const total = (await tx.select({ n: count() }).from(applications).where(eq(applications.vacancyId, v.id)))[0].n;
    if (recent >= 40 || total >= 500) throw new UserError("We are receiving many applications. Try again later.", 429);
    const { id } = await add(tx, v, input, "Careers page", { fullName: "Careers page" });
    if (attach) await attach(tx, id, "");
    return { ok: true };
  });
}
