// The sprint of the team you follow (plan DO3 and DV5; boards sprint, sprint-mine, sprint-empty, sprint-none): its items
// by what stands still and what moves, one line each. The picked item's tasks show in the panel beside the list.

import type { Sprint, SprintItem } from "@moonvane/azure-devops/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { SprintBridge } from "../../../shared/ipc.js";
import type { SprintLook } from "../../../shared/settings.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { Spark } from "../../../ui/components/Spark.js";
import { isKey, useKeys } from "../../bound-keys.js";
import { Folded } from "../../find/unfold.js";
import { type Column, GroupedList, ListFold, ListFolds, ListGroup, ListRow } from "../../list/ListGroup.js";
import { TypeIcon } from "../../parts/TypeIcon.js";
import { BesideList, ItemPanel, useBeside } from "../ItemPanel.js";
import { type Found, TasksSheet } from "../item/Tasks.js";
import { type Sending, useMoves } from "../moves.js";
import type { Place } from "../place.js";
import { useRowMenu } from "../row-menu.js";
import { StateRing } from "../StateRing.js";
import { ItemMark, useStartKey } from "../with-claude.js";
import { Board } from "./Board.js";
import { type Card, cardsOn } from "./board-columns.js";
import { arranged, daysStill, isBare, isYours, type Outlook, outlookOf, paceOf, peopleOf } from "./progress.js";
import { Blocked, Person } from "./TaskCard.js";
import { ViewMenu } from "./ViewMenu.js";
import "./sprint.css";

const WHY: Column = { name: "Why", width: "minmax(0, 220px)", wideOnly: true };
const PEOPLE: Column = { name: "People", width: "66px", numeric: true };
const REST: readonly Column[] = [
  { name: "Tasks", width: "124px", narrow: "96px" },
  { name: "", width: "48px", narrow: "44px", numeric: true },
  { name: "Moved", width: "48px", narrow: "40px", numeric: true },
];
/** `few` leaves out who works on each item, where the title needs their room. */
const COLUMNS = { all: [WHY, PEOPLE, ...REST], few: [WHY, ...REST] } as const;

/** The list's least width for who works on each item, in px. */
const ROOMY = 700;

/** Whether the list is too narrow for all of its columns. */
function useFew(list: RefObject<HTMLElement | null>): boolean {
  const [few, setFew] = useState(false);
  // Before the first paint, so a narrow list doesn't show every column first.
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    // A view that isn't shown has no width: it keeps what it had.
    const measure = () => el.offsetWidth > 0 && setFew(el.offsetWidth < ROOMY);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [list]);
  return few;
}

const DONE = "done";

/** `change` goes on what is newest: a click and the focus it moves can come before the view draws again. */
type At = {
  organization: string;
  project: string;
  /** When the sprint was read. */
  readAt: string;
  place: Place;
  onPlace: (change: (was: Place) => Partial<Place>) => void;
  onOpen: (...work: Pick<SprintItem, "id" | "title">[]) => void;
  /** Sends a task that was dropped in another column of the board. */
  onDrop: SprintBridge["drop"];
};

/** One piece for each task, the finished ones first. */
function Strip({ tasks }: { tasks: SprintItem["tasks"] }) {
  const order = ["finished", "resolved", "inProgress", "proposed"] as const;
  return (
    <span className="kd-sprint-strip" aria-hidden="true">
      {order.flatMap((c) => tasks.filter((t) => t.category === c).map((t) => <i key={t.id} data-category={c} />))}
    </span>
  );
}

const waitsForTasks = (item: SprintItem) => item.category === "proposed" && item.missing === "tasks";

function whyOf(item: SprintItem, still: boolean, now: number): ReactNode {
  if (item.category === "proposed" && item.missing) {
    if (item.missing === "tasks") return "No tasks yet";
    return item.type === "Bug" ? "No steps to reproduce it" : "No acceptance criteria";
  }
  if (item.category !== "finished" && [item, ...item.tasks].some((w) => w.blocked && w.category !== "finished"))
    return <Blocked />;
  return still ? `Nothing moved for ${daysStill(item, now)} days` : null;
}

/** On an item that waits for tasks: Claude suggests them (board item-split). */
function SplitButton({ item, onSplit }: { item: SprintItem; onSplit: () => void }) {
  return (
    <button type="button" className="kd-sprint-split" tabIndex={-1} onClick={onSplit}>
      <Spark size={12} />
      Tasks <span className="kd-sr-only">for {item.title}</span>
      <Kbd keys={useKeys()("devops.tasks")} />
    </button>
  );
}

/** A row's cells in the order of `COLUMNS.all`. */
function cellsOf(item: SprintItem, still: boolean, now: number, onSplit: () => void): ReactNode[] {
  const { tasks } = item;
  const days = daysStill(item, now);
  return [
    whyOf(item, still, now),
    <span key="people" className="kd-sprint-people">
      {peopleOf(item)
        .slice(0, 3)
        .map((p) => (
          <Person key={p.name} person={p} />
        ))}
    </span>,
    tasks.length > 0 ? (
      <Strip key="tasks" tasks={tasks} />
    ) : waitsForTasks(item) ? (
      <SplitButton key="tasks" item={item} onSplit={onSplit} />
    ) : (
      <span key="tasks" className="kd-sprint-state">
        <StateRing category={item.category} size={14} />
        {item.state}
      </span>
    ),
    tasks.length > 0 && `${tasks.filter((t) => t.category === "finished").length} of ${tasks.length}`,
    days <= 0 ? "today" : `${days}d`,
  ];
}

/** How far something is; the words beside it have the figures. */
function Bar({ done, all }: { done: number; all: number }) {
  return (
    <span className="kd-sprint-bar" aria-hidden="true">
      <i style={{ inlineSize: `${all === 0 ? 0 : (100 * done) / all}%` }} />
    </span>
  );
}

function Pace({ label, ...share }: { label: string; done: number; all: number }) {
  return (
    <>
      <span>{label}</span>
      <Bar {...share} />
    </>
  );
}

/** The sentence on top, and how far the current sprint is: in words, and as bars where the line has room. */
function Sum({ lead, pace }: { lead: string; pace: ReturnType<typeof paceOf> }) {
  return (
    <div className="kd-work-sum">
      <h2>{lead}.</h2>
      {pace && (
        <div className="kd-sprint-far">
          <p>{pace.words}</p>
          <span className="kd-sprint-pace" aria-hidden="true">
            {pace.days && <Pace label="Days" {...pace.days} />}
            <Pace {...pace.work} />
          </span>
        </div>
      )}
    </div>
  );
}

/** How far the board's cards are, beside the sprint's dates. It goes where the row has no room for all of it. */
function Far({ cards, days }: { cards: Card[]; days: Sprint["days"] }) {
  const work = { done: cards.filter((c) => c.task.category === "finished").length, all: cards.length };
  return (
    <p className="kd-sprint-over">
      <span>
        <Bar {...work} />
        {work.done} of {work.all} done{days && `, ${days.gone} of ${days.all} days gone`}
      </span>
    </p>
  );
}

function Items(props: At & { sprint: Sprint; items: SprintItem[]; outlook: Outlook; now: number; sending: Sending }) {
  const { organization, project, sprint, items, outlook, now, place, onPlace, onOpen, sending, readAt } = props;
  const room = useBeside();
  const [splitting, setSplitting] = useState<SprintItem | null>(null);
  // What you made of each suggestion, for when its sheet opens again.
  const [splits, setSplits] = useState<Record<number, Found | null>>({});
  const splitId = splitting?.id;
  const onFound = useCallback(
    (found: Found | null) => splitId !== undefined && setSplits((was) => ({ ...was, [splitId]: found })),
    [splitId],
  );
  const startKey = useStartKey();
  const rowMenu = useRowMenu(sending.onLate);
  const { picked, doneShown } = place;
  const setPicked = (to: string) => onPlace(() => ({ picked: to }));
  const list = useRef<HTMLDivElement>(null);
  const toPicked = useCallback(
    () => list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true }),
    [],
  );
  const moves = useMoves(sending, toPicked);
  const few = useFew(list);
  const columns = few ? COLUMNS.few : COLUMNS.all;
  const { lead, groups, folded: done, still } = outlook;
  // Once its sheet is gone the item has the focus again; until then nothing under it takes it.
  const split = useRef(false);
  useEffect(() => {
    if (split.current && !splitting) list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    split.current = splitting !== null;
  }, [splitting]);
  // Unfolding takes away the button that had focus: the first item it showed gets it.
  useEffect(() => {
    // ⌘F opens it too, and goes on.
    if (doneShown && !document.activeElement?.closest(".kd-find"))
      list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [doneShown]);
  const rows = [...groups.flatMap((g) => g.items), ...(doneShown ? done : [])].map((i) => String(i.id));
  if (!doneShown && done.length > 0) rows.push(DONE);
  const shown = picked !== null && rows.includes(picked) ? picked : rows[0];
  const unfold = () => onPlace(() => ({ picked: String(done[0]?.id), doneShown: true }));
  const onKey = (e: KeyboardEvent) => {
    const item = items.find((i) => String(i.id) === shown);
    if (!item || !waitsForTasks(item) || e.repeat || e.defaultPrevented) return;
    if (!isKey(e.nativeEvent, "devops.tasks")) return;
    e.preventDefault();
    setSplitting(item);
  };
  const row = (i: SprintItem) => {
    const cells = cellsOf(i, still.includes(i), now, () => {
      setPicked(String(i.id));
      setSplitting(i);
    });
    const key = { organization, id: i.id };
    return (
      <ListRow
        key={i.id}
        icon={
          <ItemMark item={key}>
            <TypeIcon type={i.type} />
          </ItemMark>
        }
        title={i.title}
        number={`#${i.id}`}
        onOpen={() => onOpen(i)}
        onPick={room ? () => setPicked(String(i.id)) : undefined}
        picked={String(i.id) === shown}
        onFocus={() => setPicked(String(i.id))}
        onKeyDown={startKey(key)}
        columns={columns}
        cells={few ? cells.filter((_, at) => at !== 1) : cells}
        menu={rowMenu({
          item: { ...key, url: i.url },
          at: i.state,
          onOpen: () => onOpen(i),
          onMove: () => {
            const anchor = document.querySelector(".kd-list-row[data-open]");
            setPicked(String(i.id));
            moves.moveNow(key, anchor);
          },
        })}
      />
    );
  };
  const groupsShown = [...groups, { title: "Done", items: doneShown ? done : [] }].filter((g) => g.items.length > 0);
  const beside = room && items.find((i) => String(i.id) === shown);
  return (
    <>
      <Sum lead={lead} pace={paceOf(sprint, items)} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: T acts on the row that has focus. */}
      <div ref={list} onKeyDown={onKey}>
        {/* Without the panel nothing shows a title whole, so a long one takes two lines. */}
        <GroupedList columns={columns} roomy={!room}>
          {groupsShown.map((g) => (
            <ListGroup key={g.title} title={g.title} count={g.items.length}>
              {g.items.map((i) => row(i))}
            </ListGroup>
          ))}
          {!doneShown && done.length > 0 && (
            <ListFolds>
              <ListFold
                title={`${done.length} done`}
                note={done.map((i) => i.title).join(", ")}
                picked={shown === DONE}
                onFocus={() => setPicked(DONE)}
                onOpen={unfold}
              />
            </ListFolds>
          )}
          {!doneShown && (
            <Folded open={false} onUnfold={unfold}>
              {() => done.map(row)}
            </Folded>
          )}
        </GroupedList>
      </div>
      {beside && (
        <ItemPanel
          key={beside.id}
          item={{ organization, id: beside.id, title: beside.title }}
          mark={<TypeIcon type={beside.type} />}
          place={project}
          {...{ readAt, onOpen }}
        />
      )}
      {/* Its room stays, so the rows don't move under the pointer as the pick goes to an item and back. */}
      {room && !beside && (
        <BesideList>
          <div className="kd-item-panel">
            <p className="kd-item-note">What is done shows when you open this line.</p>
          </div>
        </BesideList>
      )}
      {moves.sheet}
      {splitting && (
        <TasksSheet
          item={{ organization, project, id: splitting.id, title: splitting.title }}
          items={sending.items}
          found={splits[splitting.id] ?? null}
          onFound={onFound}
          onChanged={sending.onSent}
          onLate={sending.onLate}
          onClose={() => setSplitting(null)}
        />
      )}
    </>
  );
}

/** Two views of one thing, side by side. */
function Choice<V extends string>(props: {
  label: string;
  className?: string;
  value: V;
  options: readonly (readonly [V, string])[];
  onChange: (value: V) => void;
}) {
  const { label, className = "", value, options, onChange } = props;
  return (
    <RadioGroup<V>
      className={`kd-segmented ${className}`}
      aria-label={label}
      value={value}
      onValueChange={(to) => to !== null && onChange(to)}
    >
      {options.map(([to, name]) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={to} className="kd-segment">
          <Radio value={to} className="kd-sr-only" />
          {name}
        </label>
      ))}
    </RadioGroup>
  );
}

/** What the current sprint alone offers: whose items show, and the list or the board. */
function Choices({ look, onLook }: { look: SprintLook; onLook: (look: SprintLook) => void }) {
  return (
    <>
      <Choice
        label="Whose items"
        value={look.mine ? "mine" : "everyone"}
        options={[
          ["everyone", "Everyone"],
          ["mine", "Mine"],
        ]}
        onChange={(to) => onLook({ ...look, mine: to === "mine" })}
      />
      <span className="kd-sprint-shows">
        <Choice
          label="How the sprint shows"
          className="kd-sprint-mode"
          value={look.mode}
          options={[
            ["items", "List"],
            ["board", "Board"],
          ]}
          onChange={(mode) => onLook({ ...look, mode })}
        />
        <Kbd keys={useKeys()("devops.board")} />
      </span>
    </>
  );
}

type Looks = { sprint: Sprint; look: SprintLook; onLook: (look: SprintLook) => void; now: number };

/** The sprint's items as `look` asks for them, or why there are none; `whole` is how it goes, before the look hides any. */
function Shown(
  props: At &
    Looks & {
      items: SprintItem[];
      whole: Outlook;
      mine: boolean;
      board: boolean;
      sending: Sending;
      elsewhere: ReactNode;
    },
) {
  const { sprint, look, onLook, now, items, whole, mine, board, sending, elsewhere, ...at } = props;
  if (sprint.items.length === 0)
    return (
      <EmptyState scene="sessions" line={`${sprint.name} has no items${sprint.when === "past" ? "" : " yet"}.`}>
        {elsewhere}
      </EmptyState>
    );
  if (items.length === 0)
    return (
      <EmptyState scene="calm" line={`Nothing in ${sprint.name} is yours.`}>
        <Button variant="secondary" onClick={() => onLook({ ...look, mine: false })}>
          Show everyone’s
        </Button>
      </EmptyState>
    );
  if (board)
    return <Board sprint={sprint} items={items} mine={mine} group={look.boardGroup} {...{ now, sending, ...at }} />;
  const outlook = arranged(whole, look);
  if (isBare(outlook))
    return (
      <EmptyState scene="calm" line={`The View menu hides every item${mine ? " of yours" : ""} in ${sprint.name}.`}>
        <Button variant="secondary" onClick={() => onLook({ ...look, done: true, bugsOnly: false })}>
          Show them all
        </Button>
      </EmptyState>
    );
  return <Items key={sprint.id} sprint={sprint} items={items} outlook={outlook} {...{ now, sending }} {...at} />;
}

/** A sprint, or what its page says without one, under the row that goes to another. */
export function SprintView(
  props: At &
    Omit<Looks, "sprint"> & {
      nav: ReactNode;
      sprint: Sprint | null;
      /** The team's name: how its sprints show is remembered for it. */
      team: string;
      sending: Sending;
      /** The buttons of a sprint without items, to where there are some. */
      elsewhere: ReactNode;
      children: ReactNode;
    },
) {
  const { nav, sprint, team, look, onLook, now, children, ...at } = props;
  const current = sprint?.when === "current";
  const mine = current && look.mine;
  const items = (sprint?.items ?? []).filter((i) => !mine || isYours(i));
  const whole = sprint && outlookOf(sprint, items, mine, now);
  const board = current && look.mode === "board";
  const cards = board ? cardsOn(items, mine) : [];
  return (
    <div className="kd-work-page kd-sprint">
      <div className="kd-sprint-head">
        {nav}
        {sprint && cards.length > 0 && <Far cards={cards} days={sprint.days} />}
        {whole && sprint.items.length > 0 && (
          <>
            {current && <Choices look={look} onLook={onLook} />}
            <ViewMenu look={look} onLook={onLook} team={team} outlook={whole} current={current} />
          </>
        )}
      </div>
      {whole ? <Shown {...{ sprint, look, onLook, now, items, whole, mine }} {...{ board, ...at }} /> : children}
    </div>
  );
}
