import type { SessionUser } from "./meta.ts";

// Performance, recruitment, and joining and leaving. Scores run from 1 to 5.

export interface HrEvent { at: string; by: string; action: string; note: string }
export const isHr = (u: SessionUser) => u.role === "admin" || u.role === "hr";

// ---------- Performance ----------

export interface Criterion { key: string; name: string; weight: number }
export interface Measure { name: string; unit: string; start: number; target: number; current: number }
export interface Assessment { scores: Record<string, number>; comment: string; by: string; at: string; submitted: boolean }
export interface ReviewResult { criteria: number; goals: number | null; rating: number; goalShare: number }
export const goalKinds = ["Goal", "KPI", "OKR"] as const;
export const scoreNames = ["", "Poor", "Needs improvement", "Good", "Very good", "Outstanding"];
export const reviewStates = ["Self assessment", "Manager review", "HR check", "Shared", "Acknowledged", "Cancelled"] as const;
export const reviewOpen = (status: string) => ["Self assessment", "Manager review", "HR check"].includes(status);
export const defaultCriteria = [["Quality of work", 30], ["Reliability and attendance", 20], ["Teamwork and communication", 20], ["Care for patients and clients", 20], ["Learning and initiative", 10]] as const;

const one = (n: number) => Math.round(n * 10) / 10;
/** How far one measure has moved from its start to its target, in percent. Works for targets below the start, such as waiting time. */
export function measureProgress(m: Pick<Measure, "start" | "target" | "current">) {
  if (m.target === m.start) return m.current === m.target ? 100 : 0;
  return Math.round(Math.min(1, Math.max(0, (m.current - m.start) / (m.target - m.start))) * 100);
}
export const measured = (measures: Measure[]) => measures.length ? Math.round(measures.reduce((n, m) => n + measureProgress(m), 0) / measures.length) : 0;
export function criteriaScore(criteria: Criterion[], scores: Record<string, number>) {
  const all = criteria.reduce((n, c) => n + c.weight, 0);
  return one(criteria.reduce((n, c) => n + (scores[c.key] ?? 0) * c.weight, 0) / (all || 1));
}
/** Agreed goals by weight: nothing achieved is 1, everything is 5. Null without agreed goals. */
export function goalScore(goals: { status: string; weight: number; progress: number }[]) {
  const agreed = goals.filter(g => g.status === "Agreed"), all = agreed.reduce((n, g) => n + g.weight, 0);
  return all ? one(1 + 4 * agreed.reduce((n, g) => n + g.progress * g.weight, 0) / all / 100) : null;
}
/** Someone without agreed goals is judged on the scorecard alone. */
export function rate(criteria: Criterion[], scores: Record<string, number>, goals: Parameters<typeof goalScore>[0], goalShare: number): ReviewResult {
  const c = criteriaScore(criteria, scores), g = goalScore(goals), share = g === null ? 0 : goalShare;
  return { criteria: c, goals: g, goalShare: share, rating: one((c * (100 - share) + (g ?? 0) * share) / 100) };
}

// ---------- Recruitment ----------

export interface Score { userId: string; by: string; score: number; recommend: boolean; note: string; at: string }
export interface Interview { key: string; at: string; place: string; panel: { id: string; name: string }[]; scores: Score[]; cancelled: boolean }
export interface Offer { jobTitle: string; departmentCode: string; startsOn: string; note: string; byId: string; by: string; at: string }
export const employmentTypes = ["Permanent", "Fixed term", "Part time", "Casual", "Internship", "Volunteer"] as const;
export const applicationStages = ["New", "Shortlisted", "Interview", "Offer", "Hired", "Rejected", "Withdrawn"] as const;
export const applicationOpen = (stage: string) => ["New", "Shortlisted", "Interview", "Offer"].includes(stage);
export const vacancyVisible = (v: { status: string; isPublic: boolean; closesOn: string }, today: string) => v.status === "Open" && v.isPublic && v.closesOn >= today;
export function interviewScore(list: Interview[]) {
  const scores = list.filter(i => !i.cancelled).flatMap(i => i.scores.map(s => s.score));
  return scores.length ? one(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
}

// ---------- Joining and leaving ----------

export const stepOwners = ["HR", "Manager", "Employee"] as const;
/** `days` counts from the first day for joining and from the last day for leaving, so leaving steps are usually negative. */
export interface TemplateStep { title: string; owner: string; days: number }
export interface Step { key: string; title: string; owner: string; due: string; done: { by: string; at: string; note: string } | null }
export interface ExitInterview { answers: Record<string, string>; by: string; at: string }
export const exitReasons = ["Resignation", "End of contract", "Retirement", "Dismissal", "Redundancy", "Other"] as const;
export const exitQuestions = [["why", "Why are you leaving?"], ["liked", "What did you value about working here?"], ["improve", "What should we improve?"], ["manager", "How was the support from your manager and team?"], ["again", "Would you work here again?"]] as const;
export const caseOpen = (status: string) => status === "Requested" || status === "Open";
export const defaultSteps: Record<string, TemplateStep[]> = {
  Joining: [
    { title: "Signed contract and personal documents on file", owner: "HR", days: 0 },
    { title: "Bank and next-of-kin details completed", owner: "Employee", days: 3 },
    { title: "User account and access arranged", owner: "HR", days: 1 },
    { title: "Uniform, ID card and equipment issued", owner: "HR", days: 1 },
    { title: "Introduced to the team and shown around", owner: "Manager", days: 1 },
    { title: "Safety and infection control briefing", owner: "Manager", days: 3 },
    { title: "Policies read and understood", owner: "Employee", days: 7 },
    { title: "First goals agreed", owner: "Manager", days: 30 },
  ],
  Leaving: [
    { title: "Work and records handed over", owner: "Manager", days: 0 },
    { title: "ID card, uniform, keys and equipment returned", owner: "Employee", days: 0 },
    { title: "Exit interview held", owner: "HR", days: -2 },
    { title: "Leave balance and final pay agreed", owner: "HR", days: -3 },
    { title: "User account and access closed", owner: "HR", days: 0 },
    { title: "Certificate of service prepared", owner: "HR", days: 0 },
  ],
};
export const addDays = (day: string, days: number) => new Date(Date.parse(day + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
