// The View menu over a sprint (plan DO6, board sprint-view-menu): what its items, or the tasks on its board, are
// grouped by and which show.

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
import type { BoardGroup, SprintGroup, SprintLook } from "../../../shared/settings.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { isKey, useKeys } from "../../bound-keys.js";
import type { Outlook } from "./progress.js";

export const FIRST_LOOK: SprintLook = {
  mode: "items",
  group: "progress",
  boardGroup: "item",
  mine: false,
  done: true,
  bugsOnly: false,
};

/** The board's key goes from the items to the board inside `view`, and back; whether `e` was that. */
export function modeKey(e: KeyboardEvent, view: HTMLElement): boolean {
  if (!isKey(e, "devops.board")) return false;
  const other = view.querySelector<HTMLElement>('.kd-sprint-mode [aria-checked="false"]');
  if (!other) return false;
  e.preventDefault();
  other.click();
  return true;
}

/** The View key opens the menu inside `view`; whether `e` was that. */
export function viewKey(e: KeyboardEvent, view: HTMLElement): boolean {
  if (!isKey(e, "devops.sprintView")) return false;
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

const BOARD_NAMES: readonly [BoardGroup, string][] = [
  ["item", "Item"],
  ["person", "Person"],
  ["nothing", "Nothing"],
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

function GroupBy<G extends string>(props: {
  names: readonly [G, string][];
  value: G;
  onChange: (group: G) => void;
  /** What a group holds, under its name. */
  about?: Partial<Record<G, string>>;
}) {
  const { names, value, onChange, about } = props;
  return (
    <MenuRadioGroup<G> value={value} onValueChange={onChange}>
      <MenuGroupLabel className="kd-ctx-title">Group by</MenuGroupLabel>
      {names.map(([group, name]) => (
        <MenuRadioItem key={group} className="kd-ctx-item" value={group} label={name}>
          <span>
            {name}
            {about?.[group] && <small className="kd-sprint-about">{about[group]}</small>}
          </span>
          {value === group && <Check />}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

export function ViewMenu(props: {
  look: SprintLook;
  onLook: (look: SprintLook) => void;
  /** Whose sprint it is: the look is remembered for the team. */
  team: string;
  /** The sprint by its progress, before the look changes it. */
  outlook: Outlook;
  /** Only the current sprint has a board, and asks whose items show. */
  current: boolean;
}) {
  const { look, onLook, team, outlook, current } = props;
  const board = current && look.mode === "board";
  const filtered = !board && (look.bugsOnly || !look.done);
  const titles = [...outlook.groups.map((g) => g.title), ...(outlook.folded.length > 0 ? ["Done"] : [])];
  const about = titles.map((t, at) => (at === 0 ? t : t.toLowerCase())).join(", ");
  return (
    <Menu>
      <MenuTrigger className="kd-button kd-sprint-look" data-variant="secondary">
        <span>
          {board && look.boardGroup === "nothing" ? "Not grouped" : `Group by ${board ? look.boardGroup : look.group}`}
          {filtered && ", filtered"}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
        <Kbd keys={useKeys()("devops.sprintView")} />
      </MenuTrigger>
      <MenuContent className="kd-ctx kd-sprint-look-menu" align="end" sideOffset={4} aria-label="View">
        {board ? (
          <GroupBy
            names={BOARD_NAMES}
            value={look.boardGroup}
            onChange={(boardGroup) => onLook({ ...look, boardGroup })}
          />
        ) : (
          <GroupBy
            names={NAMES}
            value={look.group}
            onChange={(group) => onLook({ ...look, group })}
            about={{ progress: about }}
          />
        )}
        <MenuSeparator className="kd-ctx-rule" />
        <MenuGroup>
          <MenuGroupLabel className="kd-ctx-title">Show</MenuGroupLabel>
          {current && <Show name="Only mine" on={look.mine} onChange={(mine) => onLook({ ...look, mine })} />}
          {!board && (
            <>
              <Show name="Done items" on={look.done} onChange={(done) => onLook({ ...look, done })} />
              <Show name="Bugs only" on={look.bugsOnly} onChange={(bugsOnly) => onLook({ ...look, bugsOnly })} />
            </>
          )}
        </MenuGroup>
        <p className="kd-sprint-menu-note">Remembered for {team}</p>
      </MenuContent>
    </Menu>
  );
}
