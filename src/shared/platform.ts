export const registrationStates = ["Pending", "Verified", "Provisioned", "Rejected"] as const;
export const subscriptionStates = ["Trial", "Active", "Cancelled"] as const;
export const paymentMethods = ["Bank", "Mobile money", "Cash", "Card", "Provider"] as const;
export const importKinds = {
  Items: { head: ["name", "unit", "category", "cost", "price", "reorder"], example: ["Examination gloves", "PCS", "GENERAL", "200", "350", "100"], module: "inventory" },
  Customers: { head: ["name", "phone", "email", "address", "terms"], example: ["Example Clinic", "0700000000", "clinic@example.test", "Arua", "30"], module: "sales" },
} as const;
export type ImportKind = keyof typeof importKinds;

/** Where a subscription stands today. A late one is shown, never switched off by itself. */
export function subscriptionState(s: { status: string; renewsOn: string } | null, today: string) {
  if (!s) return "No plan";
  if (s.status === "Cancelled") return "Cancelled";
  return s.renewsOn < today ? s.status === "Trial" ? "Trial ended" : "Past due" : s.status;
}
/** Adds months from a date, keeping its day or using the month's last day. */
export function addMonths(day: string, months: number) {
  const [y, m, d] = day.split("-").map(Number), last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
