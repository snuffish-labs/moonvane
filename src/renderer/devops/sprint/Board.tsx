// The sprint as a board (plan DO7 and BD; boards sprint-board, sprint-board-scrum, sprint-board-custom): its tasks in the
// columns of the team's own taskboard, side by side. A click shows a task beside them, ↵ opens its page, and M moves the
// picked one (plan DO12, board sprint-board-move), which stays where it is until Azure DevOps has taken it.

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, useCallback, useEffect, useRef } from "react";
import type { BoardGroup } from "../../../shared/settings.js";
import { isKey } from "../../bound-keys.js";
import { Folded } from "../../find/unfold.js";
import { Chevron } from "../../list/ListGroup.js";
import { useWindow } from "../../list/room.js";
import { ItemPanel } from "../ItemPanel.js";
import { type Sending, useMoves } from "../moves.js";
import type { Place } from "../place.js";
import { StateRing } from "../StateRing.js";
import { boardOf, type Card, type Column } from "./board-columns.js";
import { asksFor } from "./keys.js";
import { taskStill } from "./progress.js";
import { Blocked, Person, TaskCard } from "./TaskCard.js";
import "./board.css";

/** From here on what is done shows beside the other columns. */
const ULTRAWIDE = "(min-width: 2200px)";
/** From here on a click shows its task beside the columns; in a narrower window it opens the page. */
const BESIDE = "(min-width: 1440px)";

type Shown = {
  organization: string;
  picked: string | undefined;
  onPick: (id: number) => void;
  onOpen: (task: SprintWork) => void;
  /** Shows a task beside the columns, where the window has room. */
  onBeside: ((id: number) => void) | undefined;
  stillOf: (task: SprintWork) => number | null;
  bareShown: boolean;
  onBare: (column: Column) => void;
};

/** "3 items without tasks", and the states they are in. */
function bareOf(items: SprintItem[]): [string, string] {
  const states = [...new Set(items.map((i) => i.state))];
  const said = `${items.length} ${items.length === 1 ? "item" : "items"} without tasks`;
  return [said, states.length === 1 && items.length > 1 ? `all ${states[0]}` : states.join(", ")];
}

function ColumnTile(props: Column & Shown) {
  const { name, groups, count, bare, organization, picked, onPick, onOpen, onBeside, stillOf, bareShown, onBare } =
    props;
  const card = ({ task, item }: Card) => (
    <TaskCard
      key={task.id}
      organization={organization}
      task={task}
      of={item?.title ?? null}
      still={stillOf(task)}
      picked={String(task.id) === picked}
      onFocus={() => onPick(task.id)}
      onPick={onBeside && (() => onBeside(task.id))}
      onOpen={() => {
        onPick(task.id);
        onOpen(task);
      }}
    />
  );
  const [said, states] = bareOf(bare);
  const withoutTasks = () => (
    <div className="kd-board-group">
      <p className="kd-board-of">Without tasks</p>
      <ul>{bare.map((item) => card({ task: item, item: null }))}</ul>
    </div>
  );
  return (
    <section
      className="kd-board-column"
      aria-label={name}
      data-empty={(count === 0 && bare.length === 0) || undefined}
      data-nav-list=".kd-list-title, .kd-board-bare"
    >
      <h3 className="kd-sprint-stage">
        <span>{name}</span> <span className="kd-list-number">{count}</span>
      </h3>
      {/* An empty column is its name and its count, on a narrow strip. */}
      {(count > 0 || (bareShown && bare.length > 0)) && (
        <div className="kd-board-tasks">
          {groups.map((g) => (
            <div key={g.key} className="kd-board-group">
              {g.title && <p className="kd-board-of">{g.title}</p>}
              <ul>{g.cards.map(card)}</ul>
            </div>
          ))}
          {bareShown && bare.length > 0 && withoutTasks()}
        </div>
      )}
      {!bareShown && bare.length > 0 && (
        <Folded open={false} onUnfold={() => onBare(props)}>
          {withoutTasks}
        </Folded>
      )}
      {bare.length > 0 && (
        <button type="button" className="kd-board-bare" aria-expanded={bareShown} onClick={() => onBare(props)}>
          <Chevron open={bareShown} />
          <strong>{said}</strong>
          <span>{states}</span>
        </button>
      )}
    </section>
  );
}

/** H and L go to the task at the same height in the next column that has any, and `onMove` moves the one you are on. */
function onBoardKey(e: KeyboardEvent<HTMLElement>, onMove: () => void): void {
  // The menu and the sheet of a move have keys of their own.
  if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
  if (isKey(e.nativeEvent, "devops.move") && !e.repeat) {
    // The line of items without tasks is no task: stop the event before ItemPanel's window listener opens Move.
    if (e.target instanceof Element && e.target.closest(".kd-board-bare")) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    onMove();
    return;
  }
  const asked = asksFor(e);
  if (!asked) return;
  // At the outermost column too: Settings › Vim may give a free H and L to the panes.
  e.preventDefault();
  const columns = [...e.currentTarget.querySelectorAll(".kd-board-column")]
    .map((c) =>
      [...c.querySelectorAll<HTMLElement>(".kd-list-title, .kd-board-bare")].filter((t) => !t.closest("[hidden]")),
    )
    .filter((c) => c.length > 0);
  const from = columns.findIndex((c) => c.some((t) => t === document.activeElement));
  const at = columns[from]?.findIndex((t) => t === document.activeElement) ?? 0;
  const to = columns[from + (asked === "open" ? 1 : -1)];
  to?.[Math.min(at, to.length - 1)]?.focus();
}

/** Who has the picked task, as the sprint says before the task is read. */
function Has({ task: { assigned, blocked } }: { task: SprintWork }) {
  return (
    <>
      {assigned ? (
        <>
          <Person person={assigned} />
          <span aria-hidden="true">{assigned.me ? "You" : assigned.name}</span>
        </>
      ) : (
        "Nobody has it"
      )}
      {blocked && <Blocked />}
    </>
  );
}

export function Board(props: {
  organization: string;
  sprint: Sprint;
  /** The items whose tasks show, in the backlog's order. */
  items: SprintItem[];
  mine: boolean;
  group: BoardGroup;
  now: number;
  place: Place;
  onPlace: (change: (was: Place) => Partial<Place>) => void;
  onOpen: (...items: Pick<SprintWork, "id" | "title">[]) => void;
  sending: Sending;
  readAt: string;
}) {
  const { organization, sprint, items, mine, group, now, place, onPlace, onOpen, sending, readAt } = props;
  const room = useWindow(BESIDE);
  const wide = useWindow(ULTRAWIDE);
  const board = useRef<HTMLDivElement>(null);
  const doneShown = wide || place.doneShown;
  const { open, done } = boardOf(sprint.columns, items, { mine, group });
  const shown = doneShown ? [...open, ...done] : open;
  const tasks = shown.flatMap((c) => [
    ...c.groups.flatMap((g) => g.cards.map((card) => card.task)),
    ...(place.bareShown ? c.bare : []),
  ]);
  const ids = tasks.map((t) => String(t.id));
  const picked = place.picked !== null && ids.includes(place.picked) ? place.picked : ids[0];
  const pickedTask = tasks.find((t) => String(t.id) === picked);
  const beside = room && place.besideShown ? pickedTask : undefined;
  // What is behind the fold: the finished tasks, and the finished items without any.
  const folded = done.reduce((sum, c) => sum + c.count + c.bare.length, 0);
  const title = done.length === 1 ? done[0]?.name : "Done";
  const toPicked = useCallback(
    () => board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  // Over the whole board, so a read that puts the task in another column leaves the sheet as it is.
  const { moveNow, sheet } = useMoves(sending, toPicked);
  const onMove = () => {
    // The panel has a button for it, which its menu opens from.
    const button = board.current?.parentElement?.querySelector<HTMLElement>(".kd-item-panel .kd-board-move > button");
    if (button) button.click();
    else if (pickedTask)
      moveNow({ organization, id: pickedTask.id }, board.current?.querySelector(".kd-sprint-task[data-picked]"));
  };
  // Opening the line of a column moves to the first item it shows. Closing it leaves the focus on the line, and
  // a pick that it hides goes to the column's last task.
  const onBare = (c: Column) =>
    onPlace((was) => {
      if (!was.bareShown) return { bareShown: true, picked: String(c.bare[0]?.id) };
      const last = c.groups.at(-1)?.cards.at(-1)?.task;
      const hidden = shown.some((of) => of.bare.some((i) => String(i.id) === was.picked));
      return { bareShown: false, ...(hidden && last ? { picked: String(last.id) } : {}) };
    });
  const tile = (c: Column) => (
    <ColumnTile
      key={c.name}
      {...c}
      organization={organization}
      picked={picked}
      onPick={(id) => onPlace(() => ({ picked: String(id) }))}
      onOpen={onOpen}
      onBeside={room ? (id) => onPlace(() => ({ picked: String(id), besideShown: true })) : undefined}
      stillOf={(task) => taskStill(task, sprint.stillBefore, now)}
      bareShown={place.bareShown}
      onBare={onBare}
    />
  );
  const showDone = () => {
    const [card] = done.flatMap((c) => c.groups.flatMap((g) => g.cards));
    const [item] = done.flatMap((c) => c.bare);
    const to = card?.task ?? item;
    // What is done without a single task opens on its items.
    const bare = !card && item ? { bareShown: true } : {};
    onPlace(() => ({ doneShown: true, ...(to ? { picked: String(to.id) } : {}), ...bare }));
  };
  // Unfolding takes away the button that had focus, and opening a line shows items under it: the first one shown
  // gets the focus.
  const unfolded = useRef([place.doneShown, place.bareShown]);
  useEffect(() => {
    const [done, bare] = unfolded.current;
    unfolded.current = [place.doneShown, place.bareShown];
    // ⌘F opened it, and goes on.
    if (document.activeElement?.closest(".kd-find")) return;
    if (place.doneShown && !done) toPicked();
    // The items stand under the tasks of their column, so the column scrolls to the first.
    if (place.bareShown && !bare) board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [place.doneShown, place.bareShown, toPicked]);
  // Coming back to the board, or a panel that takes its room, can leave the picked task's column out of sight.
  const besideShown = beside !== undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the panel is what narrows the board.
  useEffect(() => {
    const at = board.current?.querySelector(".kd-board-column:has(.kd-sprint-task[data-picked])");
    at?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [besideShown]);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: H, L and M act on the task that has focus. */}
      <div ref={board} className="kd-board" onKeyDown={(e) => onBoardKey(e, onMove)}>
        {open.map(tile)}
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
        {!doneShown && (
          <Folded open={false} onUnfold={showDone}>
            {() => done.map(tile)}
          </Folded>
        )}
      </div>
      {beside && (
        <ItemPanel
          key={beside.id}
          item={{ organization, id: beside.id, title: beside.title }}
          mark={<StateRing category={beside.category} size={14} />}
          who={<Has task={beside} />}
          onClose={() => onPlace(() => ({ besideShown: false }))}
          {...{ readAt, onOpen }}
        />
      )}
      {sheet}
    </>
  );
}
