import type { Order } from "./purchases.ts";
import { saleAmounts, type Sale } from "./sales.ts";

// What a reader of a commercial document sees. Signing and sharing both freeze one of these.
export interface DocumentSnapshot {
  kind: string; no: string; party: string; date: string; reference: string; notes: string;
  lines: { no: string; name: string; unit: string; quantity: number; price: number; discount: number; gross: number }[];
  net: number; vat: number; gross: number; currency: "UGX";
}
export const documentSources = ["sale", "purchase"] as const;
export type DocumentSource = typeof documentSources[number];
export const sourceModule: Record<DocumentSource, string> = { sale: "sales", purchase: "purchases" };

export function saleSnapshot(s: Sale): DocumentSnapshot {
  const amounts = s.tax ?? saleAmounts(s.lines, null, true);
  return {
    kind: s.invoice ? "Sales invoice" : s.status === "Quote" ? "Quotation" : "Sales order", no: s.invoice ?? s.no,
    party: s.customer, date: s.posted, reference: s.reference, notes: s.notes,
    lines: s.lines.map((l, i) => ({ no: l.no, name: l.name, unit: l.unit, quantity: l.quantity,
      price: l.price * l.factor, discount: l.discount * l.factor, gross: amounts.lines[i].gross })),
    net: amounts.totals.gross - amounts.totals.vat, vat: amounts.totals.vat, gross: amounts.totals.gross, currency: "UGX",
  };
}
export function orderSnapshot(o: Order, items: { id: string; no: string; name: string; unit: string; factor: number }[]): DocumentSnapshot {
  const vat = o.tax?.totals.vat ?? 0;
  return {
    kind: o.status === "Quote" ? "Purchase quote" : "Purchase order", no: o.no, party: o.vendor, date: o.expected, reference: o.reference, notes: o.notes,
    lines: o.lines.map((l, i) => {
      const item = items.find(x => x.id === l.itemId), factor = item && l.unit !== item.unit ? item.factor : 1;
      return { no: item?.no ?? "", name: item?.name ?? "", unit: l.unit, quantity: l.quantity, price: l.cost * factor, discount: 0,
        gross: o.tax?.lines[i]?.gross ?? Math.round(l.quantity * 1000) * factor * l.cost };
    }),
    net: o.gross - vat, vat, gross: o.gross, currency: "UGX",
  };
}
/** The same text for the same content, whatever order the database returns the keys in. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return "{" + Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  return JSON.stringify(value);
}
