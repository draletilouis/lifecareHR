"use client";
import { useEffect, useRef, useState } from "react";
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
  isOwnRecord,
  tables,
  type CardPageDef,
} from "@/shared/meta";
import { SetPasswordDialog } from "./PasswordDialogs";
import { Key20Regular, Play20Regular, ArrowRepeatAll20Regular, DismissCircle20Regular, LockClosed16Regular } from "@fluentui/react-icons";
import { displayValue } from "@/shared/validate";
import { useAction, useDelete, useInsert, useModify, useRecord } from "@/lib/api";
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
  titleRow: { display: "flex", alignItems: "center", gap: "16px", margin: "2px 0 6px" },
  title: { fontSize: tokens.fontSizeBase600, fontWeight: tokens.fontWeightSemibold },
  status: { display: "flex", alignItems: "center", gap: "4px", marginLeft: "auto", fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  body: { padding: "8px 24px 32px", maxWidth: "1100px" },
  tabHead: { display: "flex", alignItems: "baseline", gap: "16px", width: "100%" },
  tabTitle: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase400 },
  preview: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(380px, 1fr))", gap: "12px 40px", padding: "8px 0 16px" },
  center: { padding: "48px", textAlign: "center" },
});

type SaveState = "idle" | "saving" | "saved" | "error";

// After a new record is created the card reopens on its real address; this carries focus to the next field.
let focusAfterCreate: string | undefined;

export function CardPage({ page, id }: { page: CardPageDef; id: string }) {
  const s = useStyles();
  const user = useUser();
  const router = useRouter();
  const table = tables[page.table];
  const isNew = id === "new";
  const mayInsert = canInsert(user.role, table);
  const mayDelete = canDelete(user.role, table);
  const { data: row, error, isLoading } = useRecord(table.id, isNew ? undefined : id);
  const own = isOwnRecord(user, table, row);
  // The field whose value creates a new record: the key, or (for numbered tables) the first editable field.
  const editableOrder = page.groups.flatMap((g) => g.fields).filter((n) => isEditable(table, fieldOf(table, n)));
  const createField = isEditable(table, fieldOf(table, table.keyField)) ? table.keyField : editableOrder[0];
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
  const [newValues, setNewValues] = useState<Record<string, unknown>>({});
  const [focusField] = useState(() => focusAfterCreate);
  useEffect(() => {
    focusAfterCreate = undefined;
  }, []);
  const [save, setSave] = useState<SaveState>("idle");
  const [openTabs, setOpenTabs] = useState<string[]>(page.groups.map((g) => g.caption));
  const [showFactBox, setShowFactBox] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { dispatchToast } = useToastController(TOASTER_ID);
  const pending = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "n" || e.key === "N") && mayInsert) {
        e.preventDefault();
        router.push(`/p/${page.id}/new`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, page.id, mayInsert]);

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
    // New record: it is created as soon as its key (or, for numbered tables, its first field) has a value, like Business Central.
    const values = { ...newValues, [field]: value };
    setNewValues(values);
    if (field !== createField || !value) return;
    const created = await track(insert.mutateAsync(values));
    focusAfterCreate = editableOrder[editableOrder.indexOf(createField) + 1];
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
  const title = isNew && !key ? `New ${table.caption.toLowerCase()}` : [key, desc].filter(Boolean).map(String).join(" · ");
  const visibleGroups = page.groups
    .map((g) => ({ caption: g.caption, fields: g.fields.map((n) => fieldOf(table, n)).filter((f) => fieldVisible(user.role, table, f, own)) }))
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
    hidden: isNew || !canRunAction(user.role, table, a) || !actionAvailable(a, row),
  }));

  return (
    <div className={s.root}>
      <section className={s.content}>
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
              {save === "saving" && (
                <>
                  <Spinner size="extra-tiny" /> Saving…
                </>
              )}
              {save === "saved" && (
                <>
                  <CheckmarkCircle16Regular /> Saved
                </>
              )}
              {save === "error" && (
                <>
                  <ErrorCircle16Regular color={tokens.colorPaletteRedForeground1} /> Not saved
                </>
              )}
              {save === "idle" && !anyWritable && (locked ? (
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
                { key: "new", caption: "New", icon: <Add20Regular />, onClick: () => router.push(`/p/${page.id}/new`), hidden: !mayInsert || isNew, shortcut: "Alt+N" },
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
                  key: "changes",
                  caption: "Change log",
                  icon: <History20Regular />,
                  onClick: () => router.push(`/p/change-log?${new URLSearchParams({ "f.tableId": table.id, "f.recordId": id })}`),
                  hidden: isNew || !accessTo(user.role, "changeLog"),
                },
                { key: "factbox", caption: "Details", icon: <PanelRight20Regular />, onClick: () => setShowFactBox(true), hidden: isNew || showFactBox || !page.factboxes?.length },
              ],
            ]}
          />
        </div>
        <div className={s.body}>
          {isNew && (
            <MessageBar intent="info" style={{ margin: "8px 0" }}>
              <MessageBarBody>
                {createField === table.keyField
                  ? `Enter the ${fieldOf(table, createField).caption.toLowerCase()} first. The ${table.caption.toLowerCase()} is created as soon as it has one.`
                  : `Enter the ${fieldOf(table, createField).caption.toLowerCase()} first. The ${table.caption.toLowerCase()} is created, and gets its ${fieldOf(table, table.keyField).caption}, as soon as it has one.`}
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
                        // A new record takes only its creating field until it exists.
                        const editable = fieldWritable(user.role, table, f, own, isNew ? undefined : row) && (!isNew || f.name === createField);
                        return (
                          <FieldControl
                            key={`${id}-${f.name}`}
                            f={f}
                            relation={relationFor(f, record)}
                            value={record[f.name]}
                            editable={editable}
                            placeholder={isNew && f.name === table.keyField && table.noSeries ? "Assigned automatically" : undefined}
                            autoFocus={isNew ? f.name === createField : f.name === focusField}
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
              <Button appearance="primary" onClick={doDelete} disabled={del.isPending}>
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
