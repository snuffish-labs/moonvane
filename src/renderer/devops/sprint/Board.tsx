// The sprint as a board (plan DO7 and BD; boards sprint-board, sprint-board-scrum, sprint-board-custom): its tasks in the
// columns of the team's own taskboard, side by side. A click shows a task beside them, ↵ opens its page, and M moves the
// picked one (plan DO12, board sprint-board-move), which stays where it is until Azure DevOps has taken it. A card dropped
// in another column goes there at once (plan BD2, boards sprint-board-drag, sprint-board-dropped, sprint-board-refused).
// Each column folds to a strip and opens again (plan BD3, board sprint-board-folded).

import type { Sprint, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import {
  type ComponentProps,
  Fragment,
  type KeyboardEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
import { useRowMenu } from "../row-menu.js";
import { StateRing } from "../StateRing.js";
import { boardOf, type Card, type Column } from "./board-columns.js";
import { type Lighted, useDrag } from "./drag.js";
import { type NotMoved, type Said, useDrops, withPlaced } from "./drops.js";
import { asksFor } from "./keys.js";
import { taskStill } from "./progress.js";
import { Blocked, Person, TaskCard } from "./TaskCard.js";
import "./board.css";

/** From here on what is done starts open. */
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
  /** Whether the column's items without tasks show. */
  bareShown: boolean;
  onBare: (column: Column) => void;
  onFold: (column: Column, byKeys: boolean) => void;
  drag: ReturnType<typeof useDrag>;
  /** Whether a task can be dragged now. */
  canDrag: (task: SprintWork) => boolean;
  /** A task's right-click menu. */
  menuOf: (task: SprintWork) => ComponentProps<typeof TaskCard>["menu"];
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
  const { lit, on } = drag.target(name);
  const groups = landing ?? props.groups;
  const card = ({ task, item }: Card) =>
    landing && task.id === drag.dragged?.task.id ? (
      <li key={task.id} className="kd-board-slot" style={{ blockSize: drag.dragged.height }} />
    ) : (
      <TaskCard
        key={task.id}
        drag={props.canDrag(task) ? drag.source(task) : undefined}
        menu={props.menuOf(task)}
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
    <div className="kd-board-tasks">
      <div className="kd-board-group">
        <ul>{bare.map((item) => card({ task: item, item: null }))}</ul>
      </div>
    </div>
  );
  return (
    <section
      className="kd-board-column"
      aria-label={name}
      data-nav-list=".kd-list-title, .kd-board-bare"
      data-lit={lit?.as}
      {...on}
    >
      <h3 className="kd-sprint-stage">
        <button
          type="button"
          className="kd-board-name"
          data-column={name}
          aria-expanded="true"
          onClick={(e) => props.onFold(props, e.detail === 0)}
        >
          <Chevron open />
          <span>{name}</span> <span className="kd-list-number">{count}</span>
        </button>
        {whyOf(lit) && <span className="kd-board-why">{whyOf(lit)}</span>}
      </h3>
      {(count > 0 || landing) && (
        <div className="kd-board-tasks">
          {groups.map((g) => (
            <div key={g.key} className="kd-board-group">
              {g.title && <p className="kd-board-of">{g.title}</p>}
              <ul>{g.cards.map(card)}</ul>
            </div>
          ))}
        </div>
      )}
      {bare.length > 0 && (
        <button type="button" className="kd-board-bare" aria-expanded={bareShown} onClick={() => onBare(props)}>
          <Chevron open={bareShown} />
          <strong>{said}</strong>
          <span>{states}</span>
        </button>
      )}
      {bare.length > 0 && (
        <Folded open={bareShown} onUnfold={() => onBare(props)}>
          {withoutTasks}
        </Folded>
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

/** A folded column: a strip with its name and how many tasks it has, or items without any when it has none. */
function Fold(props: { column: Column; done: boolean; onShow: (byKeys: boolean) => void } & Lighted) {
  const { column, done, onShow, lit, on } = props;
  return (
    <button
      type="button"
      className="kd-board-fold"
      data-column={column.name}
      aria-expanded="false"
      onClick={(e) => onShow(e.detail === 0)}
      data-lit={lit?.as}
      {...on}
    >
      <Chevron open={false} />
      <span>{column.name}</span> <span className="kd-list-number">{column.count || column.bare.length}</span>
      {done && lit?.as === "over" && <span className="kd-board-why">Drop to close it</span>}
    </button>
  );
}

/** The first task of a column, or its first item without any; undefined for an empty one. */
const firstOf = (column: Column | undefined): SprintWork | undefined =>
  column?.groups[0]?.cards[0]?.task ?? column?.bare[0];

/**
 * Which columns stand folded, and what folds and opens one. Until you do, those with nothing in them are, and what is
 * done where the window has no room for it.
 */
function useFolds(
  board: RefObject<HTMLElement | null>,
  props: Pick<Parameters<typeof Board>[0], "place" | "onPlace"> & {
    columns: ReturnType<typeof boardOf>;
    toPicked: () => void;
  },
) {
  const { place, onPlace, toPicked } = props;
  const { open, done } = props.columns;
  const wide = useWindow(ULTRAWIDE);
  const all = [...open, ...done];
  const isFolded = (c: Column) => place.folds[c.name] ?? (firstOf(c) === undefined || (!wide && done.includes(c)));
  const shown = all.filter((c) => !isFolded(c));
  // The button that was pressed is gone once its column has turned, so the focus goes on.
  const turned = useRef<{ column: Column; byKeys: boolean } | null>(null);
  /** With the keys you go on in the column you opened; the mouse leaves the pick, and the panel, as they are. */
  const onOpen = (c: Column, byKeys: boolean) => {
    turned.current = { column: c, byKeys };
    const first = firstOf(c);
    onPlace((was) => ({
      folds: { ...was.folds, [c.name]: false },
      ...(byKeys && first && { picked: String(first.id) }),
      // One without a single task opens on its items.
      ...(c.count === 0 && first && { bareShown: [...was.bareShown, c.name] }),
    }));
  };
  const onFold = (c: Column, byKeys: boolean) => {
    turned.current = { column: c, byKeys };
    const at = shown.findIndex((of) => of.name === c.name);
    const next = [...shown.slice(at + 1), ...shown.slice(0, at).reverse()].find((of) => of.count > 0);
    const holds = columnOf(shown, place.picked ?? undefined) === c.name;
    onPlace((was) => ({
      folds: { ...was.folds, [c.name]: true },
      // Its picked task goes out of sight, and the panel with it.
      ...(holds && { picked: next ? String(firstOf(next)?.id) : null, besideShown: false }),
    }));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the columns have turned.
  useEffect(() => {
    const { column, byKeys } = turned.current ?? {};
    turned.current = null;
    // ⌘F opened it, and goes on.
    if (!column || document.activeElement?.closest(".kd-find")) return;
    const names = board.current?.querySelectorAll<HTMLElement>("[data-column]") ?? [];
    const button = [...names].find((n) => n.dataset.column === column.name && !n.closest("[hidden]"));
    // The board can be wider than its room, and a strip at its edge opens past it.
    button?.closest(".kd-board > *")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    button?.focus({ preventScroll: true });
    if (!byKeys || (!place.folds[column.name] && firstOf(column))) toPicked();
  }, [place.folds]);
  return { all, shown, isFolded, onOpen, onFold };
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
  const board = useRef<HTMLDivElement>(null);
  const toPicked = useCallback(
    () => board.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  // Over the whole board, so a read that puts the task in another column leaves the sheet as it is.
  const { ask, moveNow, sheet } = useMoves(sending, toPicked);
  const onPick = (id: number) => onPlace(() => ({ picked: String(id) }));
  const drops = useDrops({
    ...{ organization, sprint, send: props.onDrop, sending, ask },
    // In a folded column nobody would see why.
    onBack: ({ id, column }) =>
      onPlace(({ folds }) => ({
        picked: String(id),
        ...(column !== null &&
          (folds[column] ?? sprint.columns.some((c) => c.done && c.name === column)) && {
            folds: { ...folds, [column]: false },
          }),
      })),
  });
  const { placed, said, notMoved } = drops;
  const drag = useDrag({ sprint, onStart: (task) => onPick(task.id), onDrop: drops.drop });
  const { over } = drag;
  const items = withPlaced(props.items, placed);
  const columns = boardOf(sprint.columns, items, { mine, group });
  const { all, shown, isFolded, ...folds } = useFolds(board, { place, onPlace, columns, toPicked });
  const landing = landingOf(drag, (at) =>
    boardOf(sprint.columns, withPlaced(props.items, { ...placed, ...at }), { mine, group }),
  );
  const tasks = shown.flatMap((c) => [
    ...c.groups.flatMap((g) => g.cards.map((card) => card.task)),
    ...(place.bareShown.includes(c.name) ? c.bare : []),
  ]);
  const ids = tasks.map((t) => String(t.id));
  const picked = place.picked !== null && ids.includes(place.picked) ? place.picked : ids[0];
  const pickedTask = tasks.find((t) => String(t.id) === picked);
  const beside = room && place.besideShown ? pickedTask : undefined;
  /** The move of a task that Azure DevOps wants more filled in for. */
  const unfilled = (task: SprintWork | undefined) =>
    notMoved && notMoved.asks.length > 0 && notMoved.task.id === task?.id ? notMoved : null;
  const rowMenu = useRowMenu(sending.onLate);
  const menuOf = (task: SprintWork) => {
    const key = { organization, id: task.id };
    const pick = () => onPick(task.id);
    return rowMenu({
      item: { ...key, url: task.url },
      at: task.state,
      onOpen: () => {
        pick();
        onOpen(task);
      },
      onMove: () => {
        const anchor = document.querySelector(".kd-sprint-task[data-open]");
        pick();
        const asks = unfilled(task);
        if (asks) drops.fill(asks);
        else moveNow(key, anchor);
      },
    });
  };
  const onMove = () => {
    const asks = unfilled(pickedTask);
    if (asks) return drops.fill(asks);
    // The panel has a button for it, which its menu opens from.
    const button = board.current?.parentElement?.querySelector<HTMLElement>(".kd-item-panel .kd-board-move > button");
    if (button) button.click();
    else if (pickedTask)
      moveNow({ organization, id: pickedTask.id }, board.current?.querySelector(".kd-sprint-task[data-picked]"));
  };
  // The pick stays where it is, unless it was on an item that folds away: then it goes to the column's last task.
  const onBare = (c: Column) =>
    onPlace((was) => {
      if (!was.bareShown.includes(c.name)) return { bareShown: [...was.bareShown, c.name] };
      const last = c.groups.at(-1)?.cards.at(-1)?.task;
      const hidden = c.bare.some((i) => String(i.id) === was.picked);
      return {
        bareShown: was.bareShown.filter((name) => name !== c.name),
        ...(hidden && { picked: last ? String(last.id) : null, besideShown: false }),
      };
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
      bareShown={place.bareShown.includes(c.name)}
      onBare={onBare}
      onFold={folds.onFold}
      {...{ drag, notMoved, menuOf }}
      // One on its way waits for the answer.
      canDrag={(task) => task.column !== null && sprint.next !== undefined && placed[task.id]?.sent !== false}
      onFill={drops.fill}
      landing={c.name === over ? landing : null}
    />
  );
  useDropInSight(board, { moved: notMoved?.task.id ?? said?.text, over, toPicked });
  useColumnInSight(board, columnOf(shown, picked));
  useMoveKey(board, onMove);
  const opened = useSecondClick(onOpen);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: H, L and M act on the task that has focus. */}
      <div ref={board} className="kd-board" onKeyDown={(e) => onBoardKey(e, onMove)}>
        {all.map((c) => {
          if (!isFolded(c)) return tile(c);
          const onShow = (byKeys: boolean) => folds.onOpen(c, byKeys);
          return (
            <Fragment key={c.name}>
              <Fold column={c} done={columns.done.includes(c)} onShow={onShow} {...drag.target(c.name)} />
              <Folded open={false} onUnfold={() => onShow(true)}>
                {() => tile(c)}
              </Folded>
            </Fragment>
          );
        })}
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
