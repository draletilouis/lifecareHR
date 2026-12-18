"use client";
import { canLeaveCard } from "./cardGuard";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Text,
  tokens,
  Tooltip,
} from "@fluentui/react-components";
import {
  ChevronDown12Regular,
  ChevronLeft16Regular,
  ChevronRight16Regular,
  Home20Regular,
  Navigation20Regular,
} from "@fluentui/react-icons";
import { navHref, pages, type AreaDef, type NavItem, type RoleDef } from "@/shared/meta";

const useStyles = makeStyles({
  bar: {
    display: "flex",
    alignItems: "stretch",
    height: "40px",
    backgroundColor: tokens.colorNeutralBackground1,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    paddingLeft: "8px",
  },
  scroller: {
    display: "flex",
    alignItems: "stretch",
    gap: "2px",
    flexGrow: 1,
    minWidth: 0,
    overflowX: "auto",
    scrollbarWidth: "none",
    scrollBehavior: "smooth",
    "::-webkit-scrollbar": { display: "none" },
  },
  arrow: { alignSelf: "center", minWidth: "28px", flexShrink: 0 },
  divider: { width: "1px", backgroundColor: tokens.colorNeutralStroke2, margin: "8px 4px", flexShrink: 0 },
  area: {
    display: "flex",
    alignItems: "stretch",
    borderBottom: "2px solid transparent",
    flexShrink: 0,
  },
  areaActive: { borderBottomColor: tokens.colorBrandStroke1 },
  areaLink: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    padding: "0 6px 0 10px",
    color: tokens.colorNeutralForeground2,
    textDecorationLine: "none",
    fontSize: tokens.fontSizeBase300,
    whiteSpace: "nowrap",
    ":hover": { color: tokens.colorNeutralForeground1, backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  single: { paddingRight: "10px" },
  areaLinkActive: { color: tokens.colorNeutralForeground1, fontWeight: tokens.fontWeightSemibold },
  caret: {
    display: "flex",
    alignItems: "center",
    padding: "0 8px 0 2px",
    border: "none",
    background: "none",
    cursor: "pointer",
    color: tokens.colorNeutralForeground3,
    ":hover": { color: tokens.colorNeutralForeground1, backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  sub: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    height: "36px",
    padding: "0 16px",
    backgroundColor: tokens.colorNeutralBackground2,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    boxShadow: tokens.shadow2,
    flexShrink: 0,
  },
  subButton: { color: tokens.colorBrandForeground1, fontWeight: tokens.fontWeightRegular },
  allPanel: { width: "min(640px, 92vw)", maxHeight: "70vh", overflowY: "auto", padding: "16px 20px" },
  allGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: "16px 24px" },
  allHead: { display: "block", fontWeight: tokens.fontWeightSemibold, marginBottom: "6px" },
  allSub: { display: "block", color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, margin: "8px 0 2px" },
  allLink: {
    display: "block",
    padding: "3px 0",
    color: tokens.colorBrandForeground1,
    textDecorationLine: "none",
    fontSize: tokens.fontSizeBase300,
    ":hover": { textDecorationLine: "underline" },
  },
});

/** Does this nav item stand for the page being shown? A card belongs to its list page. */
function matches(item: NavItem, activePage: string) {
  if (item.page === activePage) return true;
  const p = pages[activePage];
  return p?.kind === "card" && p.listPage === item.page;
}

function areaPages(a: AreaDef) {
  return [...a.items, ...(a.setup ?? []), ...(a.reports ?? [])];
}

/**
 * Business Central-style navigation: a row of work areas (each a link to its main page, with ▾ for the rest),
 * arrows when they don't fit, ≡ to see every page at once, and a second row with the area's Setup and Reports.
 */
export function NavBar({ role }: { role: RoleDef }) {
  const s = useStyles();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const activePage = pathname.startsWith("/p/") ? pathname.split("/")[2] : "";
  const isHome = pathname === "/";

  // A page can sit in several areas (e.g. Change Log): stay in the area the user came from.
  const [lastArea, setLastArea] = useState<string | undefined>();
  const candidates = role.areas.filter((a) => areaPages(a).some((i) => matches(i, activePage)));
  const current = isHome ? undefined : (candidates.find((a) => a.caption === lastArea) ?? candidates[0]);
  useEffect(() => {
    if (current && current.caption !== lastArea) setLastArea(current.caption);
  }, [current, lastArea]);

  // Second row: the area's Setup and Reports; on Home, those of every area.
  const pool = current ? [current] : role.areas;
  const dedupe = (list: NavItem[]) => list.filter((x, i) => list.findIndex((y) => navHref(y) === navHref(x)) === i);
  const setup = dedupe(pool.flatMap((a) => a.setup ?? []));
  const reports = dedupe(pool.flatMap((a) => a.reports ?? []));

  // Overflow arrows, shown only when the areas don't fit.
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useLayoutEffect(() => {
    measure();
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, role]);
  const scrollBy = (dx: number) => scroller.current?.scrollBy({ left: dx });

  // Keep the current area in view.
  useEffect(() => {
    scroller.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current?.caption]);

  const [allOpen, setAllOpen] = useState(false);
  const isCurrentLink = (i: NavItem) => matches(i, activePage) && (!i.query || Object.entries(i.query).every(([k, v]) => search.get(k) === v));

  return (
    <>
      <nav className={s.bar} aria-label="Main">
        {edges.left && (
          <Button className={s.arrow} appearance="subtle" size="small" icon={<ChevronLeft16Regular />} aria-label="Scroll menus left" onClick={() => scrollBy(-240)} />
        )}
        <div className={s.scroller} ref={scroller} onScroll={measure}>
          <div className={mergeClasses(s.area, isHome && s.areaActive)} data-active={isHome}>
            <Link href="/" className={mergeClasses(s.areaLink, s.single, isHome && s.areaLinkActive)} aria-current={isHome ? "page" : undefined}>
              <Home20Regular /> Home
            </Link>
          </div>
          {role.areas.map((a) => {
            const active = current?.caption === a.caption;
            const first = a.items[0];
            if (a.items.length === 1 && !a.setup?.length && !a.reports?.length) {
              return (
                <div key={a.caption} className={mergeClasses(s.area, active && s.areaActive)} data-active={active}>
                  <Link href={navHref(first)} className={mergeClasses(s.areaLink, s.single, active && s.areaLinkActive)} aria-current={active ? "page" : undefined}>
                    {a.caption}
                  </Link>
                </div>
              );
            }
            return (
              <div key={a.caption} className={mergeClasses(s.area, active && s.areaActive)} data-active={active}>
                <Link
                  href={navHref(first)}
                  className={mergeClasses(s.areaLink, active && s.areaLinkActive)}
                  onClick={() => setLastArea(a.caption)}
                  aria-current={active ? "true" : undefined}
                >
                  {a.caption}
                </Link>
                <Menu positioning="below-start">
                  <MenuTrigger disableButtonEnhancement>
                    <button type="button" className={s.caret} aria-label={`${a.caption} menu`}>
                      <ChevronDown12Regular />
                    </button>
                  </MenuTrigger>
                  <MenuPopover>
                    <MenuList>
                      {a.items.map((i) => (
                        <MenuItem
                          key={navHref(i)}
                          onClick={() => {
                            setLastArea(a.caption);
                            canLeaveCard() && router.push(navHref(i));
                          }}
                        >
                          {i.caption}
                        </MenuItem>
                      ))}
                    </MenuList>
                  </MenuPopover>
                </Menu>
              </div>
            );
          })}
        </div>
        {edges.right && (
          <Button className={s.arrow} appearance="subtle" size="small" icon={<ChevronRight16Regular />} aria-label="Scroll menus right" onClick={() => scrollBy(240)} />
        )}
        <div className={s.divider} />
        <Popover open={allOpen} onOpenChange={(_e, d) => setAllOpen(d.open)} positioning="below-end" trapFocus>
          <PopoverTrigger disableButtonEnhancement>
            <Tooltip content="All menus" relationship="label">
              <Button className={s.arrow} appearance="subtle" icon={<Navigation20Regular />} style={{ marginRight: "8px" }} />
            </Tooltip>
          </PopoverTrigger>
          <PopoverSurface className={s.allPanel} aria-label="All menus">
            <div className={s.allGrid}>
              {role.areas.map((a) => (
                <div key={a.caption}>
                  <Text className={s.allHead}>{a.caption}</Text>
                  {[
                    ["", a.items],
                    ["Setup", a.setup ?? []],
                    ["Reports", a.reports ?? []],
                  ].map(([label, list]) =>
                    (list as NavItem[]).length ? (
                      <div key={label as string}>
                        {label && <Text className={s.allSub}>{label as string}</Text>}
                        {(list as NavItem[]).map((i) => (
                          <Link
                            key={navHref(i)}
                            href={navHref(i)}
                            className={s.allLink}
                            onClick={() => {
                              setLastArea(a.caption);
                              setAllOpen(false);
                            }}
                          >
                            {i.caption}
                          </Link>
                        ))}
                      </div>
                    ) : null,
                  )}
                </div>
              ))}
            </div>
          </PopoverSurface>
        </Popover>
      </nav>
      {(setup.length > 0 || reports.length > 0) && (
        <div className={s.sub} role="navigation" aria-label={current ? `${current.caption} setup and reports` : "Setup and reports"}>
          {(
              [
                ["Setup", setup],
                ["Reports", reports],
              ] as const
            ).map(([label, list]) =>
              list.length ? (
                <Menu key={label} positioning="below-start">
                  <MenuTrigger disableButtonEnhancement>
                    <Button appearance="subtle" size="small" className={s.subButton} icon={<ChevronDown12Regular />} iconPosition="after">
                      {label}
                    </Button>
                  </MenuTrigger>
                  <MenuPopover>
                    <MenuList>
                      {list.map((i) => (
                        <MenuItem key={navHref(i)} onClick={() => canLeaveCard() && router.push(navHref(i))} aria-current={isCurrentLink(i) ? "page" : undefined}>
                          {i.caption}
                        </MenuItem>
                      ))}
                    </MenuList>
                  </MenuPopover>
                </Menu>
              ) : null,
            )}
        </div>
      )}
    </>
  );
}
