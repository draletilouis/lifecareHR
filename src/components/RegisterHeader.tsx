"use client";

import { SearchBox } from "@fluentui/react-components";
import { Add20Regular, ArrowClockwise20Regular } from "@fluentui/react-icons";
import { ActionBar } from "./ActionBar";

type Props = {
  title: string;
  search: string;
  setSearch: (value: string) => void;
  searchLabel?: string;
  newLabel: string;
  onNew?: () => void;
  refresh?: () => void;
  captions?: Record<string, string>;
  filters: string[];
  counts: Record<string, number>;
  view: string;
  setView: (view: string) => void;
};

export function RegisterHeader({ title, search, setSearch, searchLabel = "Search " + title.toLowerCase(),
  onNew, newLabel, refresh, captions, filters, counts, view, setView }: Props) {
  return <header className="lc-register">
    <div className="lc-register-title">
      <h1>{title}</h1>
      <SearchBox aria-label={searchLabel} placeholder={searchLabel} value={search}
        onChange={(_, data) => setSearch(data.value)} />
    </div>
    <ActionBar label={title + " actions"} groups={[[
      ...(onNew ? [{ key: "new", caption: newLabel, primary: true, icon: <Add20Regular />, onClick: onNew }] : []),
      ...(refresh ? [{ key: "refresh", caption: "Refresh", icon: <ArrowClockwise20Regular />, onClick: refresh }] : []),
    ]]} />
    <div className="ws-bar ws-filters" role="group" aria-label={title + " filters"}>
      {filters.map(f => <button key={f} type="button" aria-pressed={view === f} onClick={() => setView(f)}>
        {captions?.[f] ?? f}{f in counts && " · " + counts[f]}
      </button>)}
    </div>
  </header>;
}
