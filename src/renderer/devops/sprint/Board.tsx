// The sprint as a board (plan DO7; boards sprint-board, sprint-board-scrum, sprint-board-custom): its tasks in the
// columns of the team's own taskboard. A task opens its page; M moves the picked one (plan DO12, board
// sprint-board-move), which stays where it is until Azure DevOps has taken it.

import { type Sprint, type SprintItem, type SprintWork, UNREACHABLE } from "@moonvane/azure-devops/protocol";
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import type { BoardGroup } from "../../../shared/settings.js";
import { errorText } from "../../window/actions.js";
import { MoveMenu, useChangeSheet } from "../item/Move.js";
import type { Place } from "../place.js";
import { boardOf, type Column } from "./board-columns.js";
import { asksFor } from "./keys.js";
import { TaskCard } from "./TaskCard.js";
import { TaskPanel } from "./TaskPanel.js";
import "./board.css";

const isOffline = (err: unknown) => errorText(err) === UNREACHABLE;

/** From here on every column stands beside the others, and what is done shows. */
const ULTRAWIDE = "(min-width: 2200px)";
/** From here on the picked task stands beside the columns. */
const BESIDE = "(min-width: 1440px)";

function useWindow(width: string): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(width).matches);
  useEffect(() => {
    const query = window.matchMedia(width);
    const changed = () => setWide(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [width]);
  return wide;
}

export type Sending = {
  items: Pick<
    ItemsBridge,
    "read" | "known" | "check" | "states" | "sprints" | "move" | "edit" | "split" | "teammates" | "createTasks"
  >;
  /** A task may have moved, or be new. */
  onSent: () => void;
  onLate: (why: string) => void;
};

/** M on the picked task, whose item is read only then. */
function MoveTask(props: Pick<ComponentProps<typeof MoveMenu>, "items" | "load" | "onPick" | "onClosed">) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: only keeps a click in the menu from opening the task.
    <span className="kd-board-move" onClick={(e) => e.stopPropagation()}>
      <MoveMenu button={button} {...props}>
        Move
      </MoveMenu>
    </span>
  );
}

type Shown = {
  organization: string;
  picked: string | undefined;
  onPick: (id: number) => void;
  onOpen: (task: SprintWork) => void;
  /** What moves a task, on its card; null while the panel has it. */
  move: ((id: number) => ReactNode) | null;
};

function ColumnTile({ name, groups, count, organization, picked, onPick, onOpen, move }: Column & Shown) {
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
                  move={String(t.id) === picked && move?.(t.id)}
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

/** H and L go to the task at the same height in the next column that has any, and M moves the one you are on. */
function onBoardKey(e: KeyboardEvent<HTMLElement>): void {
  // The menu and the sheet of a move have keys of their own.
  if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
  if (e.key === "m" && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    // On its card, or in the panel beside the columns.
    e.currentTarget.parentElement?.querySelector<HTMLElement>(".kd-board-move > button")?.click();
    return;
  }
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
  onOpen: (item: Pick<SprintWork, "id" | "title">) => void;
  sending: Sending;
  readAt: string;
}) {
  const { organization, sprint, items, mine, group, lead, place, onPlace, onOpen, sending, readAt } = props;
  const beside = useWindow(BESIDE);
  const wide = useWindow(ULTRAWIDE);
  const board = useRef<HTMLDivElement>(null);
  const doneShown = wide || place.doneShown;
  const { open, done, bare } = boardOf(sprint.columns, items, { mine, group });
  const shown = doneShown ? [...open, ...done] : open;
  const tasks = shown.flatMap((c) => c.groups.flatMap((g) => g.tasks));
  const ids = tasks.map((t) => String(t.id));
  const picked = place.picked !== null && ids.includes(place.picked) ? place.picked : ids[0];
  const task = beside && tasks.find((t) => String(t.id) === picked);
  const folded = done.reduce((sum, c) => sum + c.count, 0);
  const title = done.length === 1 ? done[0]?.name : "Done";
  const toPicked = useCallback(
    () => board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  // What was shown before took itself away as it brought the board.
  useEffect(() => {
    if (document.activeElement === document.body) toPicked();
  }, [toPicked]);
  // Over the whole board, so a read that puts the task in another column leaves the sheet as it is.
  const { ask, sheet } = useChangeSheet({
    items: sending.items,
    onChanged: (item) => {
      sending.onSent();
      // Main moves only an item it has read with this sign-in, so Try again needs it read.
      sending.items.read(item).catch((err: unknown) => {
        // Without network the move waits, which the DevOps area shows.
        if (!isOffline(err)) sending.onLate(`Couldn't read #${item.id} again: ${errorText(err)}`);
      });
    },
    onLate: sending.onLate,
    onClosed: toPicked,
  });
  const move = (id: number) => (
    <MoveTask
      items={sending.items}
      load={() =>
        sending.items.read({ organization, id }).catch(async (err: unknown) => {
          // Without network it moves from what was last read of it, and Azure DevOps refuses it if that is old.
          const known = isOffline(err) ? await sending.items.known({ organization, id }) : null;
          if (known) return known.item;
          throw err;
        })
      }
      onPick={ask}
      onClosed={toPicked}
    />
  );
  const [first, ...middle] = open;
  const tile = (c: Column) => (
    <ColumnTile
      key={c.name}
      {...c}
      organization={organization}
      picked={picked}
      onPick={(id) => onPlace(() => ({ picked: String(id) }))}
      onOpen={onOpen}
      move={task ? null : move}
    />
  );
  const showDone = () => {
    const [to] = done.flatMap((c) => c.groups.flatMap((g) => g.tasks));
    onPlace(() => ({ doneShown: true, ...(to ? { picked: String(to.id) } : {}) }));
  };
  // Unfolding takes away the button that had focus: the first task it showed gets it.
  const unfolded = useRef(place.doneShown);
  useEffect(() => {
    if (place.doneShown && !unfolded.current) toPicked();
    unfolded.current = place.doneShown;
  }, [place.doneShown, toPicked]);
  return (
    <>
      <p className="kd-board-lead">
        <strong>{lead}</strong> {bare}
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: H, L and M act on the task that has focus. */}
      <div
        ref={board}
        className="kd-board"
        data-middle={Math.min(middle.length, 3)}
        data-wide={wide || undefined}
        data-all={doneShown || undefined}
        onKeyDown={onBoardKey}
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
      {task && (
        <TaskPanel
          key={task.id}
          {...{ organization, task, readAt, onOpen }}
          items={sending.items}
          move={move(task.id)}
          onRest={toPicked}
        />
      )}
      {sheet}
    </>
  );
}
