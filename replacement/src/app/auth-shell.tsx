import type {ReactNode} from "react";
import {Activity, CalendarCheck, ShieldCheck, Users, Wallet} from "lucide-react";
import "./login/login.css";

type Feature = {icon: ReactNode; title: string; text: string};
const defaultFeatures: Feature[] = [
  {icon: <CalendarCheck/>, title: "Rosters & attendance", text: "Plan shifts, approve rosters and track clock-ins."},
  {icon: <Users/>, title: "Leave & people", text: "Requests, approvals, appraisals and records."},
  {icon: <Wallet/>, title: "Payroll", text: "Itemised statements with two-person approval."}
];

/** Split-screen enterprise layout shared by sign-in, password recovery and careers. */
export function AuthShell({headline, description, features = defaultFeatures, footer = "Encrypted documents · audited activity", wide, children}: {
  headline: string; description: string; features?: Feature[]; footer?: string; wide?: boolean; children: ReactNode;
}) {
  return <div className="login-layout">
    <aside className="login-left">
      <span className="login-ring" aria-hidden/>
      <a href="/login" className="login-brand" style={{textDecoration: "none"}}>
        <div className="login-brand-icon"><Activity/></div>
        <div><div className="login-brand-name">Lifecare HR</div><div className="login-brand-sub">Lifecare Hospital Arua</div></div>
      </a>
      <div className="login-left-body">
        <h1 className="login-headline">{headline}</h1>
        <p className="login-desc">{description}</p>
        {features.length > 0 && <ul className="login-features">{features.map(f => <li key={f.title}><span className="login-feature-icon">{f.icon}</span><div><strong>{f.title}</strong><span>{f.text}</span></div></li>)}</ul>}
      </div>
      <div className="login-left-footer"><div className="login-security"><ShieldCheck/>{footer}</div></div>
    </aside>
    <main className="login-right">
      <div className="login-form-area"><div className="login-card" style={wide ? {maxWidth: 560} : undefined}>{children}</div></div>
    </main>
  </div>;
}

export function AuthHeader({eyebrow, title, subtitle}: {eyebrow: string; title: ReactNode; subtitle?: string}) {
  return <><div className="login-eyebrow">{eyebrow}</div><h2 className="login-title">{title}</h2>{subtitle && <p className="login-subtitle">{subtitle}</p>}<div className="login-divider"/></>;
}
