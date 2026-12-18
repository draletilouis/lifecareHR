import type { FieldDef } from "./meta";

export type FieldValue = string | number | boolean | null;

/** Normalises and checks one field value. Runs in the browser for instant feedback and again on the server. */
export function validateField(f: FieldDef, raw: unknown): { value: FieldValue; error?: string } {
  switch (f.type) {
    case "boolean":
      return { value: raw === true || raw === "true" };
    case "integer": {
      if (raw === "" || raw === null || raw === undefined) {
        return f.required ? { value: null, error: `${f.caption} must have a value.` } : { value: 0 };
      }
      const n = typeof raw === "number" ? raw : Number(String(raw).trim());
      if (!Number.isInteger(n)) return { value: null, error: `${f.caption} must be a whole number.` };
      if (f.min !== undefined && n < f.min) return { value: n, error: `${f.caption} must be at least ${f.min}.` };
      if (f.max !== undefined && n > f.max) return { value: n, error: `${f.caption} must be at most ${f.max}.` };
      return { value: n };
    }
    case "code":
    case "text": {
      let s = raw === null || raw === undefined ? "" : String(raw).trim();
      if (f.type === "code") s = s.toUpperCase();
      if (f.required && !s) return { value: s, error: `${f.caption} must have a value.` };
      if (f.maxLength && s.length > f.maxLength) {
        return { value: s, error: `${f.caption} can be at most ${f.maxLength} characters.` };
      }
      return { value: s };
    }
    default:
      return { value: null, error: `${f.caption} cannot be changed.` };
  }
}

export function displayValue(f: FieldDef, v: unknown): string {
  if (v === null || v === undefined) return "";
  if (f.type === "boolean") return v ? "Yes" : "No";
  if (f.type === "datetime") {
    const d = new Date(String(v));
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-GB", {
      timeZone: "Africa/Kampala",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return String(v);
}
