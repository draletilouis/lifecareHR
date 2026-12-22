"use client";

import { useState } from "react";
import { Button } from "@fluentui/react-components";

export function ApplyForm({ org, name, vacancy, title }: { org: string; name: string; vacancy: string; title: string }) {
  const [state, setState] = useState<"" | "busy" | "sent">(""), [error, setError] = useState("");
  if (state === "sent") return <p role="status">Your application for {title} was received. {name} will contact you if you are invited to an interview.</p>;
  return <details><summary>Apply for this job</summary><form onSubmit={async e => {
    e.preventDefault(); setState("busy"); setError("");
    const res = await fetch("/api/careers", { method: "POST", body: new FormData(e.currentTarget) }).catch(() => null);
    if (res?.ok) return setState("sent");
    setError((await res?.json().catch(() => null))?.error ?? "Could not send your application. Try again."); setState("");
  }}>
    <input type="hidden" name="org" value={org}/><input type="hidden" name="vacancy" value={vacancy}/>
    <label>Full name<input name="name" required maxLength={120} autoComplete="name"/></label><label>Email<input name="email" type="email" required maxLength={120} autoComplete="email"/></label><label>Phone<input name="phone" required maxLength={40} autoComplete="tel"/></label>
    <label>Why you want this job<textarea name="letter" rows={5} maxLength={4000}/></label><label>CV (PDF or Word, up to 5 MB)<input name="cv" type="file" accept=".pdf,.docx"/></label>
    <label className="pc-check"><input name="consent" type="checkbox" required/> {name} may keep these details to consider my application.</label>
    <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1 }}/>
    {error && <p role="alert">{error}</p>}<Button type="submit" appearance="primary" disabled={state === "busy"}>Send application</Button></form></details>;
}
