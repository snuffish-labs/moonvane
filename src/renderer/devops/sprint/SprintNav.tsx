// The team's sprints over the one that shows (plan DO6; boards sprint-previous, sprint-next, sprint-picker): the one
// before and after, and a menu with them all.

import type { SprintName, SprintSize } from "@moonvane/azure-devops/protocol";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { errorText } from "../../error-text.js";
import { HelpMark } from "../../help/HelpMark.js";
import { saidBy } from "../WorkBand.js";
import { datesOf } from "./progress.js";
import { nameAt, type SprintState } from "./useSprint.js";

/** The sprint `by` steps from another in the team's list, if there is one. */
export const stepFrom = (sprints: SprintName[], from: SprintName, by: 1 | -1): SprintName | undefined =>
  sprints[sprints.findIndex((s) => s.id === from.id) + by];

/** `[` and `]` go to the sprint before and after; whether `e` was one of them. */
export function sprintKey(e: KeyboardEvent, state: SprintState, onGoTo: (id: string) => void): boolean {
  if ((e.key !== "[" && e.key !== "]") || e.metaKey || e.ctrlKey) return false;
  e.preventDefault();
  const at = nameAt(state);
  const to = at && stepFrom(state.read?.sprints ?? [], at, e.key === "[" ? -1 : 1);
  if (to) onGoTo(to.id);
  return true;
}

/** Sprints before the current one that the menu lists at first. */
const RECENT = 2;

/** The dates, and what the sprint holds once that is counted. */
function aboutOf(sprint: SprintName, size: SprintSize | undefined): string {
  const dates = datesOf(sprint) ?? "No dates";
  if (sprint.when === "current") return `${dates}, now`;
  if (!size) return dates;
  if (sprint.when === "past" && size.items > 0) return `${dates}, ${size.done} of ${size.items} done`;
  return `${dates}, ${size.items === 0 ? "no items" : size.items === 1 ? "1 item" : `${size.items} items`}`;
}

/** What each sprint holds, counted anew for those that show as the menu opens. */
function useSizes(ask: SprintBridge["sizes"]) {
  const [sizes, setSizes] = useState<Record<string, SprintSize>>({});
  const [error, setError] = useState<string | null>(null);
  const count = (sprints: readonly SprintName[]) => {
    const ids = sprints.filter((s) => s.when !== "current").map((s) => s.id);
    if (ids.length === 0) return;
    setError(null);
    ask(ids).then(
      (counted) => setSizes((was) => ({ ...was, ...counted })),
      (err: unknown) => setError(errorText(err)),
    );
  };
  return { sizes, error, count };
}

export function SprintNav(props: {
  sprints: SprintName[];
  at: SprintName;
  onGoTo: (id: string) => void;
  sizes: SprintBridge["sizes"];
}) {
  const { sprints, at, onGoTo } = props;
  const [before, after] = [stepFrom(sprints, at, -1), stepFrom(sprints, at, 1)];
  const dates = datesOf(at);
  const { sizes, error, count } = useSizes(props.sizes);
  const [older, setOlder] = useState(false);
  // Between two sprints the next one stands for now, and after the last one the end does.
  const notPast = sprints.findIndex((s) => s.when !== "past");
  const now = notPast === -1 ? sprints.length : notPast;
  // The sprint you are at is always listed.
  // The rest can be years of them, so they wait behind Older sprints and aren't counted.
  const first = Math.max(0, Math.min(now - RECENT, sprints.indexOf(at)));
  const listed = older ? sprints : sprints.slice(first);
  return (
    <div className="kd-sprint-nav">
      <Button
        variant="quiet"
        kbd="["
        aria-label="Previous sprint"
        disabled={!before}
        onClick={() => before && onGoTo(before.id)}
      >
        <span aria-hidden="true">‹</span>
      </Button>
      <Menu
        onOpenChange={(open) => {
          if (!open) return;
          setOlder(false);
          count(sprints.slice(first));
        }}
      >
        <MenuTrigger className="kd-button kd-sprint-name" data-variant="quiet" aria-label={`Sprint: ${at.name}`}>
          <span>{at.name}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </MenuTrigger>
        <MenuContent className="kd-ctx kd-sprint-menu" align="start" aria-label="Sprints">
          <p className="kd-ctx-title" aria-hidden="true">
            Sprints
          </p>
          {listed.toReversed().map((s) => (
            <MenuItem
              key={s.id}
              className="kd-ctx-item"
              value={s.id}
              label={s.name}
              aria-current={s.id === at.id || undefined}
              onSelect={() => onGoTo(s.id)}
            >
              <span>
                {s.name}
                <small className="kd-sprint-about">{aboutOf(s, sizes[s.id])}</small>
              </span>
              {s.id === at.id && <span aria-hidden="true">✓</span>}
            </MenuItem>
          ))}
          {error !== null && <p className="kd-sprint-menu-note">Couldn't count the items. {saidBy(error)}</p>}
          {!older && first > 0 && (
            <>
              <MenuSeparator className="kd-ctx-rule" />
              <MenuItem className="kd-ctx-item" value="older" closeOnSelect={false} onSelect={() => setOlder(true)}>
                <span>Older sprints…</span>
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {dates && <span className="kd-sprint-figure">{dates}</span>}
      <Button
        variant="quiet"
        kbd="]"
        aria-label="Next sprint"
        disabled={!after}
        onClick={() => after && onGoTo(after.id)}
      >
        <span aria-hidden="true">›</span>
      </Button>
      <HelpMark part="devops.sprint" />
    </div>
  );
}
