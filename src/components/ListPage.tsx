"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Dropdown,
  Input,
  makeStyles,
  mergeClasses,
  Option,
  SearchBox,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Tag,
  TagGroup,
  Text,
  tokens,
  useToastController,
  Toast,
  ToastTitle,
  Field,
} from "@fluentui/react-components";
import {
  Add20Regular,
  ArrowClockwise20Regular,
  Delete20Regular,
  Edit20Regular,
  Eye20Regular,
  Filter20Regular,
  PanelRight20Regular,
  ArrowDownload20Regular,
  Checkmark16Regular,
} from "@fluentui/react-icons";
import { canDelete, canInsert, canWrite, fieldOf, fieldVisible, isOwnRecord, permissionFor, tables, type FieldDef, type ListPageDef } from "@/shared/meta";
import { displayValue } from "@/shared/validate";
import { fetchList, useDelete, useList, type Row } from "@/lib/api";
import { TOASTER_ID } from "@/app/providers";
import { ActionBar } from "./ActionBar";
import { FactBoxPane } from "./FactBoxes";
import { useUser } from "./AppShell";

const PAGE_SIZE = 100;

const useStyles = makeStyles({
  root: { display: "flex", height: "100%", minHeight: 0 },
  filterPane: {
    width: "260px",
    flexShrink: 0,
    padding: "16px",
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    overflowY: "auto",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  content: { flexGrow: 1, minWidth: 0, display: "flex", flexDirection: "column", backgroundColor: tokens.colorNeutralBackground1 },
  head: { padding: "16px 24px 8px", borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  titleRow: { display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginBottom: "6px" },
  title: { fontSize: tokens.fontSizeBase600, fontWeight: tokens.fontWeightSemibold },
  search: { marginLeft: "auto", width: "260px" },
  chips: { padding: "6px 24px 0" },
  gridWrap: { flexGrow: 1, overflow: "auto", outline: "none", padding: "0 12px 12px" },
  headerCell: { fontWeight: tokens.fontWeightSemibold, backgroundColor: tokens.colorNeutralBackground1, position: "sticky", top: 0, zIndex: 1 },
  row: { cursor: "default", userSelect: "none" },
  selected: {
    backgroundColor: tokens.colorBrandBackground2,
    ":hover": { backgroundColor: tokens.colorBrandBackground2Hover },
  },
  keyLink: { color: tokens.colorBrandForeground1, textDecorationLine: "none", ":hover": { textDecorationLine: "underline" } },
  footer: { display: "flex", alignItems: "center", gap: "12px", padding: "8px 24px", color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
  empty: { padding: "48px 24px", textAlign: "center", color: tokens.colorNeutralForeground3 },
});

function useListState() {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filters: Record<string, string> = {};
  for (const [k, v] of sp) if (k.startsWith("f.")) filters[k.slice(2)] = v;
  const state = { q: sp.get("q") ?? "", sort: sp.get("sort") ?? "", dir: (sp.get("dir") === "desc" ? "desc" : "asc") as "asc" | "desc", filters };
  const update = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === "") next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [sp, router, pathname],
  );
  return { state, update };
}

function FilterInput({ f, value, onCommit }: { f: FieldDef; value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  if (f.type === "boolean" || f.type === "datetime" || f.type === "option") {
    const opts =
      f.type === "boolean"
        ? [["", "All"], ["true", "Yes"], ["false", "No"]]
        : f.type === "option"
          ? [["", "All"], ...(f.options ?? []).filter((o) => o.value).map((o) => [o.value, o.caption])]
          : [["", "Any time"], ["today", "Today"]];
    const current = opts.find((o) => o[0] === value) ?? opts[0];
    return (
      <Field label={f.caption} size="small">
        <Dropdown size="small" value={current[1]} selectedOptions={[current[0]]} onOptionSelect={(_e, d) => onCommit(d.optionValue ?? "")}>
          {opts.map(([v, l]) => (
            <Option key={v} value={v}>
              {l}
            </Option>
          ))}
        </Dropdown>
      </Field>
    );
  }
  return (
    <Field label={f.caption} size="small">
      <Input
        size="small"
        value={draft}
        placeholder={f.type === "integer" ? "Equals…" : f.type === "date" ? "YYYY-MM-DD" : "Contains…"}
        onChange={(_e, d) => setDraft(d.value)}
        onBlur={() => draft !== value && onCommit(draft)}
        onKeyDown={(e) => e.key === "Enter" && onCommit(draft)}
      />
    </Field>
  );
}

function csvCell(v: string) {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // stop spreadsheet formulas
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function ListPage({ page }: { page: ListPageDef }) {
  const s = useStyles();
  const user = useUser();
  const router = useRouter();
  const table = tables[page.table];
  const mayInsert = canInsert(user.role, table);
  const mayDelete = canDelete(user.role, table);
  const { state, update } = useListState();
  const sort = state.sort || page.defaultSort?.field || table.keyField;
  const dir = state.sort ? state.dir : (page.defaultSort?.dir ?? "asc");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const query = { q: state.q, sort, dir, filters: state.filters, limit };
  const { data, isFetching, error, refetch } = useList(table.id, query);
  const rows = data?.rows ?? [];
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [search, setSearch] = useState(state.q);
  const [showFilters, setShowFilters] = useState(Object.keys(state.filters).length > 0);
  const [showFactBox, setShowFactBox] = useState(true);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = useDelete(table.id);
  const { dispatchToast } = useToastController(TOASTER_ID);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const gridRef = useRef<HTMLDivElement>(null);
  const columns = page.columns.map((c) => fieldOf(table, c)).filter((f) => fieldVisible(user.role, table, f));
  const filterable = table.fields.filter((f) => f.type !== "guid" && !f.computed && fieldVisible(user.role, table, f));

  const selectedIndex = rows.findIndex((r) => r.id === selectedId);
  const selected = selectedIndex >= 0 ? rows[selectedIndex] : undefined;
  const mayEdit = canWrite(user.role, table) || (!!permissionFor(user.role, table.id)?.selfEdit?.length && isOwnRecord(user, table, selected));

  useEffect(() => {
    if (rows.length && selectedIndex < 0) setSelectedId(rows[0].id);
  }, [rows, selectedIndex]);

  // Debounced search keeps typing smooth.
  useEffect(() => {
    if (search === state.q) return;
    const t = setTimeout(() => update({ q: search }), 250);
    return () => clearTimeout(t);
  }, [search, state.q, update]);

  const cardHref = useCallback((r: Row) => (page.cardPage ? `/p/${page.cardPage}/${r.id}` : undefined), [page.cardPage]);
  const open = useCallback(
    (r: Row | undefined) => {
      const href = r && cardHref(r);
      if (href) router.push(href);
    },
    [cardHref, router],
  );
  const newRecord = useCallback(() => {
    if (mayInsert && page.cardPage) router.push(`/p/${page.cardPage}/new`);
  }, [mayInsert, page.cardPage, router]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        newRecord();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newRecord]);

  function move(delta: number) {
    if (!rows.length) return;
    const i = Math.min(Math.max((selectedIndex < 0 ? 0 : selectedIndex) + delta, 0), rows.length - 1);
    setSelectedId(rows[i].id);
    rowRefs.current.get(rows[i].id)?.scrollIntoView({ block: "nearest" });
  }

  function onGridKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") (e.preventDefault(), move(1));
    else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
    else if (e.key === "Home") (e.preventDefault(), move(-rows.length));
    else if (e.key === "End") (e.preventDefault(), move(rows.length));
    else if (e.key === "Enter") (e.preventDefault(), open(selected));
    else if (e.key === "Delete" && e.ctrlKey && mayDelete && selected) (e.preventDefault(), setConfirmDelete(true));
  }

  function toggleSort(field: string) {
    const nextDir = sort === field && dir === "asc" ? "desc" : "asc";
    update({ sort: field, dir: nextDir });
  }

  async function exportCsv() {
    const all = await fetchList(table.id, { ...query, limit: 500, offset: 0 });
    const lines = [columns.map((c) => csvCell(c.caption)).join(",")];
    for (const r of all.rows) lines.push(columns.map((c) => csvCell(displayValue(c, r[c.name]))).join(","));
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${page.caption}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function doDelete() {
    if (!selected) return;
    const next = rows[selectedIndex + 1] ?? rows[selectedIndex - 1];
    try {
      await del.mutateAsync(selected.id);
      setSelectedId(next?.id);
      dispatchToast(
        <Toast>
          <ToastTitle>{`${table.caption} ${String(selected[table.keyField])} was deleted.`}</ToastTitle>
        </Toast>,
        { intent: "success" },
      );
    } catch (e) {
      dispatchToast(
        <Toast>
          <ToastTitle>{(e as Error).message}</ToastTitle>
        </Toast>,
        { intent: "error" },
      );
    } finally {
      setConfirmDelete(false);
      gridRef.current?.focus();
    }
  }

  const activeFilters = Object.entries(state.filters).filter(([k]) => table.fields.some((f) => f.name === k));

  return (
    <div className={s.root}>
      {showFilters && (
        <aside className={s.filterPane} aria-label="Filter pane">
          <Text weight="semibold" size={400}>
            Filter list by
          </Text>
          {filterable.map((f) => (
            <FilterInput key={f.name} f={f} value={state.filters[f.name] ?? ""} onCommit={(v) => update({ [`f.${f.name}`]: v })} />
          ))}
          {activeFilters.length > 0 && (
            <Button size="small" onClick={() => update(Object.fromEntries(activeFilters.map(([k]) => [`f.${k}`, null])))}>
              Clear filters
            </Button>
          )}
        </aside>
      )}
      <section className={s.content}>
        <div className={s.head}>
          <div className={s.titleRow}>
            <Text as="h1" className={s.title}>
              {page.caption}
            </Text>
            {isFetching && <Spinner size="extra-tiny" aria-label="Loading" />}
            <SearchBox
              className={s.search}
              size="small"
              placeholder="Search"
              value={search}
              onChange={(_e, d) => setSearch(d.value)}
              aria-label={`Search ${page.caption}`}
            />
          </div>
          <ActionBar
            label={`${page.caption} actions`}
            groups={[
              [
                { key: "new", caption: "New", icon: <Add20Regular />, onClick: newRecord, hidden: !mayInsert || !page.cardPage, shortcut: "Alt+N" },
                {
                  key: "open",
                  caption: mayEdit ? "Edit" : "View",
                  icon: mayEdit ? <Edit20Regular /> : <Eye20Regular />,
                  onClick: () => open(selected),
                  disabled: !selected,
                  hidden: !page.cardPage,
                  shortcut: "Enter",
                },
                { key: "delete", caption: "Delete", icon: <Delete20Regular />, onClick: () => setConfirmDelete(true), disabled: !selected, hidden: !mayDelete, shortcut: "Ctrl+Delete" },
              ],
              [
                { key: "refresh", caption: "Refresh", icon: <ArrowClockwise20Regular />, onClick: () => refetch() },
                { key: "excel", caption: "Export to Excel", icon: <ArrowDownload20Regular />, onClick: exportCsv },
              ],
              [
                { key: "filter", caption: showFilters ? "Hide filters" : "Filter", icon: <Filter20Regular />, onClick: () => setShowFilters((v) => !v) },
                { key: "factbox", caption: "Details", icon: <PanelRight20Regular />, onClick: () => setShowFactBox((v) => !v), hidden: !page.factboxes?.length || showFactBox },
              ],
            ]}
          />
        </div>
        {activeFilters.length > 0 && (
          <TagGroup
            className={s.chips}
            size="small"
            onDismiss={(_e, d) => update({ [`f.${String(d.value)}`]: null })}
            aria-label="Active filters"
          >
            {activeFilters.map(([k, v]) => {
              const f = fieldOf(table, k);
              const shown =
                f.type === "boolean" ? (v === "true" ? "Yes" : "No") : f.type === "datetime" && v === "today" ? "Today" : f.type === "date" && v === "next30" ? "Next 30 days" : f.type === "date" && v === "past" ? "Before today" : displayValue(f, v);
              return (
                <Tag key={k} value={k} dismissible dismissIcon={{ "aria-label": `Remove ${f.caption} filter` }} appearance="brand">
                  {f.caption}: {shown}
                </Tag>
              );
            })}
          </TagGroup>
        )}
        <div ref={gridRef} className={s.gridWrap} tabIndex={0} onKeyDown={onGridKey} aria-label={`${page.caption} lines`}>
          {error ? (
            <div className={s.empty}>{(error as Error).message}</div>
          ) : (
            <Table size="small" aria-label={page.caption} style={{ minWidth: "600px" }}>
              <TableHeader>
                <TableRow>
                  {columns.map((c) => (
                    <TableHeaderCell
                      key={c.name}
                      className={s.headerCell}
                      style={{ width: c.width }}
                      sortDirection={sort === c.name ? (dir === "asc" ? "ascending" : "descending") : undefined}
                      onClick={c.computed ? undefined : () => toggleSort(c.name)}
                    >
                      {c.caption}
                    </TableHeaderCell>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const isSel = r.id === selectedId;
                  return (
                    <TableRow
                      key={r.id}
                      ref={(el) => {
                        if (el) rowRefs.current.set(r.id, el);
                        else rowRefs.current.delete(r.id);
                      }}
                      aria-selected={isSel}
                      className={mergeClasses(s.row, isSel && s.selected)}
                      onClick={() => setSelectedId(r.id)}
                      onDoubleClick={() => open(r)}
                    >
                      {columns.map((c) => {
                        const v = r[c.name];
                        const href = c.name === table.keyField ? cardHref(r) : undefined;
                        return (
                          <TableCell key={c.name}>
                            {href ? (
                              <Link href={href} className={s.keyLink} tabIndex={-1}>
                                {displayValue(c, v)}
                              </Link>
                            ) : c.type === "boolean" ? (
                              v ? <Checkmark16Regular aria-label="Yes" /> : null
                            ) : (
                              displayValue(c, v)
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
          {data && rows.length === 0 && <div className={s.empty}>There is nothing to show in this view.</div>}
        </div>
        <div className={s.footer}>
          {data && (
            <span>
              {rows.length === data.total ? `${data.total} lines` : `Showing ${rows.length} of ${data.total} lines`}
            </span>
          )}
          {data && rows.length < data.total && (
            <Button size="small" appearance="subtle" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              Load more
            </Button>
          )}
        </div>
      </section>
      {showFactBox && page.factboxes?.length ? (
        <FactBoxPane table={table} row={selected} kinds={page.factboxes} onClose={() => setShowFactBox(false)} />
      ) : null}
      <Dialog open={confirmDelete} onOpenChange={(_e, d) => setConfirmDelete(d.open)}>
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Delete {table.caption.toLowerCase()}?</DialogTitle>
            <DialogContent>
              {selected && (
                <>
                  {table.caption} <b>{String(selected[table.keyField])}</b>
                  {table.descriptionField && selected[table.descriptionField] ? ` (${String(selected[table.descriptionField])})` : ""} will be
                  deleted. The deletion is recorded in the change log.
                </>
              )}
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
