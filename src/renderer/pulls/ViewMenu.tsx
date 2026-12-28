// The View menu over the pull requests (plan PL6, board PL-view), and the chips that say what it leaves out.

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
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Check, ChevronDown, ChevronRight, X } from "lucide-react";
import type { ReactNode } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { useKeys } from "../bound-keys.js";
import { GROUPINGS, leftOut, type Only, PLAIN, SORTS, type View } from "./view.js";
import "./view-menu.css";

const Tick = () => (
  <span className="kd-view-tick">
    <MenuItemIndicator>
      <Check aria-hidden="true" />
    </MenuItemIndicator>
  </span>
);

function Choice<T extends string>(props: {
  title: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChoose: (value: T) => void;
}) {
  const { title, choices, value, onChoose } = props;
  return (
    <MenuGroup>
      <MenuGroupLabel className="kd-view-title">{title}</MenuGroupLabel>
      <MenuRadioGroup value={value} onValueChange={onChoose}>
        {choices.map((c) => (
          <MenuRadioItem key={c.value} className="kd-ctx-item" value={c.value} closeOnSelect={false}>
            <Tick />
            <span className="kd-ctx-label">{c.label}</span>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuGroup>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  const { label, checked, onChange } = props;
  return (
    <MenuCheckboxItem
      className="kd-ctx-item"
      value={label}
      checked={checked}
      onCheckedChange={onChange}
      closeOnSelect={false}
    >
      <Tick />
      <span className="kd-ctx-label">{label}</span>
    </MenuCheckboxItem>
  );
}

/** Lists one repository or person: a submenu to pick it from, then a ticked line that lets the others back in. */
function OnlyOne(props: { ask: string; one: Only | null; all: Only[]; onPick: (one: Only | null) => void }) {
  const { ask, one, all, onPick } = props;
  if (one)
    return <Toggle label={`Only ${one.name === "You" ? "yours" : one.name}`} checked onChange={() => onPick(null)} />;
  return (
    <MenuSub>
      <MenuSubTrigger className="kd-ctx-item">
        <span className="kd-view-tick" />
        <span className="kd-ctx-label">{ask}</span>
        <ChevronRight className="kd-ctx-chevron" aria-hidden="true" />
      </MenuSubTrigger>
      <MenuSubContent className="kd-ctx" sideOffset={4}>
        {all.map((o) => (
          <MenuItem key={o.id} className="kd-ctx-item" value={o.id} label={o.name} onSelect={() => onPick(o)}>
            <span className="kd-ctx-label">{o.name}</span>
          </MenuItem>
        ))}
      </MenuSubContent>
    </MenuSub>
  );
}

export function ViewMenu(props: {
  view: View;
  onView: (view: View) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  repositories: Only[];
  people: Only[];
}) {
  const { view, onView, open, onOpen, repositories, people } = props;
  const chips = useKeys();
  const set = (change: Partial<View>) => onView({ ...view, ...change });
  return (
    <Menu open={open} onOpenChange={onOpen}>
      <MenuTrigger className="kd-button kd-view-button" data-variant="secondary">
        <span data-long>{GROUPINGS.find((g) => g.value === view.group)?.button}</span>
        <span data-short>View</span>
        <ChevronDown aria-hidden="true" />
        <Kbd keys={chips("pulls.view")} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-view"
        aria-label="View"
        align="end"
        sideOffset={4}
        onKeyDown={(e) => {
          if (e.key === "Backspace") onView(PLAIN);
        }}
      >
        <Choice title="Group by" choices={GROUPINGS} value={view.group} onChoose={(group) => set({ group })} />
        <MenuSeparator className="kd-ctx-rule" />
        <Choice title="Sort inside a group" choices={SORTS} value={view.sort} onChoose={(sort) => set({ sort })} />
        <MenuSeparator className="kd-ctx-rule" />
        <MenuGroup>
          <MenuGroupLabel className="kd-view-title">Show</MenuGroupLabel>
          <Toggle label="Dependency updates" checked={view.updates} onChange={(updates) => set({ updates })} />
          <Toggle label="Drafts" checked={view.drafts} onChange={(drafts) => set({ drafts })} />
          <OnlyOne
            ask="Only one repository…"
            one={view.repository}
            all={repositories}
            onPick={(repository) => set({ repository, ...(!repository && { place: null }) })}
          />
          <OnlyOne ask="Only one person…" one={view.person} all={people} onPick={(person) => set({ person })} />
        </MenuGroup>
        <MenuSeparator className="kd-ctx-rule" />
        <MenuItem className="kd-ctx-item" value="reset" closeOnSelect={false} onSelect={() => onView(PLAIN)}>
          <span className="kd-view-tick" />
          <span className="kd-ctx-label">Back to how it was</span>
          <span className="kd-ctx-keys">⌫</span>
        </MenuItem>
        <p className="kd-view-note">Kept for the next time you open MoonVane.</p>
      </MenuContent>
    </Menu>
  );
}

/** What the view leaves out, each a chip that has it back; nothing when it shows everything. */
export function LeftOut({ view, onView }: { view: View; onView: (view: View) => void }): ReactNode {
  const out = leftOut(view);
  if (out.length === 0) return null;
  return (
    <ul className="kd-view-chips" aria-label="Left out by the view">
      {out.map((o) => (
        <li key={o.text}>
          <button type="button" className="kd-view-chip" title="Show the others too" onClick={() => onView(o.without)}>
            {o.text}
            <X aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
