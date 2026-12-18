import type { FieldDef } from "./meta";

export type FieldValue = string | number | boolean | null;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(s: string) {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Normalises and checks one field value. Runs in the browser for instant feedback and again on the server. */
export function validateField(f: FieldDef, raw: unknown): { value: FieldValue; error?: string } {
  const text = raw === null || raw === undefined ? "" : String(raw).trim();
  const missing = `${f.caption} must have a value.`;
  switch (f.type) {
    case "boolean":
      return { value: raw === true || raw === "true" };
    case "integer": {
      if (text === "") return f.required ? { value: null, error: missing } : { value: 0 };
      const n = typeof raw === "number" ? raw : Number(text);
      if (!Number.isInteger(n)) return { value: null, error: `${f.caption} must be a whole number.` };
      if (f.min !== undefined && n < f.min) return { value: n, error: `${f.caption} must be at least ${f.min}.` };
      if (f.max !== undefined && n > f.max) return { value: n, error: `${f.caption} must be at most ${f.max}.` };
      return { value: n };
    }
    case "date": {
      if (text === "") return f.required ? { value: null, error: missing } : { value: null };
      if (!DATE.test(text) || !isRealDate(text)) return { value: text, error: `${f.caption} must be a valid date.` };
      return { value: text };
    }
    case "option": {
      const opt = f.options?.find((o) => o.value === text || o.caption.toLowerCase() === text.toLowerCase());
      if (!opt) return { value: text, error: `${text} is not a valid ${f.caption.toLowerCase()}.` };
      if (f.required && !opt.value) return { value: "", error: missing };
      return { value: opt.value };
    }
    case "email": {
      const s = text.toLowerCase();
      if (!s) return f.required ? { value: s, error: missing } : { value: s };
      if (!EMAIL.test(s)) return { value: s, error: `${f.caption} must be a valid email address.` };
      if (f.maxLength && s.length > f.maxLength) return { value: s, error: `${f.caption} can be at most ${f.maxLength} characters.` };
      return { value: s };
    }
    case "phone": {
      if (!text) return f.required ? { value: text, error: missing } : { value: text };
      if (!PHONE.test(text)) return { value: text, error: `${f.caption} must be a phone number, such as +256 772 123456.` };
      return { value: text };
    }
    case "code":
    case "lookup":
    case "text": {
      const s = f.type === "text" ? text : text.toUpperCase();
      if (f.required && !s) return { value: s, error: missing };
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
  if (f.type === "option") return f.options?.find((o) => o.value === v)?.caption ?? String(v);
  if (f.type === "date") {
    const s = String(v);
    if (!DATE.test(s)) return s;
    return new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" });
  }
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

/** Today's date in Kampala as YYYY-MM-DD. */
export function kampalaToday(now = new Date()) {
  return new Date(now.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}
