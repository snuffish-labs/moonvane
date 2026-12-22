// The sprint as a board (plan DO7; boards sprint-board, sprint-board-scrum, sprint-board-custom): its tasks in the
// columns of the team's own taskboard. Nothing moves here yet: a task opens its page.

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { BoardGroup } from "../../../shared/settings.js";
import type { Place } from "../place.js";
import { boardOf, type Column } from "./board-columns.js";
import { asksFor } from "./keys.js";
import { TaskCard } from "./TaskCard.js";
import "./board.css";

/** From here on every column stands beside the others, and what is done shows. */
const ULTRAWIDE = "(min-width: 2200px)";

function useUltrawide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(ULTRAWIDE).matches);
  useEffect(() => {
    const query = window.matchMedia(ULTRAWIDE);
    const changed = () => setWide(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return wide;
}

type Shown = {
  organization: string;
  picked: string | undefined;
  onPick: (id: number) => void;
  onOpen: (task: SprintWork) => void;
};

function ColumnTile({ name, groups, count, organization, picked, onPick, onOpen }: Column & Shown) {
  return (
    <section className="kd-board-column" aria-label={name}>
      <h3 className="kd-sprint-stage">
        {name} <span className="kd-list-number">{count}</span>
      </h3>
      <div className="kd-board-tasks" data-nav-list=".kd-list-title">
        {count === 0 && <p className="kd-sprint-none">Nothing here</p>}
        {groups.map((g) => (
          <div key={g.key} className="kd-board-group">
            {g.title && (
              <p className="kd-board-of" title={g.title}>
                {g.number !== null && <span className="kd-list-number">#{g.number}</span>} {g.title}
              </p>
            )}
            <ul>
              {g.tasks.map((t) => (
                <TaskCard
                  key={t.id}
                  organization={organization}
                  task={t}
                  picked={String(t.id) === picked}
                  onFocus={() => onPick(t.id)}
                  onOpen={() => {
                    onPick(t.id);
                    onOpen(t);
                  }}
                />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** H and L go to the task at the same height in the next column that has any. */
function sideways(e: KeyboardEvent<HTMLElement>): void {
  const asked = asksFor(e);
  if (!asked) return;
  // At the outermost column too: Settings › Vim may give a free H and L to the panes.
  e.preventDefault();
  const columns = [...e.currentTarget.querySelectorAll(".kd-board-column")]
    .map((c) => [...c.querySelectorAll<HTMLElement>(".kd-list-title")])
    .filter((c) => c.length > 0);
  const from = columns.findIndex((c) => c.some((t) => t === document.activeElement));
  const at = columns[from]?.findIndex((t) => t === document.activeElement) ?? 0;
  const to = columns[from + (asked === "open" ? 1 : -1)];
  to?.[Math.min(at, to.length - 1)]?.focus();
}

export function Board(props: {
  organization: string;
  sprint: Sprint;
  /** The items whose tasks show, in the backlog's order. */
  items: SprintItem[];
  mine: boolean;
  group: BoardGroup;
  /** How the sprint goes, as over its items. */
  lead: string;
  place: Place;
  onPlace: (change: (was: Place) => Partial<Place>) => void;
  onOpen: (task: SprintWork) => void;
}) {
  const { organization, sprint, items, mine, group, lead, place, onPlace, onOpen } = props;
  const wide = useUltrawide();
  const board = useRef<HTMLDivElement>(null);
  const doneShown = wide || place.doneShown;
  const { open, done, bare } = boardOf(sprint.columns, items, { mine, group });
  const shown = doneShown ? [...open, ...done] : open;
  const ids = shown.flatMap((c) => c.groups.flatMap((g) => g.tasks.map((t) => String(t.id))));
  const picked = place.picked !== null && ids.includes(place.picked) ? place.picked : ids[0];
  const folded = done.reduce((sum, c) => sum + c.count, 0);
  const title = done.length === 1 ? done[0]?.name : "Done";
  // What was shown before took itself away as it brought the board.
  useEffect(() => {
    if (document.activeElement === document.body)
      board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  }, []);
  const [first, ...middle] = open;
  const tile = (c: Column) => (
    <ColumnTile
      key={c.name}
      {...c}
      organization={organization}
      picked={picked}
      onPick={(id) => onPlace(() => ({ picked: String(id) }))}
      onOpen={onOpen}
    />
  );
  const showDone = () => {
    const [to] = done.flatMap((c) => c.groups.flatMap((g) => g.tasks));
    onPlace(() => ({ doneShown: true, ...(to ? { picked: String(to.id) } : {}) }));
  };
  // Unfolding takes away the button that had focus: the first task it showed gets it.
  const unfolded = useRef(place.doneShown);
  useEffect(() => {
    if (place.doneShown && !unfolded.current)
      board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
    unfolded.current = place.doneShown;
  }, [place.doneShown]);
  return (
    <>
      <p className="kd-board-lead">
        <strong>{lead}</strong> {bare}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: H and L act on the task that has focus. */}
      <div
        ref={board}
        className="kd-board"
        data-middle={Math.min(middle.length, 3)}
        data-wide={wide || undefined}
        data-all={doneShown || undefined}
        onKeyDown={sideways}
      >
        {first && tile(first)}
        {middle.length > 0 && <div className="kd-board-middle">{middle.map(tile)}</div>}
        {doneShown
          ? done.map(tile)
          : done.length > 0 && (
              <button
                type="button"
                className="kd-board-fold"
                aria-label={`${title} ${folded}, show them`}
                onClick={showDone}
              >
                <span>{title}</span> <span className="kd-list-number">{folded}</span>
              </button>
            )}
      </div>
    </>
  );
}
