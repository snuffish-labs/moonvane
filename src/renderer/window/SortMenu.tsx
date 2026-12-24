import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ArrowDownWideNarrow } from "lucide-react";
import type { Sort } from "./row-order.js";

const SORTS: readonly [Sort, string][] = [
  ["own", "Your order"],
  ["recent", "Recent activity"],
];

/** The button at the heading of WORKSPACES that picks how the rows are sorted. */
export function SortMenu({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }) {
  return (
    <Menu>
      <MenuTrigger
        className="kd-sidebar-sort"
        aria-label="Sort workspaces"
        title="Sort workspaces"
        data-sorted={sort === "own" ? undefined : ""}
      >
        <ArrowDownWideNarrow aria-hidden="true" />
      </MenuTrigger>
      <MenuContent className="kd-ctx" aria-label="Sort workspaces" align="start" sideOffset={4}>
        <MenuRadioGroup<Sort> value={sort} onValueChange={onSort}>
          {SORTS.map(([value, name]) => (
            <MenuRadioItem key={value} className="kd-ctx-item" value={value} label={name} closeOnSelect>
              <span>{name}</span>
              {value === sort && <span aria-hidden="true">✓</span>}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
