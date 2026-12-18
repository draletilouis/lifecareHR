"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Popover, PopoverSurface, PopoverTrigger } from "@fluentui/react-components";
import {
  Add16Regular, Apps20Regular, Building16Regular, ChevronDown16Regular,
  Dismiss20Regular, DocumentText16Regular, History16Regular, Home20Regular,
  People16Regular, PeopleTeam20Regular,
} from "@fluentui/react-icons";
import { canInsert, navHref, newRecordHref, pages, tables, type NavItem, type RoleDef } from "@/shared/meta";
import "./navigation.css";

type Entry = { caption: string; href: string; icon: React.ReactNode };
type Group = { title: string; items: Entry[] };

function entry(item: NavItem): Entry {
  const icon = item.page === "employees" || item.page === "users" ? <People16Regular />
    : item.page === "departments" ? <Building16Regular />
    : ["change-log", "employment-history"].includes(item.page) ? <History16Regular />
    : <DocumentText16Regular />;
  return { caption: item.caption, href: navHref(item), icon };
}

function unique(items: Entry[]) {
  return Array.from(new Map(items.map(item => [item.href, item])).values());
}

function groupsFor(role: RoleDef) {
  return role.areas.map(area => {
    const actions: Entry[] = [];
    for (const item of area.items) {
      const page = pages[item.page];
      const table = tables[page.table];
      if (page.kind === "list" && page.cardPage && canInsert(role.id, table)) {
        actions.push({ caption: page.newCaption ?? "New " + table.caption.toLowerCase(), href: newRecordHref(page), icon: <Add16Regular /> });
      }
    }
    const groups: Group[] = [
      { title: "Records", items: area.items.map(entry) },
      { title: "Actions", items: actions },
      { title: "Setup", items: (area.setup ?? []).map(entry) },
      { title: "Reports", items: (area.reports ?? []).map(entry) },
    ];
    return { title: area.caption, groups: groups.filter(group => group.items.length) };
  });
}

export function NavBar({ role }: { role: RoleDef }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState("");
  const page = pages[pathname.split("/")[2]];
  const list = page?.kind === "card" ? page.listPage : page?.id;
  const areas = groupsFor(role);
  const records = areas.map(area => ({
    title: area.title,
    items: area.groups.filter(g => g.title === "Records" || g.title === "Actions").flatMap(g => g.items),
  }));
  const reports = unique(role.areas.flatMap(a => a.reports ?? []).map(entry));
  const setup = unique(role.areas.flatMap(a => a.setup ?? []).map(entry));
  const shared = [{ title: "Reports", items: reports }, { title: "Setup", items: setup }].filter(g => g.items.length);
  const all = [...records, ...shared];
  const current = reports.find(item => {
    const [path, query] = item.href.split("?");
    return query && path === pathname && Array.from(new URLSearchParams(query)).every(([key, value]) => params.get(key) === value);
  })?.href ?? (pathname.endsWith("/new") ? pathname : "/p/" + list);
  const active = all.find(g => g.items.some(i => i.href === current))?.title;

  function dropdown(title: string, groups: Group[], className = "") {
    const explorer = title === "All menus";
    return (
      <Popover key={title} open={open === title} positioning={explorer ? "below-end" : "below-start"}
        onOpenChange={(_, data) => setOpen(previous => data.open ? title : previous === title ? "" : previous)}>
        <PopoverTrigger disableButtonEnhancement>
          <button type="button" className={className} aria-label={title} aria-expanded={open === title}
            data-current={!open && (title === active || (title === "More" && groups.some(g => g.title === active)))}
            aria-haspopup="dialog">
            {explorer ? <><Apps20Regular /><span>All menus</span></> : <>{title}<ChevronDown16Regular /></>}
          </button>
        </PopoverTrigger>
        <PopoverSurface className="lc-flyout" aria-label={title} style={{ "--columns": Math.min(3, groups.length) } as React.CSSProperties}>
          <div className="lc-flyout-title">
            {title === "People" ? <PeopleTeam20Regular /> : <Apps20Regular />}{title}
            <button type="button" aria-label="Close menu" onClick={() => setOpen("")}><Dismiss20Regular /></button>
          </div>
          <div className="lc-nav-groups">
            {groups.map(group => (
              <section key={group.title}>
                {group.title !== title && <h3>{group.title}</h3>}
                {group.items.map(item => (
                  <Link key={item.href} href={item.href} aria-current={item.href === current ? "page" : undefined}
                    onClick={() => setOpen("")}>
                    {item.icon}{item.caption}
                  </Link>
                ))}
              </section>
            ))}
          </div>
        </PopoverSurface>
      </Popover>
    );
  }

  return (
    <nav className="lc-nav" aria-label="Main">
      <Link href="/" aria-label="Home" aria-current={pathname === "/" ? "page" : undefined}><Home20Regular /><span>Home</span></Link>
      {areas.map(({ title, groups }, i) => {
        const first = groups[0].items[0];
        const cls = i >= 2 ? "lc-later" : "";
        if (groups.length === 1 && groups[0].items.length === 1) {
          return <Link key={title} href={first.href} className={cls} aria-current={title === active ? "page" : undefined}>{title}</Link>;
        }
        // Keep People compact. Audit reports are also available in Reports.
        return dropdown(title, groups.length > 3 ? groups.filter(g => g.title !== "Reports") : groups, cls);
      })}
      {shared.map(group => dropdown(group.title, [group], "lc-secondary"))}
      {shared.length > 0 && dropdown("More", shared, "lc-more")}
      {dropdown("All menus", all, "lc-explorer")}
    </nav>
  );
}
