"use client";
import { useEffect, useState } from "react";
import { Field, Input, makeStyles, Switch, tokens } from "@fluentui/react-components";
import type { FieldDef } from "@/shared/meta";
import { displayValue, validateField } from "@/shared/validate";

const useStyles = makeStyles({
  field: { gridTemplateColumns: "160px 1fr", columnGap: "12px" },
  label: { color: tokens.colorNeutralForeground2 },
  input: { width: "100%" },
});

function toDraft(f: FieldDef, v: unknown) {
  if (f.type === "boolean") return !!v;
  if (f.type === "datetime") return displayValue(f, v);
  return v === null || v === undefined ? "" : String(v);
}

/**
 * One field on a card. Like Business Central there is no Save button:
 * text saves when you leave the field (or press Enter), switches save at once.
 */
export function FieldControl({
  f,
  value,
  editable,
  autoFocus,
  onSave,
}: {
  f: FieldDef;
  value: unknown;
  editable: boolean;
  autoFocus?: boolean;
  onSave: (value: unknown) => Promise<void>;
}) {
  const s = useStyles();
  const [draft, setDraft] = useState<string | boolean>(toDraft(f, value));
  const [error, setError] = useState<string | undefined>();
  const [focused, setFocused] = useState(false);

  // Take new values from the server unless the user is typing in this field.
  useEffect(() => {
    if (!focused && !error) setDraft(toDraft(f, value));
  }, [value, focused, error, f]);

  async function commit(next: string | boolean) {
    const r = validateField(f, next);
    if (r.error) {
      setError(r.error);
      return;
    }
    if (String(r.value) === String(toDraft(f, value)) && f.type !== "boolean") {
      setError(undefined);
      setDraft(toDraft(f, r.value));
      return;
    }
    try {
      setError(undefined);
      setDraft(f.type === "boolean" ? !!r.value : String(r.value ?? ""));
      await onSave(r.value);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const empty = f.type !== "boolean" && (value === "" || value === null || value === undefined);

  return (
    <Field
      className={s.field}
      orientation="horizontal"
      label={{ children: f.caption, className: s.label }}
      required={editable && f.required && empty}
      validationState={error ? "error" : "none"}
      validationMessage={error}
    >
      {f.type === "boolean" ? (
        <Switch
          checked={draft as boolean}
          disabled={!editable}
          onChange={(_e, d) => commit(d.checked)}
          aria-label={f.caption}
        />
      ) : (
        <Input
          className={s.input}
          value={draft as string}
          readOnly={!editable}
          appearance={editable ? "outline" : "filled-darker"}
          autoFocus={autoFocus}
          maxLength={f.maxLength}
          inputMode={f.type === "integer" ? "numeric" : undefined}
          style={f.type === "code" ? { textTransform: "uppercase" } : undefined}
          onFocus={() => setFocused(true)}
          onChange={(_e, d) => {
            setDraft(d.value);
            if (error) setError(undefined);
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
      )}
    </Field>
  );
}
