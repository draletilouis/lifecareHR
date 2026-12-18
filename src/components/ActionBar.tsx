"use client";
import { Button, Divider, makeStyles, tokens, Tooltip } from "@fluentui/react-components";

export interface Action {
  key: string;
  caption: string;
  icon?: React.ReactElement;
  onClick: () => void;
  disabled?: boolean;
  /** Shown in the tooltip, e.g. "Alt+N". */
  shortcut?: string;
  hidden?: boolean;
}

const useStyles = makeStyles({
  bar: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "2px", minHeight: "32px" },
  divider: { flexGrow: 0, height: "20px", margin: "0 6px" },
  button: { fontWeight: tokens.fontWeightRegular, minWidth: "auto" },
});

/** The action bar on every page. Actions are grouped (Home, Process, Navigate…) with dividers between groups. */
export function ActionBar({ groups, label }: { groups: Action[][]; label: string }) {
  const s = useStyles();
  const visible = groups.map((g) => g.filter((a) => !a.hidden)).filter((g) => g.length);
  return (
    <div role="toolbar" aria-label={label} className={s.bar}>
      {visible.flatMap((g, i) => [
        ...(i > 0 ? [<Divider key={`d${i}`} vertical className={s.divider} />] : []),
        ...g.map((a) => {
          const btn = (
            <Button key={a.key} appearance="subtle" size="small" className={s.button} icon={a.icon} onClick={a.onClick} disabled={a.disabled}>
              {a.caption}
            </Button>
          );
          return a.shortcut ? (
            <Tooltip key={a.key} content={`${a.caption} (${a.shortcut})`} relationship="description" withArrow>
              {btn}
            </Tooltip>
          ) : (
            btn
          );
        }),
      ])}
    </div>
  );
}
