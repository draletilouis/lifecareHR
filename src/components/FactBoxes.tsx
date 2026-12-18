"use client";
import Link from "next/link";
import { Button, makeStyles, Text, tokens } from "@fluentui/react-components";
import { PanelRightContract20Regular } from "@fluentui/react-icons";
import { accessTo, fieldOf, tables, type FactBoxKind, type TableDef } from "@/shared/meta";
import { displayValue } from "@/shared/validate";
import { useList, type Row } from "@/lib/api";
import { useUser } from "./AppShell";

const useStyles = makeStyles({
  pane: {
    width: "300px",
    flexShrink: 0,
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    overflowY: "auto",
    padding: "12px 16px",
  },
  paneHead: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" },
  box: { padding: "10px 0", borderBottom: `1px solid ${tokens.colorNeutralStroke3}` },
  title: { fontWeight: tokens.fontWeightSemibold, display: "block", marginBottom: "8px" },
  row: { display: "flex", justifyContent: "space-between", gap: "8px", padding: "2px 0", fontSize: tokens.fontSizeBase200 },
  label: { color: tokens.colorNeutralForeground3 },
  entry: { fontSize: tokens.fontSizeBase200, padding: "4px 0", borderBottom: `1px dashed ${tokens.colorNeutralStroke3}` },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  link: { color: tokens.colorBrandForeground1, fontSize: tokens.fontSizeBase200 },
});

function RecordDetails({ table, row }: { table: TableDef; row: Row }) {
  const s = useStyles();
  const fields = ["createdAt", "updatedAt"].filter((n) => table.fields.some((f) => f.name === n));
  return (
    <div className={s.box}>
      <Text className={s.title}>Record details</Text>
      {fields.map((n) => {
        const f = fieldOf(table, n);
        return (
          <div key={n} className={s.row}>
            <span className={s.label}>{f.caption}</span>
            <span>{displayValue(f, row[n])}</span>
          </div>
        );
      })}
    </div>
  );
}

function ChangeLog({ table, row }: { table: TableDef; row: Row }) {
  const s = useStyles();
  const filters = { tableId: table.id, recordId: row.id };
  const { data } = useList("changeLog", { filters, sort: "createdAt", dir: "desc", limit: 5 });
  const created = fieldOf(tables.changeLog, "createdAt");
  const qs = new URLSearchParams({ "f.tableId": table.id, "f.recordId": row.id });
  return (
    <div className={s.box}>
      <Text className={s.title}>Recent changes</Text>
      {!data && <Text className={s.muted}>Loading…</Text>}
      {data?.rows.length === 0 && <Text className={s.muted}>No changes recorded yet.</Text>}
      {data?.rows.map((e) => (
        <div key={e.id} className={s.entry}>
          <div>
            {e.type === "Modify" ? (
              <>
                <b>{String(e.field)}</b>: {String(e.oldValue) || "(blank)"} → {String(e.newValue) || "(blank)"}
              </>
            ) : (
              <b>{e.type === "Insert" ? "Created" : String(e.type)}</b>
            )}
          </div>
          <div className={s.muted}>
            {String(e.userName)} · {displayValue(created, e.createdAt)}
          </div>
        </div>
      ))}
      {data && data.total > 5 && (
        <Link className={s.link} href={`/p/change-log?${qs}`}>
          Show all {data.total} changes
        </Link>
      )}
    </div>
  );
}

function EmploymentHistory({ row }: { row: Row }) {
  const s = useStyles();
  const no = String(row.no ?? "");
  const { data } = useList("employmentHistory", { filters: { employeeNo: no }, sort: "createdAt", dir: "desc", limit: 6 }, !!no);
  const date = fieldOf(tables.employmentHistory, "effectiveDate");
  return (
    <div className={s.box}>
      <Text className={s.title}>Employment history</Text>
      {!data && <Text className={s.muted}>Loading…</Text>}
      {data?.rows.length === 0 && <Text className={s.muted}>No history yet.</Text>}
      {data?.rows.map((e) => (
        <div key={e.id} className={s.entry}>
          <div>
            <b>{String(e.type)}</b>
            {e.oldValue ? `: ${String(e.oldValue)} → ${String(e.newValue)}` : e.newValue ? `: ${String(e.newValue)}` : ""}
          </div>
          <div className={s.muted}>
            {displayValue(date, e.effectiveDate)} · {String(e.userName)}
          </div>
        </div>
      ))}
      {data && data.total > 6 && (
        <Link className={s.link} href={`/p/employment-history?${new URLSearchParams({ "f.employeeNo": no })}`}>
          Show all {data.total} entries
        </Link>
      )}
    </div>
  );
}

/** The FactBox pane to the right of a list or card, showing facts about the current record. */
export function FactBoxPane({
  table,
  row,
  kinds,
  onClose,
}: {
  table: TableDef;
  row: Row | undefined;
  kinds: FactBoxKind[];
  onClose: () => void;
}) {
  const s = useStyles();
  const user = useUser();
  const visible = kinds.filter((k) => (k === "changeLog" ? accessTo(user.role, "changeLog") : k === "employmentHistory" ? accessTo(user.role, "employmentHistory") : true));
  return (
    <aside className={s.pane} aria-label="FactBox pane">
      <div className={s.paneHead}>
        <Text weight="semibold" size={400}>
          Details
        </Text>
        <Button appearance="subtle" size="small" icon={<PanelRightContract20Regular />} aria-label="Hide FactBox pane" onClick={onClose} />
      </div>
      {!row && <Text className={s.muted}>Select a line to see its details.</Text>}
      {row &&
        visible.map((k) =>
          k === "recordDetails" ? (
            <RecordDetails key={k} table={table} row={row} />
          ) : k === "employmentHistory" ? (
            <EmploymentHistory key={k} row={row} />
          ) : (
            <ChangeLog key={k} table={table} row={row} />
          ),
        )}
    </aside>
  );
}
