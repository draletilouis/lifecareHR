"use client";
import { canLeaveCard } from "./cardGuard";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogBody,
  DialogSurface,
  Input,
  makeStyles,
  mergeClasses,
  Text,
  tokens,
} from "@fluentui/react-components";
import { Search20Regular, DocumentTable20Regular, Add20Regular } from "@fluentui/react-icons";
import { accessTo, canInsert, pages, tables } from "@/shared/meta";
import { useUser } from "./AppShell";

const useStyles = makeStyles({
  surface: { maxWidth: "560px", padding: "16px", alignSelf: "start", marginTop: "10vh" },
  list: { listStyle: "none", margin: "8px 0 0", padding: 0, maxHeight: "50vh", overflowY: "auto" },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "8px 10px",
    borderRadius: tokens.borderRadiusMedium,
    cursor: "pointer",
  },
  active: { backgroundColor: tokens.colorBrandBackground2 },
  hint: { color: tokens.colorNeutralForeground3, marginLeft: "auto", fontSize: tokens.fontSizeBase200 },
});

interface Target {
  caption: string;
  hint: string;
  href: string;
  kind: "page" | "new";
}

/** Business Central's "Tell me what you want to do" (Alt+Q): jump to any page or action by typing. */
export function TellMe({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const s = useStyles();
  const user = useUser();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);

  const targets = useMemo<Target[]>(() => {
    const out: Target[] = [];
    for (const p of Object.values(pages)) {
      const t = tables[p.table];
      if (p.kind !== "list" || !accessTo(user.role, t.id)) continue;
      out.push({ caption: p.caption, hint: "List", href: `/p/${p.id}`, kind: "page" });
      if (p.cardPage && canInsert(user.role, t)) {
        out.push({ caption: `New ${t.caption.toLowerCase()}`, hint: "Action", href: `/p/${p.cardPage}/new`, kind: "new" });
      }
    }
    return out;
  }, [user.role]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return targets.filter((t) => words.every((w) => t.caption.toLowerCase().includes(w)));
  }, [q, targets]);

  function go(t: Target | undefined) {
    if (!t || !canLeaveCard()) return;
    onOpenChange(false);
    setQ("");
    router.push(t.href);
  }

  return (
    <Dialog open={open} onOpenChange={(_e, d) => onOpenChange(d.open)}>
      <DialogSurface className={s.surface} aria-label="Tell me what you want to do">
        <DialogBody style={{ display: "block" }}>
          <Input
            autoFocus
            style={{ width: "100%" }}
            contentBefore={<Search20Regular />}
            placeholder="Tell me what you want to do"
            value={q}
            onChange={(_e, d) => {
              setQ(d.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                go(results[active]);
              }
            }}
          />
          <ul className={s.list} role="listbox" aria-label="Results">
            {results.map((t, i) => (
              <li
                key={t.href}
                role="option"
                aria-selected={i === active}
                className={mergeClasses(s.item, i === active && s.active)}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(t)}
              >
                {t.kind === "new" ? <Add20Regular /> : <DocumentTable20Regular />}
                <Text>{t.caption}</Text>
                <span className={s.hint}>{t.hint}</span>
              </li>
            ))}
            {results.length === 0 && (
              <li className={s.item}>
                <Text>No pages or actions match “{q}”.</Text>
              </li>
            )}
          </ul>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
