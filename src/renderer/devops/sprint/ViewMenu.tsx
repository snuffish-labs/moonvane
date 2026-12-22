// The View menu over a sprint (plan DO6, board sprint-view-menu): what its items are grouped by and which show.

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import type { SprintGroup, SprintLook } from "../../../shared/settings.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import type { Outlook } from "./progress.js";

export const FIRST_LOOK: SprintLook = { group: "progress", mine: false, done: true, bugsOnly: false };

/** V opens the menu inside `view`; whether `e` was that. */
export function viewKey(e: KeyboardEvent, view: HTMLElement): boolean {
  if (e.key !== "v" || e.metaKey || e.ctrlKey || e.altKey) return false;
  const button = view.querySelector<HTMLElement>(".kd-sprint-look");
  if (!button) return false;
  e.preventDefault();
  button.click();
  return true;
}

const NAMES: readonly [SprintGroup, string][] = [
  ["progress", "Progress"],
  ["person", "Person"],
  ["epic", "Epic"],
  ["type", "Type"],
];

const Check = () => <span aria-hidden="true">✓</span>;

function Show(props: { name: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <MenuCheckboxItem
      className="kd-ctx-item"
      value={props.name}
      checked={props.on}
      onCheckedChange={(on) => props.onChange(on)}
    >
      <span>{props.name}</span>
      {props.on && <Check />}
    </MenuCheckboxItem>
  );
}

export function ViewMenu(props: {
  look: SprintLook;
  onLook: (look: SprintLook) => void;
  /** Whose sprint it is: the look is remembered for the team. */
  team: string;
  /** The sprint by its progress, before the look changes it. */
  outlook: Outlook;
  /** Whether Only mine is a choice, as it is for Everyone and Mine beside the menu. */
  whose: boolean;
}) {
  const { look, onLook, team, outlook, whose } = props;
  const filtered = look.bugsOnly || !look.done;
  const titles = [...outlook.groups.map((g) => g.title), ...(outlook.folded.length > 0 ? ["Done"] : [])];
  const about = titles.map((t, at) => (at === 0 ? t : t.toLowerCase())).join(", ");
  return (
    <Menu>
      <MenuTrigger className="kd-button kd-sprint-look" data-variant="secondary">
        <span>
          Group by {look.group}
          {filtered && ", filtered"}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
        <Kbd keys="V" />
      </MenuTrigger>
      <MenuContent className="kd-ctx kd-sprint-look-menu" align="end" sideOffset={4} aria-label="View">
        <MenuRadioGroup<SprintGroup> value={look.group} onValueChange={(group) => onLook({ ...look, group })}>
          <MenuGroupLabel className="kd-ctx-title">Group by</MenuGroupLabel>
          {NAMES.map(([group, name]) => (
            <MenuRadioItem key={group} className="kd-ctx-item" value={group} label={name}>
              <span>
                {name}
                {group === "progress" && <small className="kd-sprint-about">{about}</small>}
              </span>
              {look.group === group && <Check />}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator className="kd-ctx-rule" />
        <MenuGroup>
          <MenuGroupLabel className="kd-ctx-title">Show</MenuGroupLabel>
          {whose && <Show name="Only mine" on={look.mine} onChange={(mine) => onLook({ ...look, mine })} />}
          <Show name="Done items" on={look.done} onChange={(done) => onLook({ ...look, done })} />
          <Show name="Bugs only" on={look.bugsOnly} onChange={(bugsOnly) => onLook({ ...look, bugsOnly })} />
        </MenuGroup>
        <p className="kd-sprint-menu-note">Remembered for {team}</p>
      </MenuContent>
    </Menu>
  );
}
