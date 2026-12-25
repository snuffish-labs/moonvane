// The sprint of the team you follow (plan DO3; boards sprint-no-hours, sprint-mine, sprint-empty, sprint-none): its
// items by what stands still and what moves. A row opens its tasks in place; an item or task opens its page.

import type { Sprint, SprintCategory, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { SprintLook } from "../../../shared/settings.js";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { Spark } from "../../../ui/components/Spark.js";
import { type Column, GroupedList, ListFold, ListFolds, ListGroup, ListRow } from "../../list/ListGroup.js";
import { ItemPanel, useBeside } from "../ItemPanel.js";
import { type Found, TasksSheet } from "../item/Tasks.js";
import type { Sending } from "../moves.js";
import type { Place } from "../place.js";
import { RowToggle } from "../RowToggle.js";
import { StateRing } from "../StateRing.js";
import { TypeIcon } from "../TypeIcon.js";
import { ItemMark, useStartKey } from "../with-claude.js";
import { Board } from "./Board.js";
import { asksFor, isKey } from "./keys.js";
import { arranged, daysStill, doneOf, isBare, isYours, type Outlook, outlookOf, peopleOf } from "./progress.js";
import { Blocked, Person, TaskCard } from "./TaskCard.js";
import { ViewMenu } from "./ViewMenu.js";
import "./sprint.css";

const COLUMNS: readonly Column[] = [
  { name: "Why", width: "minmax(0, 220px)", wideOnly: true },
  { name: "People", width: "66px", numeric: true, wideOnly: true },
  { name: "Tasks", width: "124px" },
  { name: "", width: "48px", numeric: true },
  { name: "Moved", width: "72px", numeric: true },
];

/** The tasks' columns by what their states mean. Resolved shows only in a team that uses it. */
const STAGES: readonly [SprintCategory, string][] = [
  ["proposed", "To do"],
  ["inProgress", "Doing"],
  ["resolved", "Resolved"],
  ["finished", "Done"],
];

const DONE = "done";

/** `change` goes on what is newest: a click and the focus it moves can come before the view draws again. */
type At = {
  organization: string;
  /** When the sprint was read. */
  readAt: string;
  place: Place;
  onPlace: (change: (was: Place) => Partial<Place>) => void;
  onOpen: (work: Pick<SprintWork, "id" | "title">) => void;
};
/** A chevron and the type's icon stand before the title. */
export const MARK = "calc(var(--ring-md) * 2 + var(--space-3))";

/** One piece for each task, the finished ones first. */
function Strip({ tasks }: { tasks: readonly SprintWork[] }) {
  const order: readonly SprintCategory[] = ["finished", "resolved", "inProgress", "proposed"];
  return (
    <span className="kd-sprint-strip" aria-hidden="true">
      {order.flatMap((c) => tasks.filter((t) => t.category === c).map((t) => <i key={t.id} data-category={c} />))}
    </span>
  );
}

function Tasks(props: {
  organization: string;
  tasks: readonly SprintWork[];
  onOpen: (task: SprintWork) => void;
  onClose: () => void;
}) {
  const { organization, tasks, onOpen, onClose } = props;
  const stages = STAGES.filter(([c]) => c !== "resolved" || tasks.some((t) => t.category === c));
  const onKey = (e: KeyboardEvent) => {
    const asked = asksFor(e);
    if (!asked) return;
    // L too: the row it is for is open already, and may not be the picked one.
    e.preventDefault();
    if (asked === "open") return;
    e.currentTarget.closest("li")?.querySelector<HTMLElement>(".kd-list-title")?.focus();
    onClose();
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: H on a task closes what it is in, as on the row's title.
    <div className="kd-sprint-stages" data-count={stages.length} onKeyDown={onKey}>
      {stages.map(([category, name]) => {
        const here = tasks.filter((t) => t.category === category);
        return (
          <section key={category} aria-label={name}>
            <h3 className="kd-sprint-stage">
              {name} <span className="kd-list-number">{here.length}</span>
            </h3>
            {here.length === 0 && <p className="kd-sprint-none">Nothing here</p>}
            <ul>
              {here.map((t) => (
                <TaskCard key={t.id} organization={organization} task={t} onOpen={() => onOpen(t)} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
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

/** T, on an item that waits for tasks: Claude suggests them (board item-split). */
function SplitButton({ item, onSplit }: { item: SprintItem; onSplit: () => void }) {
  return (
    <button type="button" className="kd-sprint-split" tabIndex={-1} onClick={onSplit}>
      <Spark size={12} />
      Tasks <span className="kd-sr-only">for {item.title}</span>
      <Kbd keys="T" />
    </button>
  );
}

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
    days <= 0 ? "today" : `${days}d ago`,
  ];
}

function Pace({ label, done, all }: { label: string; done: number; all: number }) {
  return (
    <div className="kd-sprint-pace">
      <span>{label}</span>
      <span className="kd-sprint-bar" aria-hidden="true">
        <i style={{ inlineSize: `${all === 0 ? 0 : (100 * done) / all}%` }} />
      </span>
      <span className="kd-sprint-figure">
        {done} of {all}
      </span>
    </div>
  );
}

function Items(props: At & { sprint: Sprint; items: SprintItem[]; outlook: Outlook; now: number; sending: Sending }) {
  const { organization, sprint, items, outlook, now, place, onPlace, onOpen, sending, readAt } = props;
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
  const { picked, open, doneShown } = place;
  const setPicked = (to: string) => onPlace(() => ({ picked: to }));
  const list = useRef<HTMLDivElement>(null);
  const { lead, note, groups, folded: done, still } = outlook;
  // Once its sheet is gone the item has the focus again; until then nothing under it takes it.
  const split = useRef(false);
  useEffect(() => {
    if (split.current && !splitting) list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
    split.current = splitting !== null;
  }, [splitting]);
  // Unfolding takes away the button that had focus: the first item it showed gets it.
  useEffect(() => {
    if (doneShown) list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [doneShown]);
  const rows = [...groups.flatMap((g) => g.items), ...(doneShown ? done : [])].map((i) => String(i.id));
  if (!doneShown && done.length > 0) rows.push(DONE);
  const shown = picked !== null && rows.includes(picked) ? picked : rows[0];
  const unfold = () => onPlace(() => ({ picked: String(done[0]?.id), doneShown: true }));
  const toggle = (id: number, on: boolean) =>
    onPlace((was) => ({
      picked: String(id),
      open: new Set(on ? [...was.open, id] : [...was.open].filter((o) => o !== id)),
    }));
  const onKey = (e: KeyboardEvent) => {
    const item = items.find((i) => String(i.id) === shown);
    // A task under an item has the focus without picking it.
    const onTask = e.target instanceof Element && e.target.closest(".kd-sprint-stages") !== null;
    if (item && !onTask && waitsForTasks(item) && isKey(e, "t")) {
      e.preventDefault();
      return setSplitting(item);
    }
    const asked = asksFor(e);
    if (!asked || (item ? item.tasks.length === 0 : asked === "close")) return;
    e.preventDefault();
    if (item) toggle(item.id, asked === "open");
    else unfold();
  };
  const row = (i: SprintItem) => (
    <ListRow
      key={i.id}
      icon={
        <span className="kd-sprint-mark">
          {i.tasks.length > 0 && (
            <RowToggle title={i.title} open={open.has(i.id)} onToggle={(to) => toggle(i.id, to)} />
          )}
          <ItemMark item={{ organization, id: i.id }}>
            <TypeIcon type={i.type} />
          </ItemMark>
        </span>
      }
      title={i.title}
      number={`#${i.id}`}
      onOpen={() => onOpen(i)}
      picked={String(i.id) === shown}
      onFocus={() => setPicked(String(i.id))}
      onKeyDown={startKey({ organization, id: i.id })}
      columns={COLUMNS}
      cells={cellsOf(i, still.includes(i), now, () => {
        setPicked(String(i.id));
        setSplitting(i);
      })}
      {...(i.tasks.length > 0
        ? {
            body: open.has(i.id) ? (
              <Tasks
                organization={organization}
                tasks={i.tasks}
                onOpen={(t) => {
                  setPicked(String(i.id));
                  onOpen(t);
                }}
                onClose={() => toggle(i.id, false)}
              />
            ) : null,
          }
        : {})}
    />
  );
  const groupsShown = [...groups, { title: "Done", items: doneShown ? done : [] }].filter((g) => g.items.length > 0);
  const beside = room && items.find((i) => String(i.id) === shown);
  return (
    <>
      <div className="kd-sprint-top">
        <div>
          <h2 className="kd-work-lead">{lead}</h2>
          <p className="kd-work-note">{note}</p>
        </div>
        <div>
          {sprint.when === "current" && sprint.days && (
            <Pace label="Days gone" done={sprint.days.gone} all={sprint.days.all} />
          )}
          {sprint.when !== "coming" && <Pace {...doneOf(sprint.when, items)} />}
        </div>
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: L and H act on the row that has focus. */}
      <div ref={list} onKeyDown={onKey}>
        <GroupedList columns={COLUMNS} mark={MARK} roomy>
          {groupsShown.map((g, at) => (
            <ListGroup key={g.title} title={g.title} count={g.items.length} heads={at === 0 ? COLUMNS : null}>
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
        </GroupedList>
      </div>
      {beside && (
        <ItemPanel
          key={beside.id}
          item={{ organization, id: beside.id, title: beside.title }}
          mark={<TypeIcon type={beside.type} />}
          {...{ readAt, onOpen }}
        />
      )}
      {/* Its room stays, so the rows don't move under the pointer as the pick goes to an item and back. */}
      {room && !beside && (
        <div className="kd-item-panel">
          <p className="kd-item-note">What is done shows when you open this line.</p>
        </div>
      )}
      {splitting && (
        <TasksSheet
          item={{ organization, id: splitting.id, title: splitting.title }}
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
            ["items", "Items"],
            ["board", "Board"],
          ]}
          onChange={(mode) => onLook({ ...look, mode })}
        />
        <Kbd keys="B" />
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
    return (
      <Board
        sprint={sprint}
        items={items}
        mine={mine}
        group={look.boardGroup}
        lead={whole.lead}
        {...{ sending, ...at }}
      />
    );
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
  return (
    <div className="kd-work-page kd-sprint">
      <div className="kd-sprint-head">
        {nav}
        {whole && sprint.items.length > 0 && (
          <>
            {current && <Choices look={look} onLook={onLook} />}
            <ViewMenu look={look} onLook={onLook} team={team} outlook={whole} current={current} />
          </>
        )}
      </div>
      {whole ? (
        <Shown
          {...{ sprint, look, onLook, now, items, whole, mine }}
          board={current && look.mode === "board"}
          {...at}
        />
      ) : (
        children
      )}
    </div>
  );
}
