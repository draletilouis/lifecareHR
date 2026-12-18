"use client";
import { useState } from "react";
import { Button, Field, Input, makeStyles, MessageBar, MessageBarBody, Text, tokens } from "@fluentui/react-components";
import { LifecareMark } from "./LifecareMark";
import { auth } from "@/lib/api";

const useStyles = makeStyles({
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#0A3C42", padding: "16px" },
  card: {
    width: "100%",
    maxWidth: "400px",
    backgroundColor: tokens.colorNeutralBackground1,
    borderRadius: tokens.borderRadiusXLarge,
    boxShadow: tokens.shadow28,
    padding: "32px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  product: { display: "flex", alignItems: "center", gap: "10px", fontSize: tokens.fontSizeBase600, fontWeight: tokens.fontWeightSemibold },
  sub: { color: tokens.colorNeutralForeground3, marginTop: "-12px" },
  local: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3, lineHeight: tokens.lineHeightBase300 },
});

const LOCAL_ACCOUNTS = [
  ["daniel@example.test", "Administrator"],
  ["grace@example.test", "HR Officer"],
  ["ruth@example.test", "Department Head (Nursing)"],
  ["joel@example.test", "Staff"],
];

export function SignIn({ showLocalAccounts }: { showLocalAccounts: boolean }) {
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
      await auth.signIn(email, password);
      window.location.href = "/";
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className={s.page}>
      <form className={s.card} onSubmit={submit}>
        <Text as="h1" className={s.product}>
          <LifecareMark /> Lifecare HR
        </Text>
        <Text className={s.sub}>Lifecare Hospital Arua</Text>
        {error && (
          <MessageBar intent="error">
            <MessageBarBody>{error}</MessageBarBody>
          </MessageBar>
        )}
        <Field label="Email" required>
          <Input type="email" autoComplete="username" value={email} onChange={(_e, d) => setEmail(d.value)} autoFocus />
        </Field>
        <Field label="Password" required>
          <Input type="password" autoComplete="current-password" value={password} onChange={(_e, d) => setPassword(d.value)} />
        </Field>
        <Button appearance="primary" type="submit" disabled={busy || !email || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <Text className={s.local}>Forgot your password? Ask an administrator to set a new one.</Text>
        {showLocalAccounts && (
          <Text className={s.local}>
            <b>Local test accounts</b> (this computer&apos;s sample database only), password <code>Lifecare-demo-2026</code>:
            <br />
            {LOCAL_ACCOUNTS.map(([e, r]) => (
              <span key={e}>
                {e} — {r}
                <br />
              </span>
            ))}
          </Text>
        )}
      </form>
    </main>
  );
}
