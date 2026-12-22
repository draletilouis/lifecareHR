import type { menuItems, restaurantChecks } from "../db/schema.ts";

export type MenuItem = typeof menuItems.$inferSelect;
export type Check = typeof restaurantChecks.$inferSelect;
export const stations = ["Kitchen", "Bar", "Counter"] as const;
/** Lines move New → Sent → Ready → Served. A refire goes back to Sent. Void lines are never charged. */
export interface CheckLine {
  key: string; menuId: string; name: string; station: string; quantity: number; price: number; note: string;
  status: "New" | "Sent" | "Ready" | "Served" | "Void"; sentAt: string; refires: number; reason: string; by: string;
}
export const charged = (lines: CheckLine[]) => lines.filter(l => l.status !== "Void");
/** Whole UGX, tax included: what the guest pays. */
export const checkTotal = (lines: CheckLine[]) => charged(lines).reduce((n, l) => n + l.quantity * l.price, 0);
export const inKitchen = (lines: CheckLine[]) => lines.filter(l => l.status === "New" || l.status === "Sent");
