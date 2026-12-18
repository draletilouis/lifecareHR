"use client";
import { useEffect, useState } from "react";
import { Combobox, Dropdown, Field, Input, makeStyles, Option, Switch, tokens } from "@fluentui/react-components";
import { tables, type FieldDef } from "@/shared/meta";
import { displayValue, validateField } from "@/shared/validate";
import { useList } from "@/lib/api";

const useStyles = makeStyles({
  field: { gridTemplateColumns: "minmax(100px, 34%) minmax(0, 1fr)", minWidth: 0, columnGap: "12px" },
  label: { color: tokens.colorNeutralForeground2 },
  input: { width: "100%", minWidth: 0 },
  optionHint: { color: tokens.colorNeutralForeground3, marginLeft: "8px" },
});

function toDraft(f: FieldDef, v: unknown) {
  if (f.type === "boolean") return !!v;
  if (f.type === "datetime") return displayValue(f, v);
  return v === null || v === undefined ? "" : String(v);
}

/** A searchable pick list for a lookup field, like a TableRelation drop-down in Business Central. */
function LookupInput({
  f,
  relation,
  draft,
  editable,
  autoFocus,
  className,
  onDraft,
  onCommit,
}: {
  f: FieldDef;
  relation: { table: string; field: string } | undefined;
  draft: string;
  editable: boolean;
  autoFocus?: boolean;
  className: string;
  onDraft: (v: string) => void;
  onCommit: (v: string) => void;
}) {
  const s = useStyles();
  const rel = relation ? tables[relation.table] : undefined;
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);
  const { data } = useList(rel?.id ?? "", { q: typed ?? "", sort: rel?.keyField, limit: 50 }, !!rel && editable && open);
  const descField = rel?.descriptionField;
  const blocked = rel?.blockedField;
  const rows = (data?.rows ?? []).filter((r) => (!blocked || !r[blocked]) && r.status !== "terminated");

  if (!editable || !rel) {
    return <Input className={className} value={draft} readOnly appearance="filled-darker" placeholder={editable && !rel ? "Choose Employee or Contractor first" : undefined} />;
  }
  return (
    <Combobox
      className={className}
      freeform
      autoFocus={autoFocus}
      value={typed ?? draft}
      selectedOptions={draft ? [draft] : []}
      open={open}
      onOpenChange={(_e, d) => setOpen(d.open)}
      placeholder={f.name === "managerNo" ? "Choose a manager" : `Choose ${f.caption.toLowerCase()}`}
      onChange={(e) => {
        setTyped(e.target.value);
        setOpen(true);
      }}
      onOptionSelect={(_e, d) => {
        const v = d.optionValue ?? "";
        setTyped(null);
        onDraft(v);
        onCommit(v);
      }}
      onBlur={() => {
        if (typed !== null) {
          const v = typed.trim().toUpperCase();
          setTyped(null);
          onDraft(v);
          onCommit(v);
        }
      }}
    >
      {!f.required && (
        <Option value="" text="">
          (none)
        </Option>
      )}
      {rows.map((r) => {
        const key = String(r[rel.keyField]);
        const desc = descField ? String(r[descField] ?? "") : "";
        return (
          <Option key={r.id} value={key} text={key}>
            {key}
            {desc && <span className={s.optionHint}>{desc}</span>}
          </Option>
        );
      })}
    </Combobox>
  );
}

/**
 * One field on a card. Like Business Central there is no Save button:
 * text saves when you leave the field (or press Enter); switches, choices and dates save at once.
 */
export function FieldControl({
  f,
  relation,
  value,
  editable,
  autoFocus,
  placeholder,
  issue,
  onSave,
  onIssue,
}: {
  f: FieldDef;
  /** For lookups: the table it points at, which may depend on another field of the record. */
  relation?: { table: string; field: string };
  value: unknown;
  editable: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** A problem the server found with this field while saving another one, e.g. a No. already in use. */
  issue?: string;
  onIssue?: (issue?: string) => void;
  onSave: (value: unknown) => Promise<void>;
}) {
  const s = useStyles();
  const [draft, setDraft] = useState<string | boolean>(toDraft(f, value));
  const [error, setLocalError] = useState<string>();
  function setError(message?: string) {
    setLocalError(message);
    onIssue?.(message);
  }
  const [focused, setFocused] = useState(false);

  // Take new values from the server unless the user is typing in this field.
  useEffect(() => {
    if (!focused && !error) setDraft(toDraft(f, value));
  }, [value, focused, error, f]);

  async function commit(next: string | boolean) {
    // Tabbing past an untouched field must not make a blank card dirty.
    if (next === toDraft(f, value)) {
      setError(undefined);
      return;
    }
    const r = validateField(f, next);
    if (r.error) {
      setError(r.error);
      return;
    }
    const current = toDraft(f, value);
    const normalised = f.type === "boolean" ? !!r.value : String(r.value ?? "");
    setDraft(normalised);
    if (String(normalised) === String(current)) {
      setError(undefined);
      return;
    }
    try {
      setError(undefined);
      await onSave(r.value);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const empty = f.type !== "boolean" && (value === "" || value === null || value === undefined);
  const readOnlyLook = { readOnly: true, appearance: "filled-darker" as const };

  let control: React.ReactElement;
  if (f.type === "boolean") {
    control = <Switch checked={draft as boolean} disabled={!editable} onChange={(_e, d) => commit(d.checked)} aria-label={f.caption} />;
  } else if (f.type === "option") {
    const opts = f.options ?? [];
    const current = opts.find((o) => o.value === draft);
    control = editable ? (
      <Dropdown
        className={s.input}
        value={current?.caption ?? ""}
        selectedOptions={[String(draft)]}
        autoFocus={autoFocus}
        onOptionSelect={(_e, d) => commit(d.optionValue ?? "")}
      >
        {opts.map((o) => (
          <Option key={o.value} value={o.value} text={o.caption || "(blank)"}>
            {o.caption || "(blank)"}
          </Option>
        ))}
      </Dropdown>
    ) : (
      <Input className={s.input} value={current?.caption ?? ""} {...readOnlyLook} />
    );
  } else if (f.type === "lookup") {
    control = (
      <LookupInput
        f={f}
        relation={relation}
        draft={draft as string}
        editable={editable}
        autoFocus={autoFocus}
        className={s.input}
        onDraft={(v) => setDraft(v)}
        onCommit={(v) => commit(v)}
      />
    );
  } else if (f.type === "date") {
    control = editable ? (
      <Input
        className={s.input}
        type="date"
        value={draft as string}
        autoFocus={autoFocus}
        onChange={(_e, d) => { setDraft(d.value); onIssue?.("Editing"); }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
      />
    ) : (
      <Input className={s.input} value={displayValue(f, value)} {...readOnlyLook} />
    );
  } else {
    control = (
      <Input
        className={s.input}
        value={draft as string}
        readOnly={!editable}
        appearance={editable ? "outline" : "filled-darker"}
        autoFocus={autoFocus}
        placeholder={placeholder}
        maxLength={f.maxLength}
        type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"}
        inputMode={f.type === "integer" ? "numeric" : undefined}
        style={f.type === "code" ? { textTransform: "uppercase" } : undefined}
        onFocus={() => setFocused(true)}
        onChange={(_e, d) => {
          setDraft(d.value);
          onIssue?.("Editing");
        }}
        onBlur={() => {
          setFocused(false);
          if (editable) commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && editable) {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Escape") {
            setDraft(toDraft(f, value));
            setError(undefined);
          }
        }}
      />
    );
  }

  return (
    <Field
      className={s.field}
      orientation="horizontal"
      label={{ children: f.caption, className: s.label }}
      required={editable && f.required && empty}
      validationState={error || issue ? "error" : "none"}
      validationMessage={error ?? issue}
    >
      {control}
    </Field>
  );
}
