import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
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
        {/* Drawn here as the sidebar's other icons are: lucide-react would add 3 kB to the window's first paint. */}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m3 16 4 4 4-4M7 20V4M11 4h10M11 8h7M11 12h4" />
        </svg>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label="Sort workspaces"
        align="start"
        sideOffset={4}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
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
