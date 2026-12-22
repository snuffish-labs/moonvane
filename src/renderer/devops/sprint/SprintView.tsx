// The sprint of the team you follow (plan DO3; boards sprint-no-hours, sprint-mine, sprint-empty, sprint-none): its
// items by what stands still and what moves. A row opens its tasks in place; an item or task opens its page.

import type { Sprint, SprintCategory, SprintItem, SprintWork } from "@moonvane/azure-devops/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { Button } from "../../../ui/components/Button.js";
import { EmptyState } from "../../../ui/components/EmptyState.js";
import { Chevron, type Column, GroupedList, ListFold, ListFolds, ListGroup, ListRow } from "../../list/ListGroup.js";
import { Avatar } from "../../pulls/Avatar.js";
import type { Place } from "../place.js";
import { StateRing } from "../StateRing.js";
import { TypeIcon } from "../TypeIcon.js";
import { ItemMark, useStartKey } from "../with-claude.js";
import { daysStill, doneOf, isYours, outlookOf, peopleOf } from "./progress.js";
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
  place: Place;
  onPlace: (change: (was: Place) => Partial<Place>) => void;
  onOpen: (work: SprintWork) => void;
};
/** A chevron and the type's icon stand before the title. */
const MARK = "calc(var(--ring-md) * 2 + var(--space-3))";

/** L and → open a row in place, H and ← close it: which of the two `e` asks for, if any. */
function asksFor(e: KeyboardEvent): "open" | "close" | null {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  if (e.key === "l" || e.key === "ArrowRight") return "open";
  return e.key === "h" || e.key === "ArrowLeft" ? "close" : null;
}

function Person({ person }: { person: NonNullable<SprintWork["assigned"]> }) {
  return (
    <span className="kd-sprint-person" data-me={person.me || undefined} title={person.name}>
      <Avatar name={person.name} avatar={person.avatar} />
      <span className="kd-sr-only">{person.name}</span>
    </span>
  );
}

const Blocked = () => <span className="kd-sprint-blocked">✗ Blocked</span>;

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
  const startKey = useStartKey();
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
                <li key={t.id} className="kd-sprint-task" data-me={t.assigned?.me || undefined}>
                  <ItemMark item={{ organization, id: t.id }}>
                    <StateRing category={t.category} size={14} />
                  </ItemMark>
                  <div>
                    <button
                      type="button"
                      className="kd-list-title"
                      tabIndex={-1}
                      onClick={() => onOpen(t)}
                      onKeyDown={startKey({ organization, id: t.id })}
                    >
                      {t.title}
                    </button>
                    {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the title is the control, by key too; who has it stands over its cover for the tooltip, and hands its click on. */}
                    <span className="kd-sprint-task-foot" onClick={() => onOpen(t)}>
                      <span className="kd-list-number">#{t.id}</span>
                      {t.blocked && <Blocked />}
                      {t.assigned && <Person person={t.assigned} />}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function whyOf(item: SprintItem, still: boolean, now: number): ReactNode {
  if (item.category === "proposed" && item.missing) {
    if (item.missing === "tasks") return "No tasks yet";
    return item.type === "Bug" ? "No steps to reproduce it" : "No acceptance criteria";
  }
  if (item.category !== "finished" && [item, ...item.tasks].some((w) => w.blocked && w.category !== "finished"))
    return <Blocked />;
  return still ? `Nothing moved for ${daysStill(item, now)} days` : null;
}

function cellsOf(item: SprintItem, still: boolean, now: number): ReactNode[] {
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

function Items(props: At & { sprint: Sprint; items: SprintItem[]; mine: boolean; now: number }) {
  const { organization, sprint, items, mine, now, place, onPlace, onOpen } = props;
  const startKey = useStartKey();
  const { picked, open, doneShown } = place;
  const setPicked = (to: string) => onPlace(() => ({ picked: to }));
  const list = useRef<HTMLDivElement>(null);
  const { lead, note, groups, folded: done } = outlookOf(sprint, items, mine, now);
  // Show everyone's took itself away as it brought these rows.
  useEffect(() => {
    if (document.activeElement === document.body)
      list.current?.querySelector<HTMLElement>("[data-view-focus]")?.focus({ preventScroll: true });
  }, []);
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
    const asked = asksFor(e);
    const item = items.find((i) => String(i.id) === shown);
    if (!asked || (item ? item.tasks.length === 0 : asked === "close")) return;
    e.preventDefault();
    if (item) toggle(item.id, asked === "open");
    else unfold();
  };
  const row = (i: SprintItem, still: boolean) => (
    <ListRow
      key={i.id}
      icon={
        <span className="kd-sprint-mark">
          {i.tasks.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`${open.has(i.id) ? "Close" : "Open"} ${i.title} here`}
              onClick={() => toggle(i.id, !open.has(i.id))}
            >
              <Chevron open={open.has(i.id)} />
            </button>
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
      cells={cellsOf(i, still, now)}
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
              {g.items.map((i) => row(i, g.title === "Standing still"))}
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
    </>
  );
}

/** A sprint, or what its page says without one, under the row that goes to another. */
export function SprintView(props: At & { nav: ReactNode; sprint: Sprint | null; now: number; children: ReactNode }) {
  const { nav, sprint, now, children, ...at } = props;
  const setMine = (to: boolean) => at.onPlace(() => ({ mine: to }));
  const all = sprint?.items ?? [];
  const choice = sprint?.when === "current" && all.length > 0;
  const mine = choice && at.place.mine;
  const items = mine ? all.filter(isYours) : all;
  return (
    <div className="kd-work-page kd-sprint">
      <div className="kd-sprint-head">
        {nav}
        {choice && (
          <RadioGroup
            className="kd-segmented"
            aria-label="Whose items"
            value={mine ? "mine" : "everyone"}
            onValueChange={(v) => setMine(v === "mine")}
          >
            {[
              ["everyone", "Everyone"],
              ["mine", "Mine"],
            ].map(([value, label]) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={value} className="kd-segment">
                <Radio value={value as string} className="kd-sr-only" />
                {label}
              </label>
            ))}
          </RadioGroup>
        )}
      </div>
      {!sprint && children}
      {sprint && all.length === 0 && (
        <EmptyState scene="sessions" line={`${sprint.name} has no items${sprint.when === "past" ? "" : " yet"}.`} />
      )}
      {sprint && all.length > 0 && items.length === 0 && (
        <EmptyState scene="calm" line={`Nothing in ${sprint.name} is yours.`}>
          <Button variant="secondary" onClick={() => setMine(false)}>
            Show everyone’s
          </Button>
        </EmptyState>
      )}
      {sprint && items.length > 0 && (
        <Items key={sprint.id} sprint={sprint} items={items} mine={mine} now={now} {...at} />
      )}
    </div>
  );
}
