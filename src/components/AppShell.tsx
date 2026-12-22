"use client";
import { useCallback, createContext, Suspense, useContext, useEffect, useState } from "react";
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
  MenuItemCheckbox,
} from "@fluentui/react-components";
import { Alert20Regular, Settings20Regular, Table20Regular, Search20Regular, Key20Regular, SignOut20Regular } from "@fluentui/react-icons";
import { canTransfer, moduleRole, stockAccess } from "@/shared/modules";
import { canReports } from "@/shared/reports";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { accessTo, type RoleDef, type SessionUser } from "@/shared/meta";
import { auth, request, useList } from "@/lib/api";
import { useRouter } from "next/navigation";
import { canLeaveCard } from "./cardGuard";
import { TellMe } from "./TellMe";
import { NavBar } from "./NavBar";
import { ChangePasswordDialog } from "./PasswordDialogs";

export const ListSettingsContext = createContext<(open: (() => void) | null) => void>(() => {});

const UserContext = createContext<SessionUser | null>(null);

/** The signed-in user. */
export function useUser(): SessionUser {
  const u = useContext(UserContext);
  if (!u) throw new Error("useUser must be used inside AppShell");
  return u;
}

/** The signed-in user's role: navigation, Role Center and actions. */
export function useRole(): RoleDef {
  return moduleRole(useUser());
}

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", height: "100dvh" },
  main: { flexGrow: 1, overflow: "auto", minHeight: 0 },
});

export function AppShell({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const s = useStyles();
  const role = moduleRole(user);
  const qc = useQueryClient();
  const router = useRouter();
  const [views, setViews] = useState<(() => void) | null>(null);
  const registerViews = useCallback((open: (() => void) | null) => setViews(() => open), []);
  const preference = "lc:" + user.id + ":compact";
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(localStorage.getItem(preference) === "true"); } catch { /* Session only */ }
  }, [preference]);
  const tasks = user.modules.includes("tasks");
  const config = useQuery({ queryKey: ["modules", user.id], queryFn: () => request<{revision:number}>("/api/modules"), refetchInterval: 60000 });
  useEffect(() => {
    if (config.data && config.data.revision !== user.moduleRevision) window.location.reload();
  }, [config.data, user.moduleRevision]);
  const notifications = useQuery({ queryKey: ["tasks", "alerts"], queryFn: () => request<{unread:number}>("/api/tasks?id=alerts"), enabled: tasks, refetchInterval: 30000 });
  const reports = canReports(user);
  const received = useQuery({ queryKey: ["reports", "alerts"], queryFn: () => request<{unread:number}>("/api/reports?view=alerts"), enabled: reports, refetchInterval: 60000 });
  const linked = canTransfer(user) && user.modules.includes("enterprise") && ["manager", "operator"].includes(stockAccess(user));
  const parcels = useQuery({ queryKey: ["linked-transfers", "alerts"], queryFn: () => request<{unread:number}>("/api/linked-transfers?view=alerts"), enabled: linked, refetchInterval: 60000 });
  const contracts = user.modules.includes("contracts") && !!accessTo(user.role, "contracts");
  const expired = useList("contracts", { filters: { status: "active", endDate: "past" }, limit: 0 }, contracts);
  const due = useList("contracts", { filters: { status: "active", endDate: "next30" }, limit: 0 }, contracts);
  const alerts = [
    { caption: "Expired, not renewed", period: "past", result: expired },
    { caption: "Expiring in 30 days", period: "next30", result: due },
  ];
  const count = alerts.reduce((n, a) => n + (a.result.data?.total ?? 0), 0);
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
        <header className="lc-header">
          <Link href="/" className="lc-brand">
            {user.tenantName}
          </Link>
          <button className="lc-search" type="button" aria-label="Search pages and actions" aria-keyshortcuts="Alt+Q" onClick={() => setTellMeOpen(true)}>
            <Search20Regular /><span>Search pages and actions</span><kbd>Alt + Q</kbd>
          </button>
          <div className="lc-tools">
            {(contracts || tasks || reports || linked) && <Menu onOpenChange={(_, data) => {
              if (data.open) for (const alert of alerts) void alert.result.refetch();
            }}>
              <MenuTrigger disableButtonEnhancement>
                <button type="button" className="lc-bell" aria-label="Notifications" data-alerts={(contracts && count > 0) || (tasks && !!notifications.data?.unread) || (reports && !!received.data?.unread) || (linked && !!parcels.data?.unread)}>
                  <Alert20Regular />
                </button>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  {tasks && <MenuItem onClick={() => { if (canLeaveCard()) router.push("/p/tasks?view=Unread"); }}>
                    Tasks &amp; Inquiries · {notifications.data?.unread ?? 0} unread
                  </MenuItem>}
                  {reports && <MenuItem onClick={() => { if (canLeaveCard()) router.push("/p/reports?view=Received"); }}>
                    Reports · {received.data?.unread ?? 0} unread
                  </MenuItem>}
                  {linked && <MenuItem onClick={() => { if (canLeaveCard()) router.push("/p/linked-transfers"); }}>
                    Linked transfers · {parcels.data?.unread ?? 0} waiting
                  </MenuItem>}
                  {contracts && <MenuGroup>
                    <MenuGroupHeader>Contract alerts</MenuGroupHeader>
                    {alerts.map(({ caption, period, result }) => (
                      <MenuItem key={period} onClick={() => {
                        if (canLeaveCard()) router.push("/p/contracts?f.status=active&f.endDate=" + period);
                      }}>{caption} · {result.isError ? "Unavailable" : result.data?.total ?? "…"}</MenuItem>
                    ))}
                  </MenuGroup>}
                </MenuList>
              </MenuPopover>
            </Menu>}
            <Menu checkedValues={{ density: compact ? ["compact"] : [] }} onCheckedValueChange={(_, data) => {
              const next = data.checkedItems.includes("compact");
              setCompact(next);
              try { localStorage.setItem(preference, String(next)); } catch { /* Session only */ }
            }}>
              <MenuTrigger disableButtonEnhancement>
                <button type="button" aria-label="Settings"><Settings20Regular /></button>
              </MenuTrigger>
              <MenuPopover>
                <MenuList>
                  <MenuGroup>
                    <MenuGroupHeader>Personalisation</MenuGroupHeader>
                    {views && <MenuItem icon={<Table20Regular />} onClick={views}>Views and columns</MenuItem>}
                    <MenuItemCheckbox name="density" value="compact">Compact list rows</MenuItemCheckbox>
                  </MenuGroup>
                </MenuList>
              </MenuPopover>
            </Menu>
            <Menu>
              <MenuTrigger disableButtonEnhancement>
                <Button appearance="subtle" className="lc-profile" aria-label={`Signed in as ${user.fullName}`}>
                  <Avatar name={user.fullName} size={28} color="neutral" />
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
          </div>
        </header>
        <Suspense fallback={null}>
          <NavBar role={role} />
        </Suspense>
        <ListSettingsContext.Provider value={registerViews}>
          <main className={s.main} data-compact={compact}>{children}</main>
        </ListSettingsContext.Provider>
      </div>
      <TellMe open={tellMeOpen} onOpenChange={setTellMeOpen} />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </UserContext.Provider>
  );
}
