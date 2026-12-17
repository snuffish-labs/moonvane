import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/react/menu";
import type { ComponentProps, ReactNode } from "react";
import { type RingState, StatusRing } from "./StatusRing.js";

/** An item that runs something. */
export interface MenuAction {
  label: string;
  /** Its key as plain text, such as "⌘R"; the menu doesn't listen for it. */
  keys?: string;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** An item that opens a menu of its own beside it. */
export interface MenuSubmenu {
  label: string;
  items: readonly MenuAction[];
}

/** The header top: the status ring, name and folder of what the menu acts on, for a menu on something not shown. */
export interface MenuHeader {
  ring: RingState;
  name: string;
  folder: string;
}

type Area = Omit<ComponentProps<typeof MenuContextTrigger>, "children"> & { children: ReactNode };

function Action({ item }: { item: MenuAction }) {
  return (
    <MenuItem
      className="kd-ctx-item"
      value={item.label}
      disabled={item.disabled ?? false}
      destructive={item.destructive ?? false}
      onSelect={item.onSelect}
    >
      <span className="kd-ctx-label">{item.label}</span>
      {item.keys && <span className="kd-ctx-keys">{item.keys}</span>}
    </MenuItem>
  );
}

/**
 * The Mocka right-click menu (DESIGN.md *Menu*, decision 0029) around `children`, the area it opens on: at the pointer
 * on a right-click, at the focused element on ⇧F10 or the Menu key. Groups are split by a rule. The area is a `div`
 * that takes the usual `div` props and shows `data-open` while its menu is open.
 */
export function ContextMenu({
  header,
  groups,
  children,
  ...area
}: Area & {
  header: MenuHeader;
  groups: readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  return (
    <Menu>
      <MenuContextTrigger {...area}>{children}</MenuContextTrigger>
      <MenuContent className="kd-ctx" aria-label={header.name} sideOffset={0}>
        <div className="kd-ctx-head" role="presentation">
          <StatusRing state={header.ring} size={14} />
          <span className="kd-ctx-name">{header.name}</span>
          <span className="kd-ctx-folder">{header.folder}</span>
        </div>
        {groups.map((group, i) => (
          // Groups never reorder, so their place is their key.
          // biome-ignore lint/suspicious/noArrayIndexKey: a menu's groups are fixed in order.
          <MenuGroup key={i}>
            {i > 0 && <MenuSeparator className="kd-ctx-rule" />}
            {group.map((entry) =>
              "items" in entry ? (
                <MenuSub key={entry.label}>
                  <MenuSubTrigger className="kd-ctx-item">
                    <span className="kd-ctx-label">{entry.label}</span>
                    <span className="kd-ctx-chevron" aria-hidden="true">
                      ›
                    </span>
                  </MenuSubTrigger>
                  <MenuSubContent className="kd-ctx" sideOffset={4}>
                    {entry.items.map((item) => (
                      <Action key={item.label} item={item} />
                    ))}
                  </MenuSubContent>
                </MenuSub>
              ) : (
                <Action key={entry.label} item={entry} />
              ),
            )}
          </MenuGroup>
        ))}
      </MenuContent>
    </Menu>
  );
}
