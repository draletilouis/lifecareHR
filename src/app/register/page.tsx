import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { registrationOpen } from "@/server/platformOps";
import { RegisterForm } from "./RegisterForm";
import "../platform/platform.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Register an organisation · Lefori", robots: { index: false } };

export default async function Page() {
  const open = await registrationOpen(await getDb());
  return <div className="pc"><header><strong>Lefori</strong><span>Register an organisation</span></header><main>
    {open ? <RegisterForm/> : <div className="pc-card pc-login"><h1>Registration is closed</h1><p>Contact Lefori to open an account for your organisation.</p><a href="/signin">Sign in</a></div>}
  </main></div>;
}
