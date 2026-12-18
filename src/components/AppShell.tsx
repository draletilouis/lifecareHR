"use client";
import { createContext, Suspense, useContext, useEffect, useState } from "react";
import { LifecareMark } from "./LifecareMark";
import Link from "next/link";
import {
  Avatar,
  Button,
  makeStyles,
  Menu,
  MenuDivider,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  tokens,
  Tooltip,
} from "@fluentui/react-components";
import { Search20Regular, Key20Regular, SignOut20Regular } from "@fluentui/react-icons";
import { useQueryClient } from "@tanstack/react-query";
import { roles, type RoleDef, type SessionUser } from "@/shared/meta";
import { auth } from "@/lib/api";
import { TellMe } from "./TellMe";
import { NavBar } from "./NavBar";
import { ChangePasswordDialog } from "./PasswordDialogs";

const UserContext = createContext<SessionUser | null>(null);

/** The signed-in user. */
export function useUser(): SessionUser {
  const u = useContext(UserContext);
  if (!u) throw new Error("useUser must be used inside AppShell");
  return u;
}

/** The signed-in user's role: navigation, Role Center and actions. */
export function useRole(): RoleDef {
  return roles[useUser().role];
}

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", height: "100dvh" },
  header: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    height: "48px",
    padding: "0 12px 0 16px",
    backgroundColor: "#0A3C42",
    color: "#fff",
    flexShrink: 0,
  },
  brand: { display: "flex", alignItems: "center", whiteSpace: "nowrap", gap: "10px", color: "#fff", textDecorationLine: "none" },
  product: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  company: { "@media (max-width: 540px)": { display: "none" }, color: "#B9D9DC", fontSize: tokens.fontSizeBase200 },
  spacer: { flexGrow: 1 },
  headerButton: { color: "#fff", ":hover": { color: "#fff", backgroundColor: "rgba(255,255,255,0.12)" } },
  main: { flexGrow: 1, overflow: "auto", minHeight: 0 },
});

export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const s = useStyles();
  const role = roles[user.role];
  const qc = useQueryClient();
  const [tellMeOpen, setTellMeOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "q" || e.key === "Q")) {
        e.preventDefault();
        setTellMeOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function signOut() {
    await auth.signOut().catch(() => undefined);
    qc.clear();
    window.location.href = "/signin";
  }

  return (
    <UserContext.Provider value={user}>
      <div className={s.root}>
        <header className={s.header}>
          <Link href="/" className={s.brand}>
            <LifecareMark />
            <span className={s.product}>Lifecare HR</span>
            <span className={s.company}>Lifecare Hospital Arua</span>
          </Link>
          <div className={s.spacer} />
          <Tooltip content="Tell me what you want to do (Alt+Q)" relationship="label">
            <Button appearance="subtle" className={s.headerButton} icon={<Search20Regular />} onClick={() => setTellMeOpen(true)} />
          </Tooltip>
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" className={s.headerButton} aria-label={`Signed in as ${user.fullName}`}>
                <Avatar name={user.fullName} size={28} color="colorful" />
              </Button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuGroup>
                  <MenuGroupHeader>
                    {user.fullName} · {role.caption}
                  </MenuGroupHeader>
                </MenuGroup>
                <MenuDivider />
                <MenuItem icon={<Key20Regular />} onClick={() => setPasswordOpen(true)}>
                  Change password
                </MenuItem>
                <MenuItem icon={<SignOut20Regular />} onClick={signOut}>
                  Sign out
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        </header>
        <Suspense fallback={null}>
          <NavBar role={role} />
        </Suspense>
        <main className={s.main}>{children}</main>
      </div>
      <TellMe open={tellMeOpen} onOpenChange={setTellMeOpen} />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </UserContext.Provider>
  );
}
