import { and, asc, count, desc, eq, or } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { activities, changeLogEntries, users, workItems as work } from "../db/schema.ts";
import type { SessionUser } from "../shared/meta.ts";
import { noteRequired, priorities, transitions } from "../shared/workflow.ts";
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

export async function readWork(db: Db, user: SessionUser, mode: string | null) {
  await guard(db, user, "tasks");
  if (mode === "alerts") {
    const [result] = await db.select({ unread: count() }).from(activities).where(inbox(user));
    return result;
  }
  if (mode) {
    const item = await workRecord(db, user, mode);
    const history = await db.select().from(activities).where(and(source, eq(activities.recordId, item.id))).orderBy(asc(activities.createdAt));
    return { item, history };
  }
  const rows = await db.select({
    id: work.id, no: work.no, subject: work.subject, kind: work.kind, creator: work.creator,
    assignee: work.assignee, status: work.status, dueDate: work.dueDate, priority: work.priority,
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
    [item] = await db.update(work).set({status, updatedAt: new Date(), revision: old.revision + 1}).where(eq(work.id, old.id)).returning();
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
