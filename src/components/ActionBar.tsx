"use client";
import { Button, Divider, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, Tooltip } from "@fluentui/react-components";
import { ChevronDown16Regular, MoreHorizontal20Regular } from "@fluentui/react-icons";

export interface Action {
  key: string;
  caption: string;
  icon?: React.ReactElement;
  onClick: () => void;
  disabled?: boolean;
  shortcut?: string;
  hidden?: boolean;
  primary?: boolean;
  menu?: "Actions" | "Related" | "Reports" | "More";
  pressed?: boolean;
  count?: number;
}

function Command({ action, primary }: { action: Action; primary: boolean }) {
  const compact = !!action.icon && ["refresh","print","filter","factbox"].includes(action.key);
  const button = <Button appearance={primary ? "primary" : "subtle"} type="button"
    data-action={action.key} data-compact-icon={compact || undefined}
    aria-pressed={action.pressed} aria-label={compact ? action.caption : undefined}
    title={compact ? action.caption : undefined} icon={action.icon}
    onClick={action.onClick} disabled={action.disabled}>
    <span className="lc-caption">{action.caption}</span>
    {!!action.count && <span className="lc-count" aria-label={action.count + " active filters"}>{action.count}</span>}
  </Button>;
  return action.shortcut ? <Tooltip content={action.caption + " (" + action.shortcut + ")"} relationship="description" withArrow>
    {button}
  </Tooltip> : button;
}

function CommandMenu({ label, items }: { label: string; items: Action[] }) {
  if (!items.length) return null;
  const more = label === "More";
  return <Menu>
    <MenuTrigger disableButtonEnhancement>
      <Button type="button" appearance="subtle" aria-label={more ? "More actions" : label}
        data-menu={label} iconPosition="after" icon={more ? <MoreHorizontal20Regular /> : <ChevronDown16Regular />}>
        {!more && label}
      </Button>
    </MenuTrigger>
    <MenuPopover>
      <MenuList>
        {items.map(a => <MenuItem key={a.key} icon={a.icon} disabled={a.disabled} onClick={a.onClick}
          data-action={a.key} secondaryContent={a.shortcut}>{a.caption}</MenuItem>)}
      </MenuList>
    </MenuPopover>
  </Menu>;
}

export function ActionBar({ groups, label, condensed = false }: { groups: Action[][]; label: string; condensed?: boolean }) {
  const visible = groups.map(g => g.filter(a => !a.hidden));
  const commands = visible.flat();
  if (!commands.length) return null;
  const primary = commands.find(a => a.primary);
  const tools = commands.filter(a => !a.menu && ["refresh", "filter", "factbox"].includes(a.key));
  const direct = visible.map(g => g.filter(a => !a.menu && !tools.includes(a))).filter(g => g.length);
  const menus = ["Actions", "Related", "Reports", "More"];
  return <div role="toolbar" aria-label={label} className="lc-commands">
    {direct.flatMap((group, i) => [
      i > 0 && <Divider key={"divider" + i} vertical />,
      ...group.map(a => <Command key={a.key} action={a} primary={a === primary} />),
    ])}
    {!!direct.length && commands.some(a => a.menu) && <Divider vertical />}
    {condensed ? <CommandMenu label="More" items={commands.filter(a => a.menu)} /> : menus.map(menu => <CommandMenu key={menu} label={menu} items={commands.filter(a => a.menu === menu)} />)}
    {!!tools.length && <div className="lc-tools-end">
      {tools.map(a => <Command key={a.key} action={a} primary={false} />)}
    </div>}
  </div>;
}
