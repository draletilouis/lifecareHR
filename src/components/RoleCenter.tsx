"use client";
import Link from "next/link";
import { makeStyles, Skeleton, SkeletonItem, Text, tokens } from "@fluentui/react-components";
import { Alert16Regular, CalendarClock16Regular, Add16Regular, ArrowRight16Regular } from "@fluentui/react-icons";
import { fieldOf, pages, accessTo, tables, type CueDef } from "@/shared/meta";
import { displayValue } from "@/shared/validate";
import { payrollAccess,canSeeStock } from "@/shared/modules";
import { useQuery } from "@tanstack/react-query";
import { request, useList } from "@/lib/api";
import { useRole, useUser } from "./AppShell";

const useStyles = makeStyles({
  root: { padding: "var(--lc-page-padding)", maxWidth: "var(--lc-width)", margin: "0 auto", "@media (max-width: 600px)": { padding: "18px 14px" } },
  headline: { fontSize: tokens.fontSizeHero700, fontWeight: tokens.fontWeightSemibold, lineHeight: tokens.lineHeightHero700 },
  sub: { color: tokens.colorNeutralForeground3, marginTop: "4px", display: "block" },
  actions: { display: "flex", flexWrap: "wrap", gap: "4px 16px", margin: "16px 0 8px" },
  action: {
    display: "flex",
    alignItems: "center",
    gap: "6px", minHeight:"var(--lc-control)",
    color: tokens.colorBrandForeground1,
    textDecorationLine: "none",
    fontWeight: tokens.fontWeightSemibold,
    ":hover": { textDecorationLine: "underline" },
  },
  group: { marginTop: "24px" },
  groupTitle: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold, marginBottom: "10px", display: "block" },
  tiles: { display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(min(260px,100%),1fr))", columnGap:"24px" },
  tile: {
    display:"flex",alignItems:"center",justifyContent:"space-between",gap:"12px",padding:"9px 0",
    borderBottom:"1px solid #e3e8ef",color:tokens.colorBrandForeground1,textDecorationLine:"none",
    ":hover":{textDecorationLine:"underline"},
  },
  tileCaption: { display: "flex", gap: "5px", alignItems: "center", fontSize: tokens.fontSizeBase300, lineHeight: tokens.lineHeightBase300 },
  tileValue: { fontWeight: tokens.fontWeightSemibold, fontVariantNumeric:"tabular-nums" },
});

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en", { timeZone: "Africa/Kampala", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function cueHref(c: CueDef) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(c.filters ?? {})) sp.set(`f.${k}`, v);
  const qs = sp.toString();
  return `/p/${c.page}${qs ? `?${qs}` : ""}`;
}

function Cue({ cue }: { cue: CueDef }) {
  const s = useStyles();
  const page = pages[cue.page];
  const { data, error } = useList(page.table, { filters: cue.filters, limit: 0 });
  return (
    <Link href={cueHref(cue)} className={s.tile} data-deadline={cue.filters?.endDate}>
      <span className={s.tileCaption}>
        {cue.filters?.endDate === "past" ? <Alert16Regular /> : cue.filters?.endDate === "next30" ? <CalendarClock16Regular /> : null}
        {cue.caption}
      </span>
      {error ? <span>Unavailable</span> : data ? (
        <span className={s.tileValue}>{data.total}</span>
      ) : (
        <Skeleton appearance="translucent" aria-label="Loading">
          <SkeletonItem style={{ width: "48px", height: "32px" }} />
        </Skeleton>
      )}
    </Link>
  );
}

function Deadlines({ overdue }: { overdue: boolean }) {
  const endDate = overdue ? "past" : "next30";
  const filters = { status: "active", endDate };
  const { data, error } = useList("contracts", { filters, sort: "endDate", dir: "asc", limit: 3 });
  const caption = overdue ? "Expired without renewal" : "Due in the next 30 days";
  return <section>
    <Link className="lc-group" href={cueHref({ page: "contracts", caption, filters })}>
      <span data-deadline={endDate}>{caption}</span>
      <span>{data?.total ?? "…"} →</span>
    </Link>
    {error && <p role="alert">Unable to load contracts.</p>}
    {data?.total === 0 && <p>No contracts in this period.</p>}
    {data?.rows.map(row => <Link className="lc-task" key={row.id} href={"/p/contract/" + row.id}>
      <span><strong>{String(row.partyName || row.no)}</strong>
        <small>{[row.departmentCode, row.no].filter(Boolean).join(" · ")}</small>
      </span>
      <time>{displayValue(fieldOf(tables.contracts, "endDate"), row.endDate)}</time>
    </Link>)}
  </section>;
}

function ProfileChecks() {
  const filters = { profile: "incomplete" };
  const { data, error } = useList("employees", { filters, limit: 2 });
  return <section>
    <Link className="lc-group" href={cueHref({ page: "employees", caption: "Incomplete profiles", filters })}>
      Incomplete profiles <span>{data?.total ?? "…"} →</span>
    </Link>
    {error && <p role="alert">Unable to load employee profiles.</p>}
    {!error && data?.total === 0 && <p>All profiles have names, departments, job titles and employment dates.</p>}
    {data?.rows.map(row => <Link className="lc-task" key={row.id} href={"/p/employee/" + row.id}>
      <span><strong>{String(row.fullName || row.no)}</strong>
        <small>Missing {["firstName", "lastName", "jobTitle", "departmentCode", "employmentDate"]
          .filter(k => !row[k]).map(k => fieldOf(tables.employees, k).caption.toLowerCase()).join(", ")}</small></span>
      <span>Review →</span>
    </Link>)}
  </section>;
}

function InventoryAlerts() {
  const user=useUser();
  const {data,error}=useQuery({queryKey:["stock-cues",user.tenantId,user.id],
    queryFn:()=>request<{low:number;expiry:number;pending:number}>("/api/inventory?cues=1")});
  return <section>
    <Link className="lc-group" href="/p/inventory">Inventory</Link>
    {error ? <p>Inventory totals unavailable.</p> : <>
      <Link className="lc-task" href="/p/inventory?view=reports">At or below reorder <strong>{data?.low??"…"}</strong></Link>
      <Link className="lc-task" href="/p/inventory?view=lots&filter=expiry">Expired or due in 30 days <strong>{data?.expiry??"…"}</strong></Link>
      <Link className="lc-task" href="/p/inventory?view=journals&filter=Pending">Pending stock journals <strong>{data?.pending??"…"}</strong></Link>
    </>}
  </section>;
}

function TimeQueue(){
  const user=useUser();
  const {data}=useQuery({queryKey:["time","queue",user.tenantId,user.id,user.moduleRevision],queryFn:()=>request<Record<string,number>>("/api/time?queue"),refetchInterval:60000});
  return <>{Object.entries(data??{}).map(([tab,count])=>
    <Link key={tab} className="lc-task" href={"/p/"+(tab==="Requests"?"leave":tab==="Corrections"?"attendance":"roster")+"?review="+tab}>
      {tab==="Requests"?"Leave requests":tab==="Corrections"?"Attendance corrections":tab} awaiting review <strong>{count}</strong>
    </Link>)}</>;
}

function PayQueue(){
  const user=useUser();
  const {data}=useQuery({queryKey:["payroll",user.tenantId,user.id,user.moduleRevision,"queue"],queryFn:()=>request<{count:number;status:string}>("/api/payroll?view=queue")});
  if(!data?.count)return null;
  return <Link className="lc-task" href={"/p/payroll?status="+encodeURIComponent(data.status)}>
    {data.status==="Approved"?"Payroll ready to post":"Payroll awaiting approval"} <strong>{data.count}</strong>
  </Link>;
}

export function RoleCenter() {
  const s = useStyles();
  const user = useUser();
  const role = useRole();
  const time=user.modules.some(m=>["attendance","leave","roster"].includes(m))&&(user.employeeNo||["admin","hr"].includes(user.role));
  const firstName = user.fullName.split(" ")[0];
  return (
    <div className={s.root}>
      <Text as="h1" className={s.headline}>
        {greeting()}, {firstName}
      </Text>
      <Text className={s.sub}>
        {role.caption} ·{" "}
        {new Date().toLocaleDateString("en-GB", { timeZone: "Africa/Kampala", weekday: "long", day: "numeric", month: "long", year: "numeric" })}
      </Text>
      {role.actions.length > 0 && (
        <div className={s.actions}>
          {role.actions.map((a) => (
            <Link key={a.caption} href={a.newRecord ? `/p/${a.page}/new` : `/p/${a.page}`} className={s.action}>
              {a.newRecord ? <Add16Regular /> : <ArrowRight16Regular />}
              {a.caption}
            </Link>
          ))}
        </div>
      )}
      <div className="lc-dashboard"><div>
      {role.cues.map((g) => {
        const visible = g.items.filter((c) => accessTo(user.role, tables[pages[c.page].table].id));
        if (!visible.length) return null;
        return (
          <section key={g.group} className={s.group}>
            <Text as="h2" className={s.groupTitle}>
              {g.group}
            </Text>
            <div className={s.tiles}>
              {visible.map((c) => (
                <Cue key={c.caption} cue={c} />
              ))}
            </div>
          </section>
        );
      })}
      </div>
      {!user.modules.length && <p>No optional modules are active. {user.role === "admin" ? "Use Manage modules to get started." : "Contact your organisation administrator for access."}</p>}
      {(time || payrollAccess(user) || canSeeStock(user) || user.modules.includes("tasks") || user.modules.includes("contracts") || (user.modules.includes("people") && ["admin","hr"].includes(user.role))) && <aside className="lc-attention">
        <h2>Needs attention</h2>
        {time&&<TimeQueue/>}
        {["prepare","approve"].includes(payrollAccess(user))&&<PayQueue/>}
        {canSeeStock(user) && <InventoryAlerts />}
        {user.modules.includes("tasks") && <Link className="lc-group" href="/p/tasks?view=Review">Requests to approve</Link>}
        {user.modules.includes("contracts") && <><Deadlines overdue /><Deadlines overdue={false} /></>}
        {user.modules.includes("people") && (user.role === "admin" || user.role === "hr") && <ProfileChecks />}
      </aside>}
      </div>
    </div>
  );
}
