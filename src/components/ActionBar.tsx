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
  primary?: boolean;
}

const useStyles = makeStyles({
  bar: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px", minHeight: "var(--lc-control)" },
  divider: { flexGrow: 0, height: "20px", margin: "0 6px" },
  button: { fontWeight: tokens.fontWeightSemibold, minWidth: "auto" },
});

/** The action bar on every page. Actions are grouped (Home, Process, Navigate…) with dividers between groups. */
export function ActionBar({ groups, label }: { groups: Action[][]; label: string }) {
  const s = useStyles();
  const visible = groups.map((g) => g.filter((a) => !a.hidden)).filter((g) => g.length);
  const commands = visible.flat();
  const primary = commands.find(a => a.primary);
  if (!visible.length) return null;
  return (
    <div role="toolbar" aria-label={label} className={`lc-commands ${s.bar}`}>
      {visible.flatMap((g, i) => [
        ...(i > 0 ? [<Divider key={`d${i}`} vertical className={s.divider} />] : []),
        ...g.map((a) => {
          const compact = commands.length >= 4 && !!a.icon && ["refresh","print","export"].includes(a.key);
          const btn = (
            <Button key={a.key} appearance={a === primary ? "primary" : "subtle"} type="button" data-action={a.key} data-compact-icon={compact || undefined}
              aria-label={compact ? a.caption : undefined} title={compact ? a.caption : undefined} className={s.button} icon={a.icon} onClick={a.onClick} disabled={a.disabled}>
              <span className="lc-caption">{a.caption}</span>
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
