import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import type { Grouping, RowOrder, Sort } from "./row-order.js";

const GROUPINGS: readonly [Grouping, string][] = [
  ["none", "Nothing"],
  ["project", "Project"],
];
const SORTS: readonly [Sort, string][] = [
  ["own", "Your order"],
  ["recent", "Recent activity"],
];

function Choice<T extends string>(props: {
  title: string;
  choices: readonly (readonly [T, string])[];
  value: T;
  onChoose: (value: T) => void;
}) {
  const { title, choices, value, onChoose } = props;
  return (
    <MenuGroup>
      <MenuGroupLabel className="kd-view-title">{title}</MenuGroupLabel>
      <MenuRadioGroup<T> value={value} onValueChange={onChoose}>
        {choices.map(([value, name]) => (
          <MenuRadioItem key={value} className="kd-ctx-item" value={value} label={name} closeOnSelect={false}>
            <span className="kd-view-tick">
              <MenuItemIndicator>
                <svg viewBox="0 0 24 24" aria-hidden="true" className="kd-sidebar-view-icon">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </MenuItemIndicator>
            </span>
            <span className="kd-ctx-label">{name}</span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuGroup>
  );
}

type ViewProps = Pick<RowOrder, "sort" | "onSort" | "grouping" | "onGrouping">;

/** The button at the heading of WORKSPACES that picks how its rows are grouped and sorted (board WV-menu). */
export function ViewMenu({ sort, onSort, grouping, onGrouping }: ViewProps) {
  const reset = () => {
    onSort("own");
    onGrouping("none");
  };
  return (
    <Menu>
      <MenuTrigger
        className="kd-sidebar-view"
        aria-label="List view"
        title="List view"
        data-changed={sort === "own" ? undefined : ""}
      >
        {/* Drawn here as the sidebar's other icons are: lucide-react would add 3 kB to the window's first paint. */}
        <svg viewBox="0 0 24 24" aria-hidden="true" className="kd-sidebar-view-icon">
          <path d="M3 6h18M7 12h10M10 18h4" />
        </svg>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-view"
        aria-label="List view"
        align="start"
        sideOffset={4}
        onKeyDown={(e) => {
          if (e.key === "Backspace") reset();
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        <Choice title="Group by" choices={GROUPINGS} value={grouping} onChoose={onGrouping} />
        <MenuSeparator className="kd-ctx-rule" />
        <Choice title="Sort" choices={SORTS} value={sort} onChoose={onSort} />
        <MenuSeparator className="kd-ctx-rule" />
        <MenuItem className="kd-ctx-item" value="reset" closeOnSelect={false} onSelect={reset}>
          <span className="kd-view-tick" />
          <span className="kd-ctx-label">Back to how it was</span>
          <span className="kd-ctx-keys">⌫</span>
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
