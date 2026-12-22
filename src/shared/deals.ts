import type { dealTargets, deals } from "../db/schema.ts";

export type Deal = typeof deals.$inferSelect;
export type DealTarget = typeof dealTargets.$inferSelect;
export const stages = ["Lead", "Qualified", "Proposal", "Negotiation"] as const;
export const dealKinds = ["Deal", "Tender"] as const;
export const activityKinds = ["Call", "Meeting", "Email", "Note"] as const;
// The usual chance of winning at each stage. The owner can change it on a deal.
export const stageChance: Record<string, number> = { Lead: 10, Qualified: 30, Proposal: 50, Negotiation: 75 };

export interface DealActivity { at: string; by: string; kind: string; note: string; nextOn: string }
/** Amounts are thousandths of UGX. Costs are a record on the deal and post nothing to Finance. */
export interface DealCost { day: string; description: string; amount: number; by: string }
export interface Tender { reference: string; deadline: string; bidFee: number; bidSecurity: number }

export const weighted = (d: Pick<Deal, "value" | "probability">) => Math.round(d.value * d.probability / 100);
export const dealCost = (d: Pick<Deal, "costs" | "tender">) => d.costs.reduce((n, c) => n + c.amount, 0) + (d.tender?.bidFee ?? 0);
/** The latest follow-up date still set on an open deal. */
export const followUp = (d: Pick<Deal, "activities" | "status">) => d.status === "Open" ? d.activities.at(-1)?.nextOn ?? "" : "";

/** Won, expected and target per month. An open deal whose date has passed counts in the current month. */
export function dealForecast(deals: Deal[], targets: Pick<DealTarget, "month" | "amount">[], today: string, count = 6) {
  const first = today.slice(0, 7);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(first + "-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth() + i);
    const month = date.toISOString().slice(0, 7);
    const open = deals.filter(d => d.status === "Open" && (d.closeOn.slice(0, 7) < first ? first : d.closeOn.slice(0, 7)) === month);
    return {
      month, target: targets.filter(t => t.month === month).reduce((n, t) => n + t.amount, 0),
      won: deals.filter(d => d.status === "Won" && d.closedOn.slice(0, 7) === month).reduce((n, d) => n + d.value, 0),
      open: open.reduce((n, d) => n + d.value, 0), expected: open.reduce((n, d) => n + weighted(d), 0),
    };
  });
}
export function winRate(deals: Pick<Deal, "status">[]) {
  const won = deals.filter(d => d.status === "Won").length, closed = won + deals.filter(d => d.status === "Lost").length;
  return closed ? Math.round(won * 100 / closed) : null;
}
