// The sprint as a board (plan DO7 and BD; boards sprint-board, sprint-board-scrum, sprint-board-custom): its tasks in the
// columns of the team's own taskboard, side by side. A click shows a task beside them, ↵ opens its page, and M moves the
// picked one (plan DO12, board sprint-board-move), which stays where it is until Azure DevOps has taken it. A card dropped
// in another column goes there at once (plan BD2, boards sprint-board-drag, sprint-board-dropped, sprint-board-refused).

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import type { BoardGroup } from "../../../shared/settings.js";
import { Button } from "../../../ui/components/Button.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { Folded } from "../../find/unfold.js";
import { isMac, modKey, windowKey } from "../../keys.js";
import { Chevron } from "../../list/ListGroup.js";
import { useWindow } from "../../list/room.js";
import { ItemPanel } from "../ItemPanel.js";
import { type Sending, useMoves } from "../moves.js";
import { pressedIn } from "../ours.js";
import type { Place } from "../place.js";
import { StateRing } from "../StateRing.js";
import { boardOf, type Card, type Column } from "./board-columns.js";
import { type Lighted, useDrag } from "./drag.js";
import { type NotMoved, type Said, useDrops, withPlaced } from "./drops.js";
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
  onBeside: ((task: SprintWork) => void) | undefined;
  stillOf: (task: SprintWork) => number | null;
  bareShown: boolean;
  onBare: (column: Column) => void;
  drag: ReturnType<typeof useDrag>;
  /** Whether a task can be dragged now. */
  canDrag: (task: SprintWork) => boolean;
  notMoved: NotMoved | null;
  onFill: (one: NotMoved) => void;
};

/** "3 items without tasks", and the states they are in. */
function bareOf(items: SprintItem[]): [string, string] {
  const states = [...new Set(items.map((i) => i.state))];
  const said = `${items.length} ${items.length === 1 ? "item" : "items"} without tasks`;
  return [said, states.length === 1 && items.length > 1 ? `all ${states[0]}` : states.join(", ")];
}

/** Under a card that Azure DevOps didn't move. */
function Refusal({ one, onFill }: { one: NotMoved; onFill: (one: NotMoved) => void }) {
  const { asks, why, way } = one;
  const chips = useKeys();
  const named = new Intl.ListFormat("en").format(asks.map((a) => a.name));
  return (
    <div className="kd-board-refused">
      <p role="alert">
        {asks.length === 0 ? (
          why
        ) : (
          <>
            Not moved. Azure DevOps wants <strong>{named}</strong> filled in to go to {way.name}.
          </>
        )}
      </p>
      {asks.length > 0 && (
        <Button variant="secondary" kbd={chips("devops.move")} onClick={() => onFill(one)}>
          Fill it in
        </Button>
      )}
    </div>
  );
}

const whyOf = (lit: Lighted["lit"]) => (lit?.as === "no" ? lit.why : null);

/** `landing`: the column's cards with the dragged one among them, while it is over the column. */
function ColumnTile(props: Column & Shown & { landing: Column["groups"] | null }) {
  const { name, count, bare, organization, picked, onPick, onOpen, onBeside, stillOf, bareShown, onBare } = props;
  const { drag, landing, notMoved } = props;
  const { lit, on } = drag.target([name]);
  const groups = landing ?? props.groups;
  const card = ({ task, item }: Card) =>
    landing && task.id === drag.dragged?.task.id ? (
      <li key={task.id} className="kd-board-slot" style={{ blockSize: drag.dragged.height }} />
    ) : (
      <TaskCard
        key={task.id}
        drag={props.canDrag(task) ? drag.source(task) : undefined}
        away={task.id === drag.dragged?.task.id}
        organization={organization}
        task={task}
        of={item?.title ?? null}
        still={stillOf(task)}
        picked={String(task.id) === picked}
        onFocus={() => onPick(task.id)}
        onPick={onBeside && (() => onBeside(task))}
        onOpen={() => {
          onPick(task.id);
          onOpen(task);
        }}
      >
        {notMoved?.task.id === task.id && <Refusal one={notMoved} onFill={props.onFill} />}
      </TaskCard>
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
      data-lit={lit?.as}
      {...on}
    >
      <h3 className="kd-sprint-stage">
        <span>{name}</span> <span className="kd-list-number">{count}</span>
        {whyOf(lit) && <span className="kd-board-why">{whyOf(lit)}</span>}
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

/** The column that has the picked task's card. */
const columnOf = (columns: Column[], picked: string | undefined) =>
  columns.find((c) =>
    [...c.groups.flatMap((g) => g.cards.map((card) => card.task)), ...c.bare].some((t) => String(t.id) === picked),
  )?.name;

/** Keeps the picked task's column in sight as the task moves to another one and as the board gets narrower. */
function useColumnInSight(board: RefObject<HTMLElement | null>, column: string | undefined) {
  const toColumn = useCallback(() => {
    const at = board.current?.querySelector(".kd-board-column:has(.kd-sprint-task[data-picked])");
    at?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [board]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the task went to this column.
  useEffect(toColumn, [column]);
  useEffect(() => {
    if (!board.current) return;
    const resized = new ResizeObserver(toColumn);
    resized.observe(board.current);
    return () => resized.disconnect();
  }, [board, toColumn]);
}

/** The move key with the focus nowhere, as after a click beside the cards: the picked task still has its outline. */
function useMoveKey(board: RefObject<HTMLElement | null>, onMove: () => void) {
  const move = useRef(onMove);
  move.current = onMove;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.repeat || !isKey(e, "devops.move") || !pressedIn(e, board.current)) return;
      e.preventDefault();
      move.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [board]);
}

/**
 * A click that opens the panel moves the columns, so the second click of a double-click lands on something else. It is
 * still for the task that the first was on, which the ref holds.
 */
function useSecondClick(onOpen: (task: SprintWork) => void) {
  const first = useRef<SprintWork | null>(null);
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.detail < 2) first.current = null;
      else if (first.current) e.stopPropagation();
    };
    const onDouble = (e: MouseEvent) => {
      if (!first.current) return;
      e.stopPropagation();
      open.current(first.current);
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("dblclick", onDouble, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("dblclick", onDouble, true);
    };
  }, []);
  return first;
}

/** The cards of the column under the dragged one as they will be with it there. */
function landingOf(
  { dragged, over }: ReturnType<typeof useDrag>,
  boardWith: (at: Parameters<typeof withPlaced>[1]) => ReturnType<typeof boardOf>,
): Column["groups"] | null {
  if (!dragged || !over) return null;
  const { open, done } = boardWith({ [dragged.task.id]: { column: over, state: dragged.task.state, sent: false } });
  return [...open, ...done].find((c) => c.name === over)?.groups ?? null;
}

/** Gives the card that was dropped or came back the focus, and shows where a dragged one lands in a long column. */
function useDropInSight(
  board: RefObject<HTMLElement | null>,
  at: { moved: string | number | undefined; over: string | null; toPicked: () => void },
) {
  const { moved, over, toPicked } = at;
  useEffect(() => {
    const at = document.activeElement;
    // While it was behind the fold, another card may have got the focus.
    if (moved !== undefined && (at === document.body || board.current?.contains(at))) toPicked();
  }, [board, moved, toPicked]);
  useEffect(() => {
    if (over) board.current?.querySelector(".kd-board-slot")?.scrollIntoView({ block: "nearest" });
  }, [board, over]);
}

/** What is done, on a strip until you open it. */
function Fold(props: { title: string | undefined; folded: number; onShow: () => void } & Lighted) {
  const { title, folded, onShow, lit, on } = props;
  return (
    <button
      type="button"
      className="kd-board-fold"
      aria-label={`${title} ${folded}, show them`}
      onClick={onShow}
      data-lit={lit?.as}
      {...on}
    >
      <span>{title}</span> <span className="kd-list-number">{folded}</span>
      {lit?.as === "over" && <span className="kd-board-why">Drop to close it</span>}
    </button>
  );
}

/** How long a drop can be taken back, in ms. */
const UNDO_FOR = 10_000;

/** What a drop did, at the foot of the board, with ⌘Z to take it back. It stays while the pointer or the focus is on it. */
function Notice(props: { said: Said; board: RefObject<HTMLElement | null>; onSeen: () => void }) {
  const { text, undo } = props.said;
  const [held, setHeld] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => latest.current.onSeen(), UNDO_FOR);
    return () => clearTimeout(timer);
  }, [held]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { said, board } = latest.current;
      if (!said.undo || e.repeat || windowKey(e, isMac()) !== "z" || !pressedIn(e, board.current)) return;
      e.preventDefault();
      said.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only keeps the notice from going while you are on it.
    <div
      className="kd-board-notice"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span>{text}</span>
      {undo && (
        <Button variant="secondary" kbd={modKey(isMac(), "Z")} onClick={undo}>
          Undo
        </Button>
      )}
    </div>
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
  onDrop: SprintBridge["drop"];
  readAt: string;
}) {
  const { organization, sprint, mine, group, now, place, onPlace, onOpen, sending, readAt } = props;
  const room = useWindow(BESIDE);
  const wide = useWindow(ULTRAWIDE);
  const board = useRef<HTMLDivElement>(null);
  const doneShown = wide || place.doneShown;
  const toPicked = useCallback(
    () => board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  // Over the whole board, so a read that puts the task in another column leaves the sheet as it is.
  const { ask, moveNow, sheet } = useMoves(sending, toPicked);
  const onPick = (id: number) => onPlace(() => ({ picked: String(id) }));
  const drops = useDrops({
    ...{ organization, sprint, send: props.onDrop, sending, ask },
    // What is done stands behind the fold, where nobody would see why.
    onBack: ({ id, column }) =>
      onPlace(() => ({
        picked: String(id),
        ...(sprint.columns.some((c) => c.done && c.name === column) && { doneShown: true }),
      })),
  });
  const { placed, said, notMoved } = drops;
  const drag = useDrag({ sprint, onStart: (task) => onPick(task.id), onDrop: drops.drop });
  const { over } = drag;
  const items = withPlaced(props.items, placed);
  const { open, done } = boardOf(sprint.columns, items, { mine, group });
  const landing = landingOf(drag, (at) =>
    boardOf(sprint.columns, withPlaced(props.items, { ...placed, ...at }), { mine, group }),
  );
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
  const onMove = () => {
    if (notMoved && notMoved.asks.length > 0 && notMoved.task.id === pickedTask?.id) return drops.fill(notMoved);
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
      onPick={onPick}
      onOpen={onOpen}
      onBeside={
        room
          ? (task) => {
              if (!beside) opened.current = task;
              onPlace(() => ({ picked: String(task.id), besideShown: true }));
            }
          : undefined
      }
      stillOf={(task) => taskStill(task, sprint.stillBefore, now)}
      bareShown={place.bareShown}
      onBare={onBare}
      {...{ drag, notMoved }}
      // One on its way waits for the answer.
      canDrag={(task) => task.column !== null && sprint.next !== undefined && placed[task.id]?.sent !== false}
      onFill={drops.fill}
      landing={c.name === over && c.count > 0 ? landing : null}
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
  useDropInSight(board, { moved: notMoved?.task.id ?? said?.text, over, toPicked });
  useColumnInSight(board, columnOf(shown, picked));
  useMoveKey(board, onMove);
  const opened = useSecondClick(onOpen);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: H, L and M act on the task that has focus. */}
      <div ref={board} className="kd-board" onKeyDown={(e) => onBoardKey(e, onMove)}>
        {open.map(tile)}
        {doneShown
          ? done.map(tile)
          : done.length > 0 && (
              <Fold {...{ title, folded }} {...drag.target(done.map((c) => c.name))} onShow={showDone} />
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
      <div className="kd-board-said" role="status">
        {said && <Notice key={said.text} said={said} board={board} onSeen={drops.onSeen} />}
      </div>
      {sheet}
    </>
  );
}
