// The team's sprints over the one that shows (plan DO6; boards sprint-previous, sprint-next, sprint-picker): the one
// before and after, and a menu with them all.

import type { SprintName } from "@moonvane/azure-devops/protocol";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronDown } from "lucide-react";
import { Button } from "../../../ui/components/Button.js";
import { datesOf } from "./progress.js";
import { nameAt, type SprintState } from "./useSprint.js";

/** The sprint `by` steps from another in the team's list, if there is one. */
const stepFrom = (sprints: SprintName[], from: SprintName, by: 1 | -1): SprintName | undefined =>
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

function aboutOf(sprint: SprintName): string {
  const dates = datesOf(sprint) ?? "No dates";
  return sprint.when === "current" ? `${dates}, now` : dates;
}

export function SprintNav(props: { sprints: SprintName[]; at: SprintName; onGoTo: (id: string) => void }) {
  const { sprints, at, onGoTo } = props;
  const [before, after] = [stepFrom(sprints, at, -1), stepFrom(sprints, at, 1)];
  const dates = datesOf(at);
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
      <Menu>
        <MenuTrigger className="kd-button kd-sprint-name" data-variant="quiet" aria-label={`Sprint: ${at.name}`}>
          <span>{at.name}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </MenuTrigger>
        <MenuContent className="kd-ctx kd-sprint-menu" align="start" aria-label="Sprints">
          <p className="kd-ctx-title" aria-hidden="true">
            Sprints
          </p>
          {sprints.toReversed().map((s) => (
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
                <small className="kd-sprint-about">{aboutOf(s)}</small>
              </span>
              {s.id === at.id && <span aria-hidden="true">✓</span>}
            </MenuItem>
          ))}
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
    </div>
  );
}
