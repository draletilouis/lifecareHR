"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { Button, makeStyles, Text, tokens } from "@fluentui/react-components";
import { PanelRightContract20Regular, Attach16Regular, Delete16Regular, ArrowDownload16Regular } from "@fluentui/react-icons";
import { accessTo, attachmentsVisible, canWrite, fieldOf, isOwnRecord, tables, type FactBoxKind, type TableDef } from "@/shared/meta";
import { displayValue } from "@/shared/validate";
import { useAttachmentChanges, useAttachments, useList, type Row } from "@/lib/api";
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
  box: { padding: "16px 0", overflowWrap: "anywhere", borderBottom: `1px solid ${tokens.colorNeutralStroke3}` },
  title: { fontWeight: tokens.fontWeightSemibold, display: "block", marginBottom: "8px" },
  row: { display: "flex", overflowWrap:"anywhere", justifyContent: "space-between", gap: "8px", padding: "4px 0", fontSize: tokens.fontSizeBase300 },
  label: { color: tokens.colorNeutralForeground3, flexShrink: 0 },
  entry: { fontSize: tokens.fontSizeBase200, padding: "4px 0", borderBottom: `1px dashed ${tokens.colorNeutralStroke3}` },
  muted: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  link: { color: tokens.colorBrandForeground1, fontSize: tokens.fontSizeBase200 },
  fileRow: { display: "flex", alignItems: "center", gap: "4px", fontSize: tokens.fontSizeBase200, padding: "3px 0", borderBottom: `1px dashed ${tokens.colorNeutralStroke3}` },
  fileName: { flexGrow: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: tokens.colorBrandForeground1 },
  error: { color: tokens.colorPaletteRedForeground1, fontSize: tokens.fontSizeBase200, display: "block", marginTop: "4px" },
  badge: { fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3 },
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

function EmployeeDetails({ row }: { row: Row }) {
  const s = useStyles();
  const user = useUser();
  const email = String(row.workEmail ?? "");
  const phone = String(row.workPhone ?? "");
  return <>
    <div className={s.box}>
      <Text size={500} className={s.title}>{String(row.fullName || row.no)}</Text>
      {String(row.no)}
    </div>
    <div className={s.box}>
      <Text className={s.title}>Employment history</Text>
      <div className={s.row}><span className={s.label}>Job title</span><span>{String(row.jobTitle || "—")}</span></div>
      <div className={s.row}><span className={s.label}>Department</span><span>{String(row.departmentCode || "—")}</span></div>
      {accessTo(user.role, "employmentHistory") && <Link className={s.link} href={"/p/employment-history?" + new URLSearchParams({"f.employeeNo": String(row.no)})}>View history</Link>}
    </div>
    {(email || phone) && <div className={s.box}>
      <Text className={s.title}>Contact</Text>
      {email && <div className={s.row}><span className={s.label}>Work email</span><a href={"mailto:" + email}>{email}</a></div>}
      {phone && <div className={s.row}><span className={s.label}>Work phone</span><a href={"tel:" + phone.replace(/\s/g, "")}>{phone}</a></div>}
    </div>}
  </>;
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

function fileSize(n: number) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Signed contracts, certificates and other documents kept with the record. */
export function Attachments({ table, row, editable }: { table: TableDef; row: Row; editable?: boolean }) {
  const s = useStyles();
  const user = useUser();
  const mayChange = editable ?? canWrite(user.role, table);
  const { data, error } = useAttachments(table.id, row.id);
  const { upload, remove } = useAttachmentChanges(table.id, row.id);
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const [confirmId, setConfirmId] = useState<string | undefined>();
  const created = fieldOf(tables.changeLog, "createdAt");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setProblem(undefined);
    if (file.size > 10 * 1024 * 1024) {
      setProblem("Files can be at most 10 MB.");
      return;
    }
    try {
      await upload.mutateAsync(file);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className={s.box}>
      <Text className={s.title}>Attachments{data?.length ? ` (${data.length})` : ""}</Text>
      {error && <Text className={s.muted}>{(error as Error).message}</Text>}
      {!data && !error && <Text className={s.muted}>Loading…</Text>}
      {data?.length === 0 && <Text className={s.muted}>No files attached.</Text>}
      {data?.map((a) => (
        <div key={a.id} className={s.fileRow}>
          <a className={s.fileName} href={`/api/attachments/${a.id}`} title={`${a.fileName} · ${fileSize(a.size)} · ${a.uploadedBy}, ${displayValue(created, a.createdAt)}`}>
            {a.fileName}
          </a>
          <span className={s.badge}>{fileSize(a.size)}</span>
          <Button as="a" href={`/api/attachments/${a.id}`} size="small" appearance="subtle" icon={<ArrowDownload16Regular />} aria-label={`Download ${a.fileName}`} />
          {mayChange &&
            (confirmId === a.id ? (
              <Button
                size="small"
                appearance="primary"
                disabled={remove.isPending}
                onClick={async () => {
                  try {
                    await remove.mutateAsync(a.id);
                  } catch (e) {
                    setProblem((e as Error).message);
                  }
                  setConfirmId(undefined);
                }}
              >
                Remove
              </Button>
            ) : (
              <Button size="small" appearance="subtle" icon={<Delete16Regular />} aria-label={`Remove ${a.fileName}`} onClick={() => setConfirmId(a.id)} />
            ))}
        </div>
      ))}
      {mayChange && (
        <>
          <input
            ref={input}
            type="file"
            hidden
            accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<Attach16Regular />}
            style={{ marginTop: "6px" }}
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
          >
            {upload.isPending ? "Uploading…" : "Attach file"}
          </Button>
          <Text className={s.muted} block>
            PDF, Word, JPEG or PNG, up to 10 MB.
          </Text>
        </>
      )}
      {problem && <Text className={s.error}>{problem}</Text>}
    </div>
  );
}

/** Contracts of the employee or vendor (on a contract: the party's other contracts). */
function PartyContracts({ table, row }: { table: TableDef; row: Row }) {
  const s = useStyles();
  const party =
    table.id === "employees"
      ? { partyType: "employee", partyNo: String(row.no ?? "") }
      : table.id === "vendors"
        ? { partyType: "vendor", partyNo: String(row.no ?? "") }
        : { partyType: String(row.partyType ?? ""), partyNo: String(row.partyNo ?? "") };
  const { data } = useList("contracts", { filters: party, sort: "startDate", dir: "desc", limit: 6 }, !!party.partyNo);
  const status = fieldOf(tables.contracts, "status");
  const type = fieldOf(tables.contracts, "contractType");
  const others = (data?.rows ?? []).filter((c) => c.id !== row.id);
  return (
    <div className={s.box}>
      <Text className={s.title}>{table.id === "contracts" ? "Other contracts" : "Contracts"}</Text>
      {!party.partyNo && <Text className={s.muted}>Choose who the contract is with.</Text>}
      {party.partyNo && !data && <Text className={s.muted}>Loading…</Text>}
      {data && others.length === 0 && <Text className={s.muted}>No {table.id === "contracts" ? "other " : ""}contracts.</Text>}
      {others.map((c) => (
        <div key={c.id} className={s.entry}>
          <div>
            <Link className={s.link} href={`/p/contract/${c.id}`}>
              {String(c.no)}
            </Link>{" "}
            {displayValue(type, c.contractType)} · <b>{displayValue(status, c.status)}</b>
          </div>
          <div className={s.muted}>{String(c.expiry ?? "")}</div>
        </div>
      ))}
      {data && data.total > 6 && (
        <Link className={s.link} href={`/p/contracts?${new URLSearchParams({ "f.partyType": party.partyType, "f.partyNo": party.partyNo })}`}>
          Show all {data.total} contracts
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
  list = false,
  onClose,
}: {
  table: TableDef;
  row: Row | undefined;
  kinds: FactBoxKind[];
  list?: boolean;
  onClose: () => void;
}) {
  const s = useStyles();
  const user = useUser();
  const own = isOwnRecord(user, table, row);
  const employeeList = list && table.id === "employees";
  const visible = kinds.filter((k) =>
    k === "changeLog"
      ? accessTo(user.role, "changeLog")
      : k === "employmentHistory"
        ? accessTo(user.role, "employmentHistory")
        : k === "partyContracts"
          ? user.modules.includes("contracts") && accessTo(user.role, "contracts")
          : k === "attachments"
            ? attachmentsVisible(user.role, table, own)
            : true,
  );
  return (
    <aside className={s.pane} aria-label="FactBox pane">
      <div className={s.paneHead}>
        <Text weight="semibold" size={400}>
          Details
        </Text>
        <Button appearance="subtle" size="small" icon={<PanelRightContract20Regular />} aria-label="Hide FactBox pane" onClick={onClose} />
      </div>
      {!row && <Text className={s.muted}>Select a line to see its details.</Text>}
      {row && employeeList && <EmployeeDetails row={row} />}
      {row &&
        visible.map((k) =>
          k === "recordDetails" ? (
            <RecordDetails key={k} table={table} row={row} />
          ) : k === "employmentHistory" ? (
            !employeeList && <EmploymentHistory key={k} row={row} />
          ) : k === "attachments" ? (
            <Attachments key={`${k}-${row.id}`} table={table} row={row} />
          ) : k === "partyContracts" ? (
            <PartyContracts key={k} table={table} row={row} />
          ) : (
            <ChangeLog key={k} table={table} row={row} />
          ),
        )}
    </aside>
  );
}
