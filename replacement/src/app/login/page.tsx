import {ArrowRight, Mail} from "lucide-react";
import {signIn} from "../actions";
import {AuthHeader, AuthShell} from "../auth-shell";
import {PasswordField} from "./password-field";

export default async function Login({searchParams}: {searchParams: Promise<{error?: string}>}) {
  const {error} = await searchParams;
  const demo = process.env.DEMO_MODE === "true" && !process.env.DATABASE_URL;
  const demoPassword = process.env.SEED_PASSWORD ?? "";
  const accounts = [
    {email: process.env.SEED_ADMIN_EMAIL ?? "", role: "Administrator", note: "Full access"},
    {email: "grace@example.test", role: "HR officer", note: "Payroll, rosters, leave"},
    {email: "ruth@example.test", role: "Department head", note: "Nursing rosters"},
    {email: "joel@example.test", role: "Staff", note: "Employee view"}
  ];
  return <AuthShell headline="One workspace for your hospital team." description="Staff, rosters, leave and payroll for every department, in one secure system.">
    <AuthHeader eyebrow="Staff sign in" title={<>Welcome back to<br/>your workspace</>} subtitle={demo ? "Demo mode: pick an account below to sign in with one click." : "Use your work email and password to continue."}/>
    {demo && <div className="demo-logins">
      <div className="demo-logins-head"><b>Demo logins</b><span>Password for all: <code>{demoPassword}</code></span></div>
      {accounts.map(acc => <form action={signIn} key={acc.email}>
        <input type="hidden" name="email" value={acc.email}/><input type="hidden" name="password" value={demoPassword}/>
        <button type="submit"><span><b>{acc.role}</b><small>{acc.email}</small></span><em>{acc.note}</em><ArrowRight/></button>
      </form>)}
    </div>}
    {demo && <div className="demo-or"><span>or sign in manually</span></div>}
    <form action={signIn}>
      <div className="login-field">
        <label htmlFor="email">Work email</label>
        <p className="login-hint">The email address HR registered for you.</p>
        <div className="login-input"><input id="email" name="email" type="email" autoComplete="username" placeholder="you@lifecare.example" defaultValue={demo ? accounts[0].email : undefined} required/><span className="login-input-icon" aria-hidden><Mail/></span></div>
      </div>
      <div className="login-field">
        <label htmlFor="password">Password</label>
        <p className="login-hint">At least 12 characters.</p>
        <PasswordField defaultValue={demo ? demoPassword : undefined}/>
      </div>
      <button className="login-cta"><span>Sign in to Lifecare HR</span></button>
      {error && <p className="login-error" role="alert">Invalid email or password.</p>}
    </form>
    <div className="login-links">
      <a href="/recovery">Forgot password?</a>
      <a href="/careers" className="muted">Looking for a job? <strong>View vacancies</strong></a>
    </div>
  </AuthShell>;
}
