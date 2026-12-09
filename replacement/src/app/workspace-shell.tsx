"use client";

import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {useEffect, useRef, useState} from "react";
import {
  Activity, ArrowLeftRight, Bell, BookOpen, Building2, CalendarCheck, CalendarDays, CalendarRange, ChartColumn, ChevronDown, ChevronRight,
  ClipboardCheck, Clock, FileText, Gauge, Headset, History, LayoutDashboard, LifeBuoy, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search,
  ShieldCheck, Sun, Target, UserPlus, UserRound, Users, Wallet, X, Timer, type LucideIcon
} from "lucide-react";
import {signOut} from "./actions";

type Item = [label: string, href: string, icon: LucideIcon];
const groups: {name: string; items: Item[]}[] = [
  {name: "Overview", items: [["Dashboard", "/", LayoutDashboard], ["Notifications", "/work/inbox", Bell]]},
  {name: "Time & attendance", items: [["Clocking", "/work/attendance", Timer], ["Duty roster", "/roster", CalendarDays], ["Roster planner", "/planner", CalendarRange], ["Roster approvals", "/roster-approvals", CalendarCheck], ["Shift swaps", "/swaps", ArrowLeftRight], ["Punch corrections", "/corrections", Clock]]},
  {name: "People", items: [["Staff directory", "/staff", Users], ["Performance", "/work/performance", Target], ["Employee lifecycle", "/work/lifecycle", LifeBuoy], ["Recruitment", "/work/recruitment", UserPlus]]},
  {name: "Leave", items: [["Leave applications", "/leave", ClipboardCheck], ["Leave policies", "/work/leave-policy", BookOpen]]},
  {name: "Operations", items: [["Service desk", "/service-desk", Headset], ["Documents", "/documents", FileText], ["Payroll", "/work/payroll", Wallet]]},
  {name: "Administration", items: [["Companies & branches", "/work/organisation", Building2], ["Reports", "/work/reports", ChartColumn], ["Activity log", "/work/audit", History]]}
];
const restricted = new Set(["/work/recruitment", "/work/leave-policy", "/work/organisation", "/work/reports", "/work/audit"]);
type User = {name: string; role: string; title: string};

export function WorkspaceShell({user, unread, children}: {user: User | null; unread: number; children: React.ReactNode}) {
  const path = usePathname();
  const router = useRouter();
  const active = (href: string) => href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const profile = useRef<HTMLDetailsElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setCollapsed(localStorage.getItem("hr-sidebar-expanded") === "false");
    setDark(localStorage.getItem("dark-mode") === "true");
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.current?.focus(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { drawer.current?.close(); if (profile.current) profile.current.open = false; }, [path]);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  function expand(value: boolean) { setCollapsed(!value); localStorage.setItem("hr-sidebar-expanded", String(value)); }
  function theme() { setDark(!dark); localStorage.setItem("dark-mode", String(!dark)); }

  const isHR = !!user && ["SUPER_ADMIN", "HR"].includes(user.role);
  const visible = groups.map(g => ({...g, items: g.items.filter(([, href]) => (isHR || !restricted.has(href)))})).filter(g => g.items.length);
  const current = groups.flatMap(g => g.items.map(i => ({group: g.name, item: i}))).find(({item: [, href]}) => active(href));
  const title = current?.item[0] ?? (path.startsWith("/statements") ? "Payroll statement" : path === "/profile" ? "My profile" : "Workspace");
  const section = current?.group ?? (path.startsWith("/statements") ? "Operations" : "Account");
  const initials = user?.name.split(" ").map(n => n[0]).slice(0, 2).join("") ?? "";

  const brand = <div className="brand"><Link href="/" aria-label="Lifecare HR dashboard"><span className="brand-mark"><Activity/></span><span><b>Lifecare HR</b><small>Lifecare Hospital Arua</small></span></Link></div>;
  function sidebar(mobile: boolean) {
    const compact = !mobile && collapsed;
    return <>{brand}
      <nav aria-label="HR navigation">{visible.map(g => <div key={g.name} className="nav-section">
        <span className="nav-label">{g.name}</span>
        {g.items.map(([label, href, Icon]) => <Link key={href} className="side-item" href={href} aria-current={active(href) ? "page" : undefined} title={compact ? label : undefined}>
          <Icon/><span>{label}</span>{href === "/work/inbox" && unread > 0 && <em className="count">{unread}</em>}
        </Link>)}
      </div>)}</nav>
      <div className="side-footer">
        {user && <Link href="/profile" className="side-user" title={user.name} style={{textDecoration: "none"}}><span className="avatar">{initials}</span><span><b>{user.name}</b><small>{user.title}</small></span></Link>}
        {!mobile && <button className="collapse" type="button" aria-label={compact ? "Expand sidebar" : "Collapse sidebar"} onClick={() => expand(compact)}>{compact ? <PanelLeftOpen/> : <PanelLeftClose/>}</button>}
      </div></>;
  }
  const themeButton = <button type="button" className="icon-button" onClick={theme} aria-label={dark ? "Use light theme" : "Use dark theme"}>{dark ? <Sun/> : <Moon/>}</button>;

  if (["/login", "/recovery", "/careers"].includes(path)) return <>{children}</>;
  if (!user)
    return <div className="public"><header><span className="public-brand"><span className="brand-mark"><Activity/></span> Lifecare HR</span>{themeButton}</header>{children}</div>;

  return <div className="app-shell">
    <aside className={"side desktop" + (collapsed ? " compact" : "")}>{sidebar(false)}</aside>
    <dialog ref={drawer} aria-label="HR navigation" className="drawer" onClick={e => { if (e.target === drawer.current) drawer.current.close(); }}>
      <aside className="side"><button className="drawer-close icon-button" onClick={() => drawer.current?.close()} aria-label="Close navigation"><X/></button>{sidebar(true)}</aside>
    </dialog>
    <div className="content">
      <header className="topbar">
        <button className="mobile-menu icon-button" onClick={() => drawer.current?.showModal()} aria-label="Open navigation"><Menu/></button>
        <div className="crumbs"><span>{section}</span><ChevronRight/><strong>{title}</strong></div>
        <form className="search" role="search" onSubmit={e => { e.preventDefault(); const q = search.current?.value.trim(); router.push("/staff" + (q ? "?q=" + encodeURIComponent(q) : "")); }}>
          <Search/><input ref={search} name="q" placeholder="Search people or departments" aria-label="Search staff"/><kbd>Ctrl K</kbd>
        </form>
        <div className="header-tools">
          <Link className="icon-button" href="/work/inbox" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}><Bell/>{unread > 0 && <span className="dot"/>}</Link>
          {themeButton}
          <details ref={profile} className="profile-menu" onKeyDown={e => { if (e.key === "Escape") profile.current?.removeAttribute("open"); }}>
            <summary aria-label="Account menu"><span className="avatar">{initials}</span><span>{user.name.split(" ")[0]}</span><ChevronDown size={14}/></summary>
            <div>
              <div className="menu-head"><b>{user.name}</b><small>{user.title}</small></div>
              <Link href="/profile"><UserRound size={14} style={{display: "inline", marginRight: 8, verticalAlign: -2}}/>My profile</Link>
              {isHR && <Link href="/work/audit"><ShieldCheck size={14} style={{display: "inline", marginRight: 8, verticalAlign: -2}}/>Activity log</Link>}
              <Link href="/work/attendance"><Gauge size={14} style={{display: "inline", marginRight: 8, verticalAlign: -2}}/>Clock in / out</Link>
              <form action={signOut}><button>Sign out</button></form>
            </div>
          </details>
        </div>
      </header>
      <div className="body-content">{children}</div>
      <footer>© {new Date().getFullYear()} Lifecare Hospital Arua · HR workspace</footer>
    </div>
  </div>;
}
