"use client";
import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Avatar,
  Button,
  makeStyles,
  Menu,
  MenuGroup,
  MenuGroupHeader,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  tokens,
  Tooltip,
} from "@fluentui/react-components";
import { Search20Regular, Home20Regular } from "@fluentui/react-icons";
import { useQueryClient } from "@tanstack/react-query";
import { pages, roles, type RoleDef, type RoleId } from "@/shared/meta";
import { switchRole } from "@/lib/api";
import { TellMe } from "./TellMe";

const UserContext = createContext<RoleDef>(roles.admin);
export const useUser = () => useContext(UserContext);

const useStyles = makeStyles({
  root: { display: "flex", flexDirection: "column", height: "100vh" },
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
  brand: { display: "flex", alignItems: "baseline", gap: "10px", color: "#fff", textDecorationLine: "none" },
  product: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  company: { color: "#B9D9DC", fontSize: tokens.fontSizeBase200 },
  spacer: { flexGrow: 1 },
  headerButton: { color: "#fff", ":hover": { color: "#fff", backgroundColor: "rgba(255,255,255,0.12)" } },
  nav: {
    display: "flex",
    alignItems: "stretch",
    gap: "4px",
    height: "40px",
    padding: "0 16px",
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    overflowX: "auto",
  },
  navLink: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "0 10px",
    color: tokens.colorNeutralForeground2,
    textDecorationLine: "none",
    fontSize: tokens.fontSizeBase300,
    borderBottom: "2px solid transparent",
    whiteSpace: "nowrap",
    ":hover": { color: tokens.colorNeutralForeground1, backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  navActive: { color: tokens.colorBrandForeground1, borderBottomColor: tokens.colorBrandStroke1, fontWeight: tokens.fontWeightSemibold },
  main: { flexGrow: 1, overflow: "auto", minHeight: 0 },
});

export function AppShell({ roleId, children }: { roleId: RoleId; children: React.ReactNode }) {
  const s = useStyles();
  const user = roles[roleId];
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [tellMeOpen, setTellMeOpen] = useState(false);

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

  async function changeRole(role: string) {
    await switchRole(role);
    qc.clear();
    router.push("/");
    router.refresh();
  }

  const activePage = pathname.startsWith("/p/") ? pathname.split("/")[2] : "";

  return (
    <UserContext.Provider value={user}>
      <div className={s.root}>
        <header className={s.header}>
          <Link href="/" className={s.brand}>
            <span className={s.product}>Lifecare HR</span>
            <span className={s.company}>Lifecare Hospital Arua</span>
          </Link>
          <div className={s.spacer} />
          <Tooltip content="Tell me what you want to do (Alt+Q)" relationship="label">
            <Button appearance="subtle" className={s.headerButton} icon={<Search20Regular />} onClick={() => setTellMeOpen(true)} />
          </Tooltip>
          <Menu
            checkedValues={{ role: [user.id] }}
            onCheckedValueChange={(_e, d) => d.checkedItems[0] && changeRole(d.checkedItems[0])}
          >
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" className={s.headerButton} aria-label={`Signed in as ${user.userName}`}>
                <Avatar name={user.userName} size={28} color="colorful" />
              </Button>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                <MenuGroup>
                  <MenuGroupHeader>
                    {user.userName} · {user.caption}
                  </MenuGroupHeader>
                </MenuGroup>
                <MenuGroup>
                  <MenuGroupHeader>Preview as role (until sign-in is built)</MenuGroupHeader>
                  {Object.values(roles).map((r) => (
                    <MenuItemRadio key={r.id} name="role" value={r.id}>
                      {r.caption} — {r.userName}
                    </MenuItemRadio>
                  ))}
                </MenuGroup>
              </MenuList>
            </MenuPopover>
          </Menu>
        </header>
        <nav className={s.nav} aria-label="Main">
          <Link href="/" className={mergeClasses(s.navLink, pathname === "/" && s.navActive)}>
            <Home20Regular /> Home
          </Link>
          {user.nav.map((n) => (
            <Link key={n.page} href={`/p/${n.page}`} className={mergeClasses(s.navLink, isInSection(activePage, n.page) && s.navActive)}>
              {n.caption}
            </Link>
          ))}
        </nav>
        <main className={s.main}>{children}</main>
      </div>
      <TellMe open={tellMeOpen} onOpenChange={setTellMeOpen} />
    </UserContext.Provider>
  );
}

// A card page belongs to the section of its list page.
function isInSection(active: string, navPage: string) {
  if (active === navPage) return true;
  const p = pages[active];
  return p?.kind === "card" && p.listPage === navPage;
}
