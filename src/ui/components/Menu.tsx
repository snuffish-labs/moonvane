import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from "@ui-sdk/react/menu";
import { type ComponentProps, Fragment, type MouseEvent, type ReactNode } from "react";
import { type RingState, StatusRing } from "./StatusRing.js";

/** An item that runs something. */
export interface MenuAction {
  label: string;
  /** What tells it from another with the same label, for items a person named. */
  id?: string;
  /** Its key as plain text, such as "⌘R"; the menu doesn't listen for it. */
  keys?: string;
  destructive?: boolean;
  disabled?: boolean;
  /** Why it is disabled, on a line under its label. */
  why?: string;
  /** Set on the items of a submenu that are one choice: whether it is this one, which ends in a check. */
  checked?: boolean;
  onSelect: () => void;
}

/** An item that opens a menu of its own beside it, whose groups are split by a rule too. */
export interface MenuSubmenu {
  label: string;
  groups: readonly (readonly MenuAction[])[];
}

/** The header top: the status ring, name and folder of what the menu acts on, for a menu on something not shown. */
export interface MenuHeader {
  ring: RingState;
  name: string;
  folder: string;
}

/**
 * What the menu starts with (DESIGN.md *Menu*, decision 0029): a header for something other than what is shown, one
 * caps title line when the place matters, or nothing when what was clicked is obvious. `label` names a menu that has
 * no top to name it.
 */
export type MenuTop =
  ({ kind: "header" } & MenuHeader) | { kind: "title"; title: string; at?: string } | { kind: "none"; label: string };

const topName = (top: MenuTop) =>
  top.kind === "header" ? top.name : top.kind === "title" ? [top.title, top.at].filter(Boolean).join(" · ") : top.label;

/**
 * A right-click on selected text inside `area`, or on a text field, link or image in it, is the OS menu's (decision
 * 0029), so its Copy, Paste and spelling fixes still work. An image with `data-menu` has a menu of ours.
 */
function osMenu(e: MouseEvent<HTMLElement>): boolean {
  const field = 'input, textarea, [contenteditable]:not([contenteditable="false"], [aria-readonly="true"])';
  if (e.target instanceof Element && e.target.closest(`${field}, a[href], img:not([data-menu])`)) return true;
  const selection = window.getSelection();
  return !!selection && selection.toString() !== "" && e.currentTarget.contains(selection.anchorNode);
}

type Area = Omit<ComponentProps<typeof MenuContextTrigger>, "children"> & { children: ReactNode };

const idOf = ({ id, label }: MenuAction) => id ?? label;

function Action({ item }: { item: MenuAction }) {
  if (item.checked !== undefined)
    return (
      <MenuRadioItem className="kd-ctx-item" value={idOf(item)} label={item.label} closeOnSelect>
        <span className="kd-ctx-label">{item.label}</span>
        {item.checked && <span aria-hidden="true">✓</span>}
      </MenuRadioItem>
    );
  return (
    <MenuItem
      className="kd-ctx-item"
      value={idOf(item)}
      disabled={item.disabled ?? false}
      destructive={item.destructive ?? false}
      onSelect={item.onSelect}
    >
      <span className="kd-ctx-label">{item.label}</span>
      {item.keys && <span className="kd-ctx-keys">{item.keys}</span>}
      {item.why !== undefined && <span className="kd-ctx-why">{item.why}</span>}
    </MenuItem>
  );
}

/** A submenu's groups. Picking what is checked already does nothing. */
function Groups({ groups }: Pick<MenuSubmenu, "groups">) {
  const items = groups.flat();
  const picked = items.find((item) => item.checked);
  return (
    <MenuRadioGroup<string>
      value={picked ? idOf(picked) : ""}
      onValueChange={(id) => items.find((item) => idOf(item) === id)?.onSelect()}
    >
      {groups.map((group, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a menu's groups are fixed in order.
        <Fragment key={i}>
          {i > 0 && <MenuSeparator className="kd-ctx-rule" />}
          {group.map((item) => (
            <Action key={idOf(item)} item={item} />
          ))}
        </Fragment>
      ))}
    </MenuRadioGroup>
  );
}

/**
 * The Mocka right-click menu (DESIGN.md *Menu*, decision 0029) around `children`, the area it opens on: at the pointer
 * on a right-click, at the focused element on ⇧F10 or the Menu key. Groups are split by a rule. The area is a `div`
 * that takes the usual `div` props and shows `data-open` while its menu is open. With text selected inside the area,
 * a right-click opens no menu of ours, unless `drawn` says that the area draws its own text and selection.
 */
export function ContextMenu({
  top,
  groups,
  children,
  drawn = false,
  ...area
}: Area & {
  drawn?: boolean;
  top: MenuTop;
  groups: readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  return (
    <Menu>
      <MenuContextTrigger
        {...area}
        onContextMenuCapture={(e) => {
          area.onContextMenuCapture?.(e);
          if (!drawn && osMenu(e)) e.stopPropagation();
        }}
      >
        {children}
      </MenuContextTrigger>
      {/* React passes the menu's keys on to the view it opens in, where Esc and single keys act too. */}
      <MenuContent
        className="kd-ctx"
        aria-label={topName(top)}
        sideOffset={0}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        {top.kind === "header" && (
          <div className="kd-ctx-head" role="presentation">
            <StatusRing state={top.ring} size={14} />
            <span className="kd-ctx-name">{top.name}</span>
            <span className="kd-ctx-folder">{top.folder}</span>
          </div>
        )}
        {top.kind === "title" && (
          <div className="kd-ctx-title" role="presentation">
            <span className="kd-ctx-title-place">
              <bdi>{top.title}</bdi>
            </span>
            {top.at && <span className="kd-ctx-title-at"> · {top.at}</span>}
          </div>
        )}
        {groups.map((group, i) => (
          // Groups never reorder, so their place is their key.
          // biome-ignore lint/suspicious/noArrayIndexKey: a menu's groups are fixed in order.
          <MenuGroup key={i}>
            {i > 0 && <MenuSeparator className="kd-ctx-rule" />}
            {group.map((entry) =>
              "groups" in entry ? (
                <MenuSub key={entry.label}>
                  <MenuSubTrigger className="kd-ctx-item">
                    <span className="kd-ctx-label">{entry.label}</span>
                    <span className="kd-ctx-chevron" aria-hidden="true">
                      ›
                    </span>
                  </MenuSubTrigger>
                  <MenuSubContent
                    className="kd-ctx"
                    sideOffset={4}
                    onKeyDown={(e) => {
                      if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
                    }}
                  >
                    <Groups groups={entry.groups} />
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
