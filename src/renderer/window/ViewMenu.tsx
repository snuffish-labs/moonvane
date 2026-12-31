import {
  Menu,
  MenuCheckboxItem,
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
import type { Grouping, RowOrder, Show, Sort } from "./row-order.js";

const GROUPINGS: readonly [Grouping, string][] = [
  ["none", "Nothing"],
  ["project", "Project"],
];
const SORTS: readonly [Sort, string][] = [
  ["own", "Your order"],
  ["recent", "Recent activity"],
];
const SHOWS: readonly [Show, string][] = [
  ["all", "All"],
  ["waiting", "Needs you"],
  ["working", "Working"],
  ["unsent", "Unsent changes"],
];
const ONLY: Record<Exclude<Show, "all">, string> = {
  waiting: "Only what needs you",
  working: "Only working",
  unsent: "Only unsent changes",
};

const Tick = () => (
  <span className="kd-view-tick">
    <MenuItemIndicator>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="kd-sidebar-view-icon">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    </MenuItemIndicator>
  </span>
);

function Choice<T extends string>(props: {
  title: string;
  choices: readonly (readonly [T, string])[];
  value: T;
  /** How many each choice is for, at the end of its line. */
  counts?: Record<T, number>;
  onChoose: (value: T) => void;
}) {
  const { title, choices, value, counts, onChoose } = props;
  return (
    <MenuGroup>
      <MenuGroupLabel className="kd-view-title">{title}</MenuGroupLabel>
      <MenuRadioGroup<T> value={value} onValueChange={onChoose}>
        {choices.map(([value, name]) => (
          <MenuRadioItem key={value} className="kd-ctx-item" value={value} label={name} closeOnSelect={false}>
            <Tick />
            <span className="kd-ctx-label">{name}</span>
            {counts && <span className="kd-view-count">{counts[value]}</span>}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuGroup>
  );
}

type ViewProps = Pick<
  RowOrder,
  "sort" | "onSort" | "grouping" | "onGrouping" | "show" | "onShow" | "counts" | "foldIdle" | "onFoldIdle"
>;

/** Opens Clear sessions, and counts what it would have ticked. */
export type Clear = { count: () => number; open: () => void };

/** A component of its own, so that it counts only while the menu is open. */
const ClearCount = ({ count }: Pick<Clear, "count">) => <span className="kd-view-count">{count()}</span>;

/** The button at the heading of WORKSPACES that picks how its rows are grouped and sorted, and which show (board WV-menu), and clears the sessions you are done with (SU-clear-menu). */
export function ViewMenu({ clear, ...props }: ViewProps & { clear: Clear }) {
  const { sort, onSort, grouping, onGrouping, show, onShow, counts, foldIdle, onFoldIdle } = props;
  const reset = () => {
    onSort("own");
    onGrouping("none");
    onShow("all");
    onFoldIdle(true);
  };
  return (
    <Menu>
      <MenuTrigger
        className="kd-sidebar-view"
        aria-label="List view"
        title="List view"
        data-changed={sort === "own" && show === "all" ? undefined : ""}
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
        <Choice title="Show" choices={SHOWS} value={show} counts={counts} onChoose={onShow} />
        <MenuSeparator className="kd-ctx-rule" />
        <MenuCheckboxItem
          className="kd-ctx-item"
          value="idle"
          checked={foldIdle}
          onCheckedChange={onFoldIdle}
          closeOnSelect={false}
        >
          <Tick />
          <span className="kd-ctx-label">Fold away idle for a day</span>
        </MenuCheckboxItem>
        <MenuItem className="kd-ctx-item" value="reset" closeOnSelect={false} onSelect={reset}>
          <span className="kd-view-tick" />
          <span className="kd-ctx-label">Back to how it was</span>
          <span className="kd-ctx-keys">⌫</span>
        </MenuItem>
        <MenuSeparator className="kd-ctx-rule" />
        <MenuItem className="kd-ctx-item" value="clear" onSelect={clear.open}>
          <span className="kd-view-tick" />
          <span className="kd-ctx-label">Clear sessions…</span>
          <ClearCount count={clear.count} />
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Says that the list leaves some out, and lists them all again (board WV-filter). */
export function OnlySome({ show, onShow }: Pick<ViewProps, "show" | "onShow">) {
  if (show === "all") return null;
  return (
    <div className="kd-sidebar-only">
      <button type="button" title="Show all" onClick={() => onShow("all")}>
        <span>{ONLY[show]}</span>
        <svg viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-view-icon">
          <path d="M3.500 3.500l7 7M10.500 3.500l-7 7" />
        </svg>
      </button>
    </div>
  );
}
