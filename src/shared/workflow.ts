export const priorities = ["Normal", "High", "Urgent"];
export const statuses = ["Open", "In progress", "Awaiting approval", "Closed"];

export interface Assignment {
  creator: string;
  assignee: string;
  status: string;
}

// A responder submits a result, the requester reviews it. Only a different person can approve.
export function transitions(item: Assignment, actor: string, admin = false) {
  const actions = new Map<string, string>();
  const { status, creator, assignee } = item;
  if (admin && status !== "Closed") actions.set("Cancel", "Closed");
  if (creator === actor && status === "Closed") actions.set("Reopen", "Open");
  if (status === "Closed" || (actor !== creator && actor !== assignee)) return actions;
  actions.set("Reply", status);
  if (actor === assignee && status === "Open") actions.set("Start", "In progress");
  if (actor === assignee && status !== "Awaiting approval") actions.set("Submit", "Awaiting approval");
  if (actor === creator && actor !== assignee && status === "Awaiting approval") {
    actions.set("Approve", "Closed");
    actions.set("Return", "In progress");
  }
  if (actor === creator && status !== "Awaiting approval") actions.set("Cancel", "Closed");
  return actions;
}

export const noteRequired = ["Return", "Submit", "Reply", "Cancel", "Reopen"];
// These hand the item back to the responder, so the response clock and escalation start again.
export const restartsClock = ["Return", "Reopen"];

// Response targets: the responder should submit within this many hours unless a due date says otherwise.
export const slaHours: Record<string, number> = { Normal: 72, High: 24, Urgent: 4 };
const HOUR = 3_600_000;

export interface Clock {
  priority: string;
  status: string;
  dueDate: string | null;
  slaStartedAt: string | Date;
  escalationLevel?: number;
}

// A due date ends at midnight in Kampala (UTC+3). It sets the target unless the clock restarted after it.
export function slaTarget(item: Clock) {
  const start = new Date(item.slaStartedAt).getTime();
  const base = start + (slaHours[item.priority] ?? slaHours.Normal) * HOUR;
  if (!item.dueDate) return new Date(base);
  const due = Date.parse(item.dueDate + "T00:00:00+03:00") + 24 * HOUR;
  return new Date(due > start ? due : base);
}

export type SlaState = "On track" | "At risk" | "Overdue" | "With requester" | "Closed";

// The clock runs only while the responder holds the item. The last quarter of the window is "At risk".
export function slaState(item: Clock, now = new Date()): SlaState {
  if (item.status === "Closed") return "Closed";
  if (item.status === "Awaiting approval") return "With requester";
  const target = slaTarget(item).getTime();
  const start = new Date(item.slaStartedAt).getTime();
  if (now.getTime() >= target) return "Overdue";
  return now.getTime() >= target - (target - start) / 4 ? "At risk" : "On track";
}

// Level 1 when the target passes (requester and responder). Level 2 after one more full window (administrators).
export function escalationDue(item: Clock, now = new Date()) {
  if (item.status !== "Open" && item.status !== "In progress") return 0;
  const target = slaTarget(item).getTime();
  const window = Math.max(target - new Date(item.slaStartedAt).getTime(), HOUR);
  const t = now.getTime();
  return t >= target + window ? 2 : t >= target ? 1 : 0;
}
