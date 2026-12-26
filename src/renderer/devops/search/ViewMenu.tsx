// The order of DevOps' All items and what it lists (board all-items, menu View), on V.

import type { WorkSearch } from "@moonvane/azure-devops/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import type { RefObject } from "react";
import { Kbd } from "../../../ui/components/Kbd.js";
import { useKeys } from "../../bound-keys.js";

type SearchView = Pick<WorkSearch, "order" | "done">;

export const ORDERS: Record<WorkSearch["order"], string> = { created: "Newest first", changed: "Moved last" };
const SHOWN = [
  { done: false, name: "Open items" },
  { done: true, name: "Done items too" },
];

export function ViewMenu(props: {
  /** The button, which V presses. */
  button: RefObject<HTMLButtonElement | null>;
  view: SearchView;
  onView: (change: Partial<SearchView>) => void;
}) {
  const { button, view, onView } = props;
  const item = (name: string, on: boolean, change: Partial<SearchView>) => (
    <MenuItem
      key={name}
      className="kd-ctx-item"
      value={name}
      label={name}
      aria-current={on || undefined}
      onSelect={() => onView(change)}
    >
      <span>{name}</span>
      {on && <span aria-hidden="true">✓</span>}
    </MenuItem>
  );
  const title = (words: string) => (
    <p className="kd-ctx-title" aria-hidden="true">
      {words}
    </p>
  );
  return (
    <Menu>
      <MenuTrigger ref={button} className="kd-button" data-variant="secondary">
        <span>
          {ORDERS[view.order]}, {view.done ? "open and done" : "open items"}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
        <Kbd keys={useKeys()("devops.itemsView")} />
      </MenuTrigger>
      <MenuContent className="kd-ctx" aria-label="View" align="end" sideOffset={4}>
        {title("Order")}
        {(["created", "changed"] as const).map((order) => item(ORDERS[order], view.order === order, { order }))}
        <MenuSeparator className="kd-ctx-rule" />
        {title("Show")}
        {SHOWN.map(({ done, name }) => item(name, view.done === done, { done }))}
      </MenuContent>
    </Menu>
  );
}
