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
