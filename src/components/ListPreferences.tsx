"use client";
import { useEffect, useState } from "react";
import { Button, Dialog, DialogSurface, DialogTitle, DialogContent, DialogActions, DialogBody, Field, Input } from "@fluentui/react-components";
import type { FieldDef } from "@/shared/meta";

type View = { name: string; query: string };
type Preferences = { views: View[]; hidden: string[]; widths: Record<string, number> };


export function usePreferences(key: string, defaultHidden: string[] = []) {
  const [prefs, setPrefs] = useState<Preferences>({views: [], hidden: defaultHidden, widths: {}});
  const [warning, setWarning] = useState("");
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (Array.isArray(saved?.views) && Array.isArray(saved.hidden) && saved.widths) setPrefs(saved);
    } catch { setWarning("Browser storage is unavailable."); }
  }, [key]);
  function save(next: Preferences) {
    setPrefs(next);
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { setWarning("Changes will last only until you leave this page."); }
  }
  return { prefs, save, warning, defaultHidden };
}

export function ListPreferences({ settings, fields, primary, query, apply, close }: {
  settings: ReturnType<typeof usePreferences>;
  fields: FieldDef[];
  primary: string;
  query: string;
  apply: (query: string) => void;
  close: () => void;
}) {
  const { prefs, save, warning } = settings;
  const [name, setName] = useState("");
  const [hidden, setHidden] = useState(prefs.hidden);
  const [widths, setWidths] = useState(prefs.widths);
  const duplicate = prefs.views.some(v => v.name.toLowerCase() === name.trim().toLowerCase());
  return <Dialog open onOpenChange={(_, d) => { if (!d.open) close(); }}>
    <DialogSurface>
      <DialogBody>
        <DialogTitle>Views and columns</DialogTitle>
        <DialogContent>
          <p>Keep the current filters, search and sort order for this account in this browser.</p>
          {warning && <p role="alert">{warning}</p>}
          {prefs.views.map(view => <div className="lc-view" key={view.name}>
            <Button appearance="transparent" onClick={() => apply(view.query)}>{view.name}</Button>
            <Button size="small" aria-label={"Remove " + view.name} onClick={() => save({ ...prefs, views: prefs.views.filter(v => v !== view) })}>Remove</Button>
          </div>)}
          <div className="lc-view">
            <Field label="View name" validationMessage={duplicate ? "Choose a different name." : undefined}>
              <Input value={name} maxLength={60} onChange={(_, d) => setName(d.value)} />
            </Field>
            <Button disabled={!name.trim() || duplicate} onClick={() => {
              save({ ...prefs, views: [...prefs.views, { name: name.trim(), query }] });
              setName("");
            }}>Save view</Button>
          </div>
          <h3>Visible columns and widths in pixels</h3>
          {fields.map(f => <div key={f.name} className="lc-view">
            <label><input type="checkbox" disabled={f.name === primary} checked={!hidden.includes(f.name)}
              onChange={e => setHidden(e.target.checked ? hidden.filter(k => k !== f.name) : [...hidden, f.name])} /> {f.caption}</label>
            <input type="number" min="80" max="600" step="10" aria-label={f.caption + " width"}
              value={widths[f.name] ?? f.width ?? 150} onChange={e => setWidths({ ...widths, [f.name]: Number(e.target.value) })} />
          </div>)}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => { setHidden(settings.defaultHidden); setWidths({}); }}>Reset columns</Button>
          <Button onClick={close}>Close</Button>
          <Button appearance="primary" onClick={() => {
            save({ ...prefs, hidden, widths: Object.fromEntries(Object.entries(widths).map(([k,v]) => [k, Math.max(80, Math.min(600, v))])) });
            close();
          }}>Apply columns</Button>
        </DialogActions>
      </DialogBody>
    </DialogSurface>
  </Dialog>;
}
