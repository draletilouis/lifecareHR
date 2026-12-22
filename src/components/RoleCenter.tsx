"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Menu, MenuItem, MenuList, MenuPopover, MenuTrigger } from "@fluentui/react-components";
import { Add20Regular, ArrowRight16Regular, ChevronDown16Regular, MoreHorizontal20Regular, MoreVertical20Regular } from "@fluentui/react-icons";
import { useQuery } from "@tanstack/react-query";
import { accessTo, fieldOf, navHref, pages, tables, type CueDef } from "@/shared/meta";
import { displayValue } from "@/shared/validate";
import { canSeeStock, catalogue, payrollAccess } from "@/shared/modules";
import { request, useList } from "@/lib/api";
import { useRole, useUser } from "./AppShell";
import s from "./RoleCenter.module.css";

type Destination = { caption: string; href: string };

function Commands({ label, items, more = false }: { label: string; items: Destination[]; more?: boolean }) {
  const router = useRouter();
  if (!items.length) return null;
  return <Menu>
    <MenuTrigger disableButtonEnhancement>
      <button type="button" aria-label={label}>
        {more ? (label === "More actions" ? <MoreVertical20Regular /> : <MoreHorizontal20Regular />)
          : <>{label === "New" && <Add20Regular />}{label}<ChevronDown16Regular /></>}
      </button>
    </MenuTrigger>
    <MenuPopover>
      <MenuList>
        {items.map(item => <MenuItem key={item.href} onClick={() => router.push(item.href)}>{item.caption}</MenuItem>)}
      </MenuList>
    </MenuPopover>
  </Menu>;
}

function Welcome() {
  const user = useUser();
  const role = useRole();
  const now = new Date();
  const timeZone = "Africa/Kampala";
  const hour = Number(now.toLocaleString("en", { timeZone, hour: "numeric", hourCycle: "h23" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const links = role.areas.flatMap(area => [...area.items, ...(area.setup ?? [])]);
  const contracts = user.modules.includes("contracts") && accessTo(user.role, "contracts");
  const shortcuts = ["employees", "contracts", "departments", "vendors", "inventory", "users"]
    .flatMap(page => {
      const item = links.find(link => link.page === page);
      if (item) return [item];
      return page === "contracts" && contracts ? [{ page, caption: "Contracts" }] : [];
    });
  const actions = role.actions.map(a => ({ ...a, href: "/p/" + a.page + (a.newRecord ? "/new" : "") }));
  const process = actions.filter(a => !a.newRecord && a.page !== "modules" && !shortcuts.some(i => i.page === a.page));
  const reports = role.areas.flatMap(area => area.reports ?? []).map(i => ({ caption: i.caption, href: navHref(i) }));
  const setup = role.areas.flatMap(area => area.setup ?? []).filter(i => !shortcuts.includes(i))
    .map(i => ({ caption: i.page === "modules" ? "Manage modules" : i.caption, href: navHref(i) }));

  return <>
    {shortcuts.length > 0 && <nav className={s.shortcuts} aria-label="Frequently used pages">
      {shortcuts.map(i => <Link key={i.page} href={navHref(i)}>{i.caption}</Link>)}
    </nav>}
    <div className={s.welcome}>
      <div>
        <h1>{greeting}, {user.fullName.split(" ")[0]}</h1>
        <p>{role.caption} · {now.toLocaleDateString("en-GB", { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
      </div>
      <div className={s.actions}>
        <Commands label="New" items={actions.filter(a => a.newRecord)} />
        <Commands label="Process" items={process} />
        <Commands label="Reports" items={reports} />
        <Commands label="More actions" items={setup} more />
      </div>
    </div>
  </>;
}

export function cueHref(c: CueDef) {
  const query = Object.fromEntries(Object.entries(c.filters ?? {}).map(([k,v]) => ["f." + k, v]));
  return navHref({ ...c, query: Object.keys(query).length ? query : undefined });
}

function Tile({ caption, href, count, error, deadline }: Destination & { count?: number; error: boolean; deadline?: string }) {
  return <Link className={s.tile} href={href} data-deadline={count ? deadline : undefined}>
    <span>{caption}</span>
    {error ? <span>Unavailable</span> : <strong>{count ?? "…"}</strong>}
  </Link>;
}

function Cue({ cue }: { cue: CueDef }) {
  const { data, isError } = useList(pages[cue.page].table, { filters: cue.filters, limit: 0 });
  const deadline = cue.filters?.endDate;
  return <Tile caption={deadline === "past" ? "Expired contracts" : cue.caption}
    href={cueHref(cue)} deadline={deadline} count={data?.total} error={isError} />;
}

function Approvals() {
  const user = useUser();
  const { data, isError } = useQuery({
    queryKey: ["tasks", "queue"],
    queryFn: () => request<{ rows: { creator: string; status: string }[] }>("/api/tasks"),
    select: queue => queue.rows.filter(r => r.creator === user.id && r.status === "Awaiting approval").length,
    refetchInterval: 30000,
  });
  return <Tile caption="Requests to approve" href="/p/tasks?view=Review" count={data} error={isError} />;
}

function ExtraCue({ cue }: { cue: CueDef }) {
  const router = useRouter();
  const { data, error } = useList(pages[cue.page].table, { filters: cue.filters, limit: 0 });
  return <MenuItem onClick={() => router.push(cueHref(cue))}>{cue.caption} · {error ? "Unavailable" : data?.total ?? "…"}</MenuItem>;
}

function Activities() {
  const user = useUser();
  const role = useRole();
  const tasks = user.modules.includes("tasks");
  const profiles = user.modules.includes("people") && ["admin", "hr"].includes(user.role);
  const groups = role.cues.map(g => ({ ...g, items: g.items.filter(c => accessTo(user.role, pages[c.page].table)) }))
    .filter(g => g.items.length);
  const primary = groups.filter(g => !["Access", "Activity"].includes(g.group));
  const visible = primary.length || tasks || profiles ? primary : groups;
  const extra = groups.filter(g => !visible.includes(g)).flatMap(g => g.items);
  if (!visible.length && !tasks && !profiles) return null;
  return <section>
    <div className={s.heading}>
      <h2>Activities</h2>
      {!!extra.length && <Menu>
        <MenuTrigger disableButtonEnhancement><button type="button" aria-label="More activities"><MoreHorizontal20Regular /></button></MenuTrigger>
        <MenuPopover><MenuList>{extra.map(c => <ExtraCue key={c.caption} cue={c} />)}</MenuList></MenuPopover>
      </Menu>}
    </div>
    <div className={s.groups}>
      {visible.map(g => <section key={g.group} style={{ flexGrow: g.items.length }}>
        <h3>{g.group}</h3>
        <div className={s.tiles}>{g.items.map(c => <Cue key={c.caption} cue={c} />)}</div>
      </section>)}
      {(tasks || profiles) && <section style={{ flexGrow: Number(tasks) + Number(profiles) }}>
        <h3>Approvals</h3>
        <div className={s.tiles}>
          {tasks && <Approvals />}
          {profiles && <Cue cue={{ page: "employees", caption: "Incomplete profiles", filters: { profile: "incomplete" } }} />}
        </div>
      </section>}
    </div>
  </section>;
}

function Contracts() {
  const past = { status: "active", endDate: "past" };
  const soon = { status: "active", endDate: "next30" };
  const expired = useList("contracts", { filters: past, sort: "endDate", dir: "asc", limit: 3 });
  const due = useList("contracts", { filters: soon, sort: "endDate", dir: "asc", limit: 3 });
  const rows = [
    ...(expired.data?.rows ?? []).map(row => ({ row, overdue: true })),
    ...(due.data?.rows ?? []).map(row => ({ row, overdue: false })),
  ].slice(0, 3);
  const error = expired.error || due.error;
  return <section>
    <div className={s.subheading}>
      <h3>Contracts requiring attention</h3>
      <Commands label="Contract options" more items={[past, soon].map((filters, i) => ({
        caption: i ? "Expiring in 30 days" : "Expired contracts", href: cueHref({ page: "contracts", caption: "Contracts", filters }),
      }))} />
    </div>
    {error && <p role="alert">Some contracts could not be loaded.</p>}
    {rows.length ? <table aria-label="Contracts requiring attention">
      <thead><tr><th>Contract No.</th><th>Name</th><th>End date</th><th>Status</th></tr></thead>
      <tbody>{rows.map(({row, overdue}) => <tr key={row.id}>
        <td><Link href={"/p/contract/" + row.id}>{String(row.no)}</Link></td>
        <td>{String(row.partyName ?? "")}</td>
        <td>{displayValue(fieldOf(tables.contracts, "endDate"), row.endDate)}</td>
        <td data-overdue={overdue}>{overdue ? "Expired" : "Expiring soon"}</td>
      </tr>)}</tbody>
    </table> : !error && <p>{expired.isLoading || due.isLoading ? "Loading contracts…" : "No expired contracts or renewals due in the next 30 days."}</p>}
    <Link className={s.all} href="/p/contracts">View all contracts <ArrowRight16Regular /></Link>
  </section>;
}

function Inventory() {
  const user = useUser();
  const { data, error } = useQuery({ queryKey: ["stock-cues", user.tenantId, user.id],
    queryFn: () => request<{ low: number; expiry: number; pending: number }>("/api/inventory?cues=1") });
  return <section>
    <h3>Inventory</h3>
    {error ? <p role="alert">Inventory totals unavailable.</p> : <>
      <Link className={s.line} href="/p/inventory?view=reports">At or below reorder <span>{data?.low ?? "…"}</span></Link>
      <Link className={s.line} href="/p/inventory?view=lots&filter=expiry">Expired or due in 30 days <span>{data?.expiry ?? "…"}</span></Link>
      <Link className={s.line} href="/p/inventory?view=journals&filter=Pending">Pending stock journals <span>{data?.pending ?? "…"}</span></Link>
    </>}
  </section>;
}

function Reviews() {
  const user = useUser();
  const time = user.modules.some(m => ["attendance", "leave", "roster"].includes(m)) && !!(user.employeeNo || ["admin","hr"].includes(user.role));
  const payroll = ["prepare","approve"].includes(payrollAccess(user));
  const queue = useQuery({ queryKey: ["time","queue",user.tenantId,user.id,user.moduleRevision], enabled: time,
    queryFn: () => request<Record<string,number>>("/api/time?queue"), refetchInterval: 60000 });
  const pay = useQuery({ queryKey: ["payroll",user.tenantId,user.id,user.moduleRevision,"queue"], enabled: payroll,
    queryFn: () => request<{count:number;status:string}>("/api/payroll?view=queue") });
  const pending = Object.entries(queue.data ?? {}).filter(([,count]) => count > 0);
  const hr = useQuery({ queryKey: ["hr-queue",user.tenantId,user.id,user.moduleRevision], enabled: ["performance","recruitment","lifecycle"].some(m => user.modules.includes(m)),
    queryFn: () => request<Record<string,number>>("/api/hr-queue"), refetchInterval: 60000 });
  const people = Object.entries(hr.data ?? {}).filter(([,count]) => count > 0);
  if (!pending.length && !pay.data?.count && !people.length && !queue.error && !pay.error && !hr.error) return null;
  return <section>
    <h3>Awaiting review</h3>
    {(queue.error || pay.error || hr.error) && <p role="alert">Some review counts are unavailable.</p>}
    {pending.map(([tab,count]) =>
      <Link key={tab} className={s.line} href={"/p/" + (tab === "Requests" ? "leave" : tab === "Corrections" ? "attendance" : "roster") + "?review=" + tab}>
        {tab === "Requests" ? "Leave requests" : tab === "Corrections" ? "Attendance corrections" : tab} <span>{count}</span>
      </Link>)}
    {people.map(([page,count]) => <Link key={page} className={s.line} href={"/p/" + page}>{catalogue.find(m => m.id === page)!.name} <span>{count}</span></Link>)}
    {!!pay.data?.count && <Link className={s.line} href={"/p/payroll?status=" + encodeURIComponent(pay.data.status)}>
      {pay.data.status === "Approved" ? "Payroll ready to post" : "Payroll awaiting approval"} <span>{pay.data.count}</span>
    </Link>}
  </section>;
}

export function RoleCenter() {
  const user = useUser();
  return <div className={s.home}>
    <Welcome />
    <Activities />
    {!user.modules.length && <p>No optional modules are active. {user.role === "admin" ? "Open More actions and choose Manage modules to get started." : "Contact your organisation administrator for access."}</p>}
    <section className={s.insights}>
      <div className={s.heading}><h2>Insights</h2></div>
      {user.modules.includes("contracts") && accessTo(user.role, "contracts") && <Contracts />}
      {canSeeStock(user) && <Inventory />}
      <Reviews />
    </section>
  </div>;
}
