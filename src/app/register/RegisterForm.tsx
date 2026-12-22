"use client";

import { useState } from "react";
import { Button } from "@fluentui/react-components";

export function RegisterForm() {
  const [state, setState] = useState<"" | "busy" | "sent">(""), [error, setError] = useState("");
  if (state === "sent") return <div className="pc-card pc-login" role="status"><h1>Request received</h1><p>Lefori will contact you to confirm your details before opening the account.</p></div>;
  return <form className="pc-card pc-login" onSubmit={async e => {
    e.preventDefault(); setState("busy"); setError("");
    const body = JSON.stringify(Object.fromEntries(new FormData(e.currentTarget)));
    const res = await fetch("/api/register", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
    if (res?.ok) return setState("sent");
    setError((await res?.json().catch(() => null))?.error ?? "Could not send your request. Try again."); setState("");
  }}>
    <h1>Register your organisation</h1><p>Tell us who you are. We check every request before opening an account.</p>
    <label>Organisation name<input name="name" required maxLength={120} autoComplete="organization"/></label>
    <label>Short name<input name="slug" required maxLength={40} pattern="[a-z0-9]([a-z0-9\-]*[a-z0-9])?" placeholder="e.g. west-clinic"/></label>
    <label>Your name<input name="contact" required maxLength={100} autoComplete="name"/></label>
    <label>Email<input name="email" type="email" required maxLength={120} autoComplete="email"/></label>
    <label>Phone<input name="phone" required maxLength={40} autoComplete="tel"/></label>
    <label>Referral code (optional)<input name="referral" maxLength={30}/></label>
    <label>Anything we should know (optional)<input name="note" maxLength={500}/></label>
    <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1 }}/>
    {error && <p role="alert">{error}</p>}
    <Button type="submit" appearance="primary" disabled={state === "busy"}>Send request</Button>
  </form>;
}
