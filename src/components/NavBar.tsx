"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Popover, PopoverSurface, PopoverTrigger, useArrowNavigationGroup } from "@fluentui/react-components";
import {
  Add16Regular, Apps20Regular, ChevronDown16Regular, Dismiss20Regular, Home20Regular,
} from "@fluentui/react-icons";
import { canInsert, navHref, newRecordHref, pages, tables, type NavItem, type RoleDef } from "@/shared/meta";
import "./navigation.css";

type Entry = { caption: string; href: string; icon?: React.ReactNode };
type Group = { title: string; items: Entry[] };

function entry(item: NavItem): Entry {
  return { caption: item.caption, href: navHref(item) };
}

function unique(items: Entry[]) {
  return Array.from(new Map(items.map(item => [item.href, item])).values());
}

function groupsFor(role: RoleDef) {
  return role.areas.map(area => {
    const actions: Entry[] = [];
    for (const item of area.items) {
      const page = pages[item.page];
      if (!page) continue;
      const table = tables[page.table];
      if (page.kind === "list" && page.cardPage && canInsert(role.id, table)) {
        actions.push({ caption: page.newCaption ?? "New " + table.caption.toLowerCase(), href: newRecordHref(page), icon: <Add16Regular /> });
      }
    }
    const time = (item: NavItem) => area.caption === "People" && ["attendance", "leave", "roster", "payroll"].includes(item.page);
    const groups: Group[] = [
      { title: "Records", items: area.items.filter(item => !time(item)).map(entry) },
      { title: "Time & payroll", items: area.items.filter(time).map(entry) },
      { title: "Actions", items: actions },
      { title: "Setup", items: (area.setup ?? []).map(entry) },
      { title: "Reports", items: (area.reports ?? []).map(entry) },
    ];
    return { title: area.caption, groups: groups.filter(group => group.items.length) };
  });
}

export function NavBar({ role }: { role: RoleDef }) {
  const navigation = useArrowNavigationGroup({ axis: "grid", tabbable: true });
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState("");
  const page = pages[pathname.split("/")[2]];
  const list = page?.kind === "card" ? page.listPage : page?.id ?? pathname.split("/")[2];
  const areas = groupsFor(role);
  const all=areas.map(area=>({title:area.title,items:unique(area.groups.flatMap(g=>g.items))}));
  const reports=all.flatMap(a=>a.items);
  const current = reports.find(item => {
    const [path, query] = item.href.split("?");
    return query && path === pathname && Array.from(new URLSearchParams(query)).every(([key, value]) => params.get(key) === value);
  })?.href ?? (pathname.endsWith("/new") ? pathname : "/p/" + list);
  const active = all.find(g => g.items.some(i => i.href === current))?.title;

  function dropdown(title: string, groups: Group[], className = "") {
    const explorer = title === "All menus";
    const columns: Group[][] = [];
    for (const group of groups) {
      const last = columns.at(-1);
      if (!explorer && group.title === "Reports" && last?.[0].title === "Setup") last.push(group);
      else columns.push([group]);
    }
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
        <PopoverSurface className="lc-flyout" aria-label={title} style={{ "--columns": Math.min(explorer ? 3 : 4, columns.length) } as React.CSSProperties}>
          <div className="lc-flyout-title">
            {title}
            <button type="button" aria-label="Close menu" onClick={() => setOpen("")}><Dismiss20Regular /></button>
          </div>
          <div className="lc-nav-groups" data-columns={columns.length} {...navigation}>
            {columns.map(column => <div className="lc-nav-column" key={column[0].title}>
              {column.map(group => (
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
            </div>)}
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
          return <Link key={title} href={first.href} className={cls} aria-current={title === active ? "page" : undefined}>{title==="Work"||title==="Operations"||title==="People"?first.caption:title}</Link>;
        }
        return dropdown(title,groups,cls);
      })}
      {dropdown("All menus", all, "lc-explorer")}
    </nav>
  );
}
