import type {ReactNode} from "react";
import {Inbox} from "lucide-react";

const tones: [RegExp, string][] = [
  [/^(approved|complete|completed|published|resolved|confirmed|hired|active|present|on time|read|paid|accepted|closed)$/i, "success"],
  [/^(pending|draft|submitted|manager_approved|manager approved|open|in progress|in_progress|awaiting.*|interview|probation|due|requested|late)$/i, "warning"],
  [/^(rejected|returned|cancelled|canceled|declined|absent|suspended|terminated|overdue|expired|withdrawn)$/i, "danger"],
  [/^(new|applied|info|scheduled|recommended)$/i, "info"]
];

export function toneFor(value: string) {
  const text = value.trim();
  return tones.find(([pattern]) => pattern.test(text))?.[1] ?? "neutral";
}

export function Badge({children, tone}: {children: ReactNode; tone?: string}) {
  const text = typeof children === "string" ? children : "";
  const label = text.replace(/_/g, " ").toLowerCase().replace(/^\w/, c => c.toUpperCase());
  return <span className={"badge badge-" + (tone ?? toneFor(text))}>{text ? label : children}</span>;
}

const palette = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#0891b2", "#4d7c0f", "#b45309"];
export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).map(n => n[0]).slice(0, 2).join("").toUpperCase();
}
export function Avatar({name, size = 32}: {name: string; size?: number}) {
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return <span className="avatar-chip" style={{width: size, height: size, fontSize: size * 0.38, background: palette[hash % palette.length]}} aria-hidden>{initials(name)}</span>;
}
export function Person({name, sub}: {name: string; sub?: ReactNode}) {
  return <span className="person"><Avatar name={name}/><span><b>{name}</b>{sub && <small>{sub}</small>}</span></span>;
}

export function PageHeader({title, description, children}: {title: string; description?: ReactNode; children?: ReactNode}) {
  return <div className="page-header"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="page-actions">{children}</div>}</div>;
}

export function Empty({title, children}: {title: string; children?: ReactNode}) {
  return <div className="empty"><span><Inbox size={20}/></span><b>{title}</b>{children && <p>{children}</p>}</div>;
}

export const ugx = (value: unknown) => "UGX " + Number(value ?? 0).toLocaleString("en-US");
