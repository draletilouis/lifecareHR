"use client";
import { visibleField } from "@/shared/modules";
import { useEffect, useRef, useState } from "react";
import { usePanes } from "./usePanes";
import { canLeaveCard, useCardGuard } from "./cardGuard";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  tokens,
  Toast,
  ToastTitle,
  useToastController,
} from "@fluentui/react-components";
import {
  Add20Regular,
  ArrowLeft20Regular,
  Delete20Regular,
  History20Regular,
  PanelRight20Regular,
  CheckmarkCircle16Regular,
  ErrorCircle16Regular,
} from "@fluentui/react-icons";
import {
  accessTo,
  actionAvailable,
  canRunAction,
  isUnlocked,
  relationFor,
  type ActionDef,
  canDelete,
  canInsert,
  canWrite,
  fieldOf,
  fieldVisible,
  fieldWritable,
  isEditable,
  isManualKey,
  isOwnRecord,
  tables,
  type CardPageDef,
} from "@/shared/meta";
import { SetPasswordDialog } from "./PasswordDialogs";
import { Key20Regular, Play20Regular, ArrowRepeatAll20Regular, DismissCircle20Regular, LockClosed16Regular } from "@fluentui/react-icons";
import { displayValue } from "@/shared/validate";
import { useAction, useDelete, useInsert, useList, useModify, useRecord } from "@/lib/api";
import { TOASTER_ID } from "@/app/providers";
import { ActionBar } from "./ActionBar";
import { FactBoxPane } from "./FactBoxes";
import { FieldControl } from "./FieldControl";
import { useUser } from "./AppShell";

const useStyles = makeStyles({
  root: { display: "flex", height: "100%", minHeight: 0 },
  content: { flexGrow: 1, minWidth: 0, overflowY: "auto", backgroundColor: tokens.colorNeutralBackground1 },
  head: { padding: "12px 24px 8px", borderBottom: `1px solid ${tokens.colorNeutralStroke2}`, position: "sticky", top: 0, backgroundColor: tokens.colorNeutralBackground1, zIndex: 2 },
  crumb: { display: "flex", alignItems: "center", gap: "8px", color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  titleRow: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "16px", margin: "2px 0 6px" },
  title: { fontSize: tokens.fontSizeBase600, fontWeight: tokens.fontWeightSemibold },
  status: { display: "flex", alignItems: "center", gap: "4px", marginLeft: "auto", fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  body: { padding: "8px 24px 32px", maxWidth: "1100px" },
  tabHead: { display: "flex", minWidth: 0, alignItems: "baseline", gap: "16px", width: "100%" },
  tabTitle: { fontWeight: tokens.fontWeightSemibold, flexShrink: 0, maxWidth: "100%" },
  preview: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(380px, 100%), 1fr))", gap: "12px 40px", padding: "8px 0 16px" },
  center: { padding: "48px", textAlign: "center" },
});

type SaveState = "idle" | "saving" | "saved" | "error";

// After a new record is created the card reopens on its real address; this carries focus to the next field.
let focusAfterCreate: string | undefined;

export function CardPage({ page, id, presets = {} }: { page: CardPageDef; id: string; presets?: Record<string, string> }) {
  const s = useStyles();
  const user = useUser();
  const router = useRouter();
  const table = tables[page.table];
  const isNew = id === "new";
  const mayInsert = canInsert(user.role, table);
  const mayDelete = canDelete(user.role, table);
  // A new record's No. is typed when its series is numbered manually, otherwise assigned automatically.
  const series = useList("noSeries", { filters: { code: table.noSeries ?? "" }, limit: 10 }, isNew && !!table.noSeries && mayInsert);
  const manualNumbering = isNew && series.data?.rows.find((r) => r.code === table.noSeries)?.numbering === "manual";
  const { data: row, error, isLoading } = useRecord(table.id, isNew ? undefined : id);
  const own = isOwnRecord(user, table, row);
  // Collect all mandatory fields locally before assigning a number or writing history.
  const editableOrder = page.groups.flatMap((g) => g.fields).filter((n) => isEditable(table, fieldOf(table, n)));
  // Fields given in advance (presets) are fixed; a lookup that depends on one, like Party No. on Contract with, is then needed instead.
  const neededToCreate = (name: string) => !(name in presets) && (fieldOf(table, name).required || (fieldOf(table, name).relationSwitch?.field ?? "") in presets);
  const required = [...(manualNumbering ? [table.keyField] : []), ...editableOrder.filter(neededToCreate)];
  const createField = required[0];
  const [passwordOpen, setPasswordOpen] = useState(false);
  const modify = useModify(table.id, id);
  const insert = useInsert(table.id);
  const del = useDelete(table.id);
  const runAction = useAction(table.id, id);
  const [actionOpen, setActionOpen] = useState<ActionDef | undefined>();
  const [shownAction, setShownAction] = useState<ActionDef | undefined>();
  if (actionOpen && actionOpen !== shownAction) setShownAction(actionOpen);
  const [actionParams, setActionParams] = useState<Record<string, unknown>>({});
  const [actionError, setActionError] = useState<string | undefined>();
  const [newValues, setNewValues] = useState<Record<string, unknown>>(presets);
  const [focusField] = useState(() => focusAfterCreate);
  useEffect(() => {
    focusAfterCreate = undefined;
  }, []);
  const [save, setSave] = useState<SaveState>("idle");
  const [openTabs, setOpenTabs] = useState<string[]>(page.groups.map((g) => g.caption));
  const { compact, showFactBox, setShowFactBox } = usePanes();
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [serverIssue, setServerIssue] = useState<{ field: string; message: string }>();
  function showServerIssue(next?: { field: string; message: string }) {
    setServerIssue(next);
    const field = next?.field ?? serverIssue?.field;
    if (!field) return;
    setIssues((previous) => {
      const copy = { ...previous };
      if (next) copy[field] = next.message;
      else delete copy[field];
      return copy;
    });
  }
  const issueCount = Object.keys(issues).length;
  const incomplete = isNew && !insert.isSuccess && Object.entries(newValues).some(([name, v]) => v && !(name in presets));
  useCardGuard(issueCount > 0 || incomplete || save === "saving");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { dispatchToast } = useToastController(TOASTER_ID);
  const pending = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "n" || e.key === "N") && mayInsert && !isNew && canLeaveCard()) {
        e.preventDefault();
        router.push(`/p/${page.id}/new`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, page.id, mayInsert, isNew]);

  async function track<T>(p: Promise<T>) {
    pending.current++;
    setSave("saving");
    try {
      const r = await p;
      pending.current--;
      if (pending.current === 0) setSave("saved");
      return r;
    } catch (e) {
      pending.current--;
      setSave("error");
      throw e;
    }
  }

  async function saveField(field: string, value: unknown) {
    if (!isNew) {
      await track(modify.mutateAsync({ field, value }));
      return;
    }
    const values = { ...newValues, [field]: value };
    setNewValues(values);
    if (serverIssue?.field === field) showServerIssue(undefined);
    if (required.some((name) => !values[name]) || pending.current || insert.isSuccess) return;
    let created: Awaited<ReturnType<typeof insert.mutateAsync>>;
    try {
      created = await track(insert.mutateAsync(values));
    } catch (e) {
      // A problem with another field (e.g. a No. already in use) belongs under that field, not this one.
      const target = (e as { field?: string }).field;
      if (target && target !== field && page.groups.some((g) => g.fields.includes(target))) {
        showServerIssue({ field: target, message: (e as Error).message });
        return;
      }
      throw e;
    }
    focusAfterCreate = editableOrder[editableOrder.indexOf(field) + 1];
    router.replace(`/p/${page.id}/${created.id}`);
  }

  async function doDelete() {
    if (!row) return;
    try {
      await del.mutateAsync(row.id);
      dispatchToast(
        <Toast>
          <ToastTitle>{`${table.caption} ${String(row[table.keyField])} was deleted.`}</ToastTitle>
        </Toast>,
        { intent: "success" },
      );
      router.push(`/p/${page.listPage}`);
    } catch (e) {
      dispatchToast(
        <Toast>
          <ToastTitle>{(e as Error).message}</ToastTitle>
        </Toast>,
        { intent: "error" },
      );
      setConfirmDelete(false);
    }
  }

  async function doAction() {
    if (!actionOpen) return;
    try {
      setActionError(undefined);
      const r = await runAction.mutateAsync({ action: actionOpen.id, params: actionParams });
      setActionOpen(undefined);
      dispatchToast(
        <Toast>
          <ToastTitle>{r.message ?? `${actionOpen.caption} done.`}</ToastTitle>
        </Toast>,
        { intent: "success" },
      );
      if (r.openId) router.push(`/p/${page.id}/${r.openId}`);
    } catch (e) {
      setActionError((e as Error).message);
    }
  }

  if (!isNew && isLoading) {
    return (
      <div className={s.center}>
        <Spinner label="Opening…" />
      </div>
    );
  }
  if (!isNew && (error || !row)) {
    return (
      <div className={s.body}>
        <MessageBar intent="warning">
          <MessageBarBody>{(error as Error)?.message ?? "The record could not be opened."}</MessageBarBody>
        </MessageBar>
        <p>
          <Link href={`/p/${page.listPage}`}>Back to the list</Link>
        </p>
      </div>
    );
  }

  const record = isNew ? newValues : row!;
  const key = record[table.keyField];
  const desc = table.descriptionField ? record[table.descriptionField] : undefined;
  const title = isNew ? `New ${table.caption.toLowerCase()}` : [key, desc].filter(Boolean).map(String).join(" · ");
  const visibleGroups = page.groups
    .map((g) => ({ caption: g.caption, fields: g.fields.map((n) => fieldOf(table, n)).filter((f) => visibleField(user, table.id, f.name) && fieldVisible(user.role, table, f, own)) }))
    .filter((g) => g.fields.length);
  const anyWritable = visibleGroups.some((g) => g.fields.some((f) => fieldWritable(user.role, table, f, own, isNew ? undefined : row)));
  const locked = !isNew && !isUnlocked(table, row);
  const actionIcons: Record<string, React.ReactElement> = {
    activate: <Play20Regular />,
    renew: <ArrowRepeatAll20Regular />,
    terminate: <DismissCircle20Regular />,
  };
  const processActions = (table.actions ?? []).map((a) => ({
    key: a.id,
    caption: a.caption,
    icon: actionIcons[a.id],
    onClick: () => {
      setActionParams({});
      setActionError(undefined);
      setActionOpen(a);
    },
    disabled: issueCount > 0 || save === "saving",
    hidden: isNew || !canRunAction(user.role, table, a) || !actionAvailable(a, row),
  }));

  return (
    <div className={`${s.root} lc-page lc-card`}>
      <section className={s.content} inert={compact && showFactBox}>
        <div className={s.head}>
          <div className={s.crumb}>
            <Button
              as="a"
              href={`/p/${page.listPage}`}
              appearance="subtle"
              size="small"
              icon={<ArrowLeft20Regular />}
              aria-label="Back"
              onClick={(e) => {
                e.preventDefault();
                if (window.history.length > 1) router.back();
                else router.push(`/p/${page.listPage}`);
              }}
            />
            <span>{page.caption}</span>
          </div>
          <div className={s.titleRow}>
            <Text as="h1" className={s.title}>
              {title}
            </Text>
            <span className={s.status} aria-live="polite">
              {issueCount ? <span className="lc-unsaved">{Object.values(issues).every(v => v === "Editing") ? "Editing…" : "Not saved · Check highlighted fields"}</span>
                : incomplete && save === "idle" ? "Not created yet" : null}
              {!issueCount && save === "saving" && (
                <>
                  <Spinner size="extra-tiny" /> Saving…
                </>
              )}
              {!issueCount && !locked && save === "saved" && (
                <>
                  <CheckmarkCircle16Regular /> Saved
                </>
              )}
              {!issueCount && save === "error" && (
                <>
                  <ErrorCircle16Regular color={tokens.colorPaletteRedForeground1} /> Not saved
                </>
              )}
              {(save === "idle" || locked) && !anyWritable && (locked ? (
                <>
                  <LockClosed16Regular /> {displayValue(fieldOf(table, table.lock!.field), row?.[table.lock!.field])}, locked
                </>
              ) : (
                "Read only"
              ))}
            </span>
          </div>
          <ActionBar
            label={`${page.caption} actions`}
            groups={[
              [
                { key: "new", primary: true, caption: "New", icon: <Add20Regular />, onClick: () => canLeaveCard() && router.push(`/p/${page.id}/new`), hidden: !mayInsert || isNew, shortcut: "Alt+N" },
                { key: "delete", caption: "Delete", icon: <Delete20Regular />, onClick: () => setConfirmDelete(true), hidden: !mayDelete || isNew || locked },
              ],
              processActions,
              [
                {
                  key: "password",
                  caption: "Set password",
                  icon: <Key20Regular />,
                  onClick: () => setPasswordOpen(true),
                  hidden: isNew || table.id !== "users" || !canWrite(user.role, table),
                },
              ],
              [
                {
                  key: "changes", menu: "Related",
                  caption: "Change log",
                  icon: <History20Regular />,
                  onClick: () => canLeaveCard() && router.push(`/p/change-log?${new URLSearchParams({ "f.tableId": table.id, "f.recordId": id })}`),
                  hidden: isNew || !accessTo(user.role, "changeLog"),
                },
                { key: "expand", caption: "Expand all", menu: "More", hidden: visibleGroups.length < 2,
                  onClick: () => setOpenTabs(visibleGroups.map(g => g.caption)) },
                { key: "collapse", caption: "Collapse all", menu: "More", hidden: visibleGroups.length < 2,
                  onClick: () => setOpenTabs([]) },
                { key: "factbox", caption: "Details", icon: <PanelRight20Regular />, pressed: showFactBox, onClick: () => setShowFactBox(!showFactBox), hidden: isNew || !page.factboxes?.length },
              ],
            ]}
          />
        </div>
        <div className={s.body}>
          {isNew && (
            <MessageBar intent="info" style={{ margin: "8px 0" }}>
              <MessageBarBody>
                {table.id === "contracts"
                  ? presets.partyType
                    ? `Choose the ${displayValue(fieldOf(table, "partyType"), presets.partyType).toLowerCase()} to create a draft and assign a contract number.`
                    : "Choose Employee or Vendor to create a draft and assign a contract number."
                  : `Enter ${listOf(required.map((name) => (name === table.keyField ? fieldOf(table, name).caption : fieldOf(table, name).caption.toLowerCase())))} to create this ${table.caption.toLowerCase()} automatically.`}
                {manualNumbering && table.id === "contracts" ? ` Type its ${fieldOf(table, table.keyField).caption} first.` : ""}
              </MessageBarBody>
            </MessageBar>
          )}
          {locked && canWrite(user.role, table) && (
            <MessageBar intent="info" style={{ margin: "8px 0" }}>
              <MessageBarBody>
                This {table.caption.toLowerCase()} is {displayValue(fieldOf(table, table.lock!.field), row?.[table.lock!.field]).toLowerCase()} and can no longer be edited.
                {(table.actions ?? []).some((a) => actionAvailable(a, row)) ? " Use the actions above to renew or end it." : ""}
              </MessageBarBody>
            </MessageBar>
          )}
          <Accordion multiple collapsible openItems={openTabs} onToggle={(_e, d) => setOpenTabs(d.openItems as string[])}>
            {visibleGroups.map((g) => {
              const fields = g.fields;
              const isOpen = openTabs.includes(g.caption);
              const preview = fields
                .slice(0, 3)
                .map((f) => displayValue(f, record[f.name]))
                .filter(Boolean)
                .join(" · ");
              return (
                <AccordionItem key={g.caption} value={g.caption}>
                  <AccordionHeader expandIconPosition="start" size="large">
                    <span className={s.tabHead}>
                      <span className={s.tabTitle}>{g.caption}</span>
                      {!isOpen && <span className={s.preview}>{preview}</span>}
                    </span>
                  </AccordionHeader>
                  <AccordionPanel>
                    <div className={s.grid}>
                      {fields.map((f) => {
                        // A new record takes its required fields until it exists.
                        // Its No. is typed when the series is numbered manually, and assigned otherwise.
                        const manualKey = manualNumbering && mayInsert && isManualKey(table, f);
                        const editable = manualKey
                          ? !insert.isPending
                          : fieldWritable(user.role, table, f, own, isNew ? undefined : row) && (!isNew || (required.includes(f.name) && !insert.isPending));
                        return (
                          <FieldControl
                            key={`${id}-${f.name}`}
                            f={manualKey ? { ...f, required: true } : f}
                            relation={relationFor(f, record)}
                            value={record[f.name]}
                            editable={editable}
                            placeholder={isNew && !manualKey && isManualKey(table, f) ? "Assigned automatically" : undefined}
                            issue={serverIssue?.field === f.name ? serverIssue.message : undefined}
                            autoFocus={isNew ? f.name === createField : f.name === focusField}
                            onIssue={(message) => {
                              if (isNew && message && message !== "Editing") {
                                setNewValues(previous => ({ ...previous, [f.name]: "" }));
                              }
                              setIssues(previous => {
                                const next = { ...previous };
                                if (message) next[f.name] = message;
                                else delete next[f.name];
                                return next;
                              });
                            }}
                            onSave={(v) => saveField(f.name, v)}
                          />
                        );
                      })}
                    </div>
                  </AccordionPanel>
                </AccordionItem>
              );
            })}
          </Accordion>
        </div>
      </section>
      {!isNew && showFactBox && page.factboxes?.length ? (
        <FactBoxPane table={table} row={row} kinds={page.factboxes} onClose={() => setShowFactBox(false)} />
      ) : null}
      {table.id === "users" && row && (
        <SetPasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} userId={row.id} userLabel={String(row.email)} />
      )}
      <Dialog open={!!actionOpen} onOpenChange={(_e, d) => !d.open && setActionOpen(undefined)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {shownAction?.caption} {table.caption.toLowerCase()} {String(key ?? "")}?
            </DialogTitle>
            <DialogContent>
              <p style={{ marginTop: 0 }}>{shownAction?.description}</p>
              {shownAction?.params?.map((f, i) => (
                <FieldControl
                  key={f.name}
                  f={f}
                  value={actionParams[f.name] ?? ""}
                  editable
                  autoFocus={i === 0}
                  onSave={async (v) => setActionParams((p) => ({ ...p, [f.name]: v }))}
                />
              ))}
              {actionError && (
                <MessageBar intent="error" style={{ marginTop: "12px" }}>
                  <MessageBarBody>{actionError}</MessageBarBody>
                </MessageBar>
              )}
            </DialogContent>
            <DialogActions>
              <Button appearance="primary" onClick={doAction} disabled={runAction.isPending}>
                {runAction.isPending ? "Working…" : shownAction?.caption}
              </Button>
              <Button onClick={() => setActionOpen(undefined)}>Cancel</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
      <Dialog open={confirmDelete} onOpenChange={(_e, d) => setConfirmDelete(d.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Delete {table.caption.toLowerCase()}?</DialogTitle>
            <DialogContent>
              {table.caption} <b>{String(key ?? "")}</b> will be deleted. The deletion is recorded in the change log.
            </DialogContent>
            <DialogActions>
              <Button className="lc-destructive" appearance="primary" onClick={doDelete} disabled={del.isPending}>
                Delete
              </Button>
              <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}

/** "A, B and C" */
function listOf(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
