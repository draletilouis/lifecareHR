"use client";
import { useState } from "react";
import { Button, Field, Input, makeStyles, MessageBar, MessageBarBody, Text, tokens } from "@fluentui/react-components";
import { LeforiMark } from "./LeforiMark";
import { productName } from "@/shared/product";
import { auth } from "@/lib/api";

const useStyles = makeStyles({
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#1A3862", padding: "16px" },
  card: {
    width: "100%",
    maxWidth: "400px",
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow8,
    padding: "clamp(20px, 5vw, 32px)",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  product: { display: "flex", alignItems: "center", gap: "12px", fontSize: tokens.fontSizeBase600, fontWeight: tokens.fontWeightSemibold, lineHeight: tokens.lineHeightBase600 },
  heading: { fontSize: tokens.fontSizeBase500, lineHeight: tokens.lineHeightBase500, fontWeight: tokens.fontWeightSemibold },
  tagline: { color: tokens.colorNeutralForeground3, marginTop: "-10px" },
  local: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, lineHeight: tokens.lineHeightBase300 },
});

// Fictional sign-ins of the local sample database, per sample tenant (lifecare.localhost, nile.localhost).
const LOCAL_ACCOUNTS: Record<string, string[][]> = {
  lifecare: [
    ["daniel@example.test", "Administrator"],
    ["grace@example.test", "HR Officer"],
    ["ruth@example.test", "Department Head (Nursing)"],
    ["joel@example.test", "Staff"],
  ],
  nile: [
    ["alice@example.test", "Administrator"],
    ["ben@example.test", "Staff"],
  ],
};

export function SignIn({ shared = false, available, sample }: { shared?: boolean; available: boolean; sample?: string }) {
  const [organisation, setOrganisation] = useState("");
  const s = useStyles();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await auth.signIn(email, password, shared ? organisation.trim() : undefined);
      window.location.href = "/";
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className={s.page}>
      <form className={`lc-signin ${s.card}`} onSubmit={submit}>
        <Text as="h1" className={s.product}>
          <LeforiMark size={34} front="#4778BD" back="#1A3862" />
          <span>{productName}</span>
        </Text>
        <Text as="h2" className={s.heading}>Sign in</Text>
        <Text className={s.tagline}>Use your work account to open your organisation’s workspace.</Text>
        {!available && (
          <MessageBar intent="warning">
            <MessageBarBody>No organisation uses this web address. Check the address you were given.</MessageBarBody>
          </MessageBar>
        )}
        {error && (
          <MessageBar intent="error">
            <MessageBarBody>{error}</MessageBarBody>
          </MessageBar>
        )}
        {shared && <Field label="Organisation code" required hint="Use the short name from your administrator.">
          <Input name="organisation" autoComplete="organization" autoCapitalize="none" spellCheck={false} maxLength={40}
            value={organisation} onChange={(_e,d)=>setOrganisation(d.value)} autoFocus />
        </Field>}
        <Field label="Email" required>
          <Input type="email" autoComplete="username" value={email} onChange={(_e, d) => setEmail(d.value)} autoFocus={!shared} />
        </Field>
        <Field label="Password" required>
          <Input type="password" autoComplete="current-password" value={password} onChange={(_e, d) => setPassword(d.value)} />
        </Field>
        <Button appearance="primary" type="submit" disabled={busy || !available || (shared && !organisation.trim()) || !email || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <Text className={s.local}>Forgot your password? Ask an administrator to set a new one.</Text>
        {sample && LOCAL_ACCOUNTS[sample] && (
          <Text className={s.local}>
            <b>Local test accounts</b> (this computer&apos;s sample database only), password <code>Lifecare-demo-2026</code>:
            <br />
            {LOCAL_ACCOUNTS[sample].map(([e, r]) => (
              <span key={e}>
                {e} — {r}
                <br />
              </span>
            ))}
          </Text>
        )}
        <a href="/platform">Platform administration</a>
      </form>
    </main>
  );
}
