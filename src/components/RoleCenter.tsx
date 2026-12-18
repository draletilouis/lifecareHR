"use client";
import Link from "next/link";
import { makeStyles, Skeleton, SkeletonItem, Text, tokens } from "@fluentui/react-components";
import { Add16Regular, ArrowRight16Regular } from "@fluentui/react-icons";
import { pages, accessTo, tables, type CueDef } from "@/shared/meta";
import { useList } from "@/lib/api";
import { useRole, useUser } from "./AppShell";

const useStyles = makeStyles({
  root: { padding: "24px 32px", maxWidth: "1200px" },
  headline: { fontSize: tokens.fontSizeHero700, fontWeight: tokens.fontWeightSemibold, lineHeight: tokens.lineHeightHero700 },
  sub: { color: tokens.colorNeutralForeground3, marginTop: "4px", display: "block" },
  actions: { display: "flex", flexWrap: "wrap", gap: "20px", margin: "20px 0 8px" },
  action: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    color: tokens.colorBrandForeground1,
    textDecorationLine: "none",
    fontWeight: tokens.fontWeightSemibold,
    ":hover": { textDecorationLine: "underline" },
  },
  group: { marginTop: "24px" },
  groupTitle: { fontSize: tokens.fontSizeBase400, fontWeight: tokens.fontWeightSemibold, marginBottom: "10px", display: "block" },
  tiles: { display: "flex", flexWrap: "wrap", gap: "12px" },
  tile: {
    width: "160px",
    height: "112px",
    padding: "12px 14px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    backgroundColor: tokens.colorBrandBackground,
    color: tokens.colorNeutralForegroundOnBrand,
    textDecorationLine: "none",
    borderRadius: tokens.borderRadiusMedium,
    boxShadow: tokens.shadow4,
    transitionProperty: "transform, box-shadow",
    transitionDuration: tokens.durationFast,
    ":hover": { transform: "translateY(-2px)", boxShadow: tokens.shadow8, backgroundColor: tokens.colorBrandBackgroundHover },
    ":focus-visible": { outline: `2px solid ${tokens.colorStrokeFocus2}`, outlineOffset: "2px" },
  },
  tileCaption: { fontSize: tokens.fontSizeBase300, lineHeight: tokens.lineHeightBase300 },
  tileValue: { fontSize: "32px", fontWeight: tokens.fontWeightSemibold, lineHeight: "36px" },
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
  const { data } = useList(page.table, { filters: cue.filters, limit: 0 });
  return (
    <Link href={cueHref(cue)} className={s.tile}>
      <span className={s.tileCaption}>{cue.caption}</span>
      {data ? (
        <span className={s.tileValue}>{data.total}</span>
      ) : (
        <Skeleton appearance="translucent" aria-label="Loading">
          <SkeletonItem style={{ width: "48px", height: "32px" }} />
        </Skeleton>
      )}
    </Link>
  );
}

export function RoleCenter() {
  const s = useStyles();
  const user = useUser();
  const role = useRole();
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
  );
}
