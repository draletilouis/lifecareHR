import { and, asc, count, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { activities, changeLogEntries, users, workItems as work } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import { escalationDue, noteRequired, priorities, restartsClock, slaHours, slaTarget, transitions } from "../shared/workflow.ts";
import { UserError } from "./errors.ts";
import { guard } from "./modules.ts";
import { assignNo } from "./noSeries.ts";

const validId = (id: unknown): id is string => typeof id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);
const scope = (user: SessionUser) => user.role === "admin" ? undefined :
  or(eq(work.creator, user.id), eq(work.assignee, user.id));
const source = eq(activities.source, "tasks");
const inbox = (user: SessionUser) => and(source, eq(activities.recipient, user.id), eq(activities.seen, false));

export async function workRecord(db: Db, user: SessionUser, id: string, lock = false) {
  if (!validId(id)) throw new UserError("Invalid work item.");
  const [row] = await db.select().from(work).where(and(scope(user), eq(work.id, id))).for(lock ? "update" : "share");
  if (!row) throw new UserError("Work item unavailable.", 404);
  return row;
}

// Escalations are recorded by the system, not by a person.
export const SYSTEM_ACTOR = "00000000-0000-0000-0000-000000000000";
const running = ["Open", "In progress"];
const kampala = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Kampala", dateStyle: "medium", timeStyle: "short" });

// Runs inside the tenant's transaction whenever anyone in the organisation reads Tasks, including the 30-second
// notification check, and only while the module is enabled. Each level is recorded once: the conditional update
// lets only one of two concurrent sweeps win, and a Return or Reopen in between (a new revision) cancels it.
export async function escalate(db: Db, now = new Date()) {
  const open = await db.select({
    id: work.id, no: work.no, priority: work.priority, status: work.status, dueDate: work.dueDate,
    slaStartedAt: work.slaStartedAt, escalationLevel: work.escalationLevel, revision: work.revision,
    creator: work.creator, assignee: work.assignee,
  }).from(work).where(inArray(work.status, running));
  let admins: string[] | null = null;
  for (const item of open) {
    const level = escalationDue(item, now);
    if (level <= item.escalationLevel) continue;
    const [moved] = await db.update(work).set({ escalationLevel: level, escalatedAt: now }).where(and(
      eq(work.id, item.id), eq(work.revision, item.revision), lt(work.escalationLevel, level), inArray(work.status, running),
    )).returning({ id: work.id });
    if (!moved) continue;
    const parties = item.escalationLevel < 1 ? [item.creator, item.assignee] : [];
    if (level === 2) admins ??= (await db.select({ id: users.id }).from(users)
      .where(and(eq(users.role, "admin"), eq(users.blocked, false)))).map(u => u.id);
    const recipients = [...new Set([...parties, ...(level === 2 ? admins ?? [] : [])])];
    const target = kampala(slaTarget(item));
    const note = level === 1
      ? `Response target of ${target} was missed. ${item.priority} items need a response within ${slaHours[item.priority] ?? slaHours.Normal} hours unless a due date is set.`
      : `Still unresolved a full response window after its target of ${target}. Escalated to administrators.`;
    if (recipients.length) await db.insert(activities).values(recipients.map(recipient => ({
      source: "tasks", recordId: item.id, actor: SYSTEM_ACTOR, actorName: "SLA monitor", action: `Escalated (level ${level})`, note, recipient,
    })));
    await db.insert(changeLogEntries).values({
      tableId: "tasks", recordId: item.id, recordKey: item.no, field: "Escalation",
      type: "Action", oldValue: String(item.escalationLevel), newValue: String(level), userName: "SLA monitor",
    });
  }
}

export async function readWork(db: Db, user: SessionUser, mode: string | null, now = new Date()) {
  await guard(db, user, "tasks");
  await escalate(db, now);
  if (mode === "alerts") {
    const [result] = await db.select({ unread: count() }).from(activities).where(inbox(user));
    return result;
  }
  if (mode) {
    const item = await workRecord(db, user, mode);
    const events = await db.select().from(activities).where(and(source, eq(activities.recordId, item.id))).orderBy(asc(activities.createdAt));
    // An escalation notifies several people at once. Show it once in the history.
    const shown = new Set<string>();
    const history = events.filter(e => {
      const key = [e.actor, e.action, e.note, new Date(e.createdAt).getTime()].join("|");
      return !shown.has(key) && !!shown.add(key);
    });
    return { item, history };
  }
  const rows = await db.select({
    id: work.id, no: work.no, subject: work.subject, kind: work.kind, creator: work.creator,
    assignee: work.assignee, status: work.status, dueDate: work.dueDate, priority: work.priority,
    slaStartedAt: work.slaStartedAt, escalationLevel: work.escalationLevel,
  }).from(work).where(scope(user)).orderBy(desc(work.updatedAt));
  const people = await db.select({ id: users.id, name: users.fullName, blocked: users.blocked }).from(users).orderBy(asc(users.fullName));
  const unread = await db.selectDistinct({ id: activities.recordId }).from(activities).where(inbox(user));
  return { rows, people, unread: unread.map(r => r.id) };
}

function clean(value: unknown, max: number, required = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if (required && !text) throw new UserError("Complete all required fields.");
  if (text.length > max) throw new UserError("Text is too long.");
  return text;
}

export async function updateWork(db: Db, user: SessionUser, input: Record<string, unknown>) {
  await guard(db, user, "tasks");
  const action = clean(input.action, 30, true);
  const note = clean(input.note, 4000, noteRequired.includes(action));
  let item: typeof work.$inferSelect;
  if (action === "Create") {
    const subject = clean(input.subject, 160, true);
    const description = clean(input.description, 4000);
    const kind = clean(input.kind, 10, true);
    const priority = clean(input.priority, 12, true);
    const dueDate = clean(input.dueDate, 10) || null;
    if (!["Task", "Inquiry"].includes(kind) || !priorities.includes(priority)) throw new UserError("Invalid type or priority.");
    if (dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || !Number.isFinite(Date.parse(dueDate)) ||
      new Date(dueDate).toISOString().slice(0,10) !== dueDate || dueDate.startsWith("0000"))) throw new UserError("Invalid due date.");
    if (!validId(input.assignee) || input.assignee === user.id) throw new UserError("Choose another user to respond.");
    const [person] = await db.select({id: users.id}).from(users).where(and(eq(users.id, input.assignee), eq(users.blocked, false))).for("share");
    if (!person) throw new UserError("Choose an active user in this organisation.");
    const no = await assignNo(db, "WORK", "", async n => (await db.select({id: work.id}).from(work).where(eq(work.no,n))).length > 0);
    [item] = await db.insert(work).values({no, kind, priority, subject, description, dueDate, creator: user.id, assignee: person.id}).returning();
  } else {
    const old = await workRecord(db, user, String(input.id), true);
    if (action === "Seen") {
      await db.update(activities).set({seen: true}).where(and(inbox(user), eq(activities.recordId, old.id)));
      return { id: old.id };
    }
    const status = transitions(old, user.id, user.role === "admin").get(action);
    if (!status) throw new UserError("You cannot perform that action on this item.", 403);
    if (old.revision !== input.revision) throw new UserError("This item changed. Review the latest activity and try again.", 409);
    const restart = restartsClock.includes(action) ? {slaStartedAt: new Date(), escalationLevel: 0, escalatedAt: null} : {};
    [item] = await db.update(work).set({status, updatedAt: new Date(), revision: old.revision + 1, ...restart}).where(eq(work.id, old.id)).returning();
  }
  await db.insert(activities).values({
    source: "tasks", recordId: item.id, actor: user.id, actorName: user.fullName, action, note,
    recipient: item.creator === user.id ? item.assignee : item.creator,
  });
  await db.insert(changeLogEntries).values({
    tableId: "tasks", recordId: item.id, recordKey: item.no, field: action,
    type: action === "Create" ? "Insert" : "Action", newValue: item.status, userName: user.fullName,
  });
  return { id: item.id };
}
