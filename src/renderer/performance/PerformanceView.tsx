// The Performance view (plan PM4, board PM-lanes): what each session and each part of MoonVane used over time, a lane
// each, and what stood still. It opens at now, and a line through every lane goes back in time.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { AppWindow, TriangleAlert } from "lucide-react";
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { keyOf } from "../../shared/key-map.js";
import {
  type PerformanceBridge,
  type PerformanceWarning,
  type SlowMoment,
  SPANS,
  type Span,
  type Timeline,
  type UsedBy,
} from "../../shared/performance.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import { actOf, type Chips, useKeys } from "../bound-keys.js";
import { clockTime, timeOfDay } from "../clock.js";
import { errorText } from "../error-text.js";
import { HelpKeys } from "../help/HelpKeys.js";
import { HelpMark } from "../help/HelpMark.js";
import { isMac, typing } from "../keys.js";
import { Chevron, type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { useWidth } from "../panel-size.js";
import { stepTabs } from "../tabs.js";
import { Lane } from "./Lane.js";
import type { PerformanceAt } from "./place.js";
import {
  type ProcessRow,
  percent,
  type Row,
  type Runs,
  rowsOf,
  size,
  slowBeside,
  slowWords,
  stepOf,
  sum,
} from "./rows.js";
import { StopProcessSheet, type StopTarget } from "./StopProcessSheet.js";
import { type Asked, taskOf, timeOf } from "./task.js";
import "./performance.css";

const COLUMNS: readonly Column[] = [
  { name: "Over time", width: "minmax(0, 3fr)", quiet: true },
  { name: "CPU", width: "52px", numeric: true },
  { name: "Memory", width: "60px", numeric: true },
];
/** What `now` shows is this old at most. */
const EVERY_MS = 2000;
/** How soon a record that couldn't be read is read again. */
const AGAIN_MS = 10_000;
/** The height of a lane: two cores. */
const MOST_CPU = 2;

/**
 * Reads with `read` until the view closes, each time once the time that `after` says has passed since the last answer, and
 * not again by itself when it says null. One that failed says so in the view, and is tried again.
 */
function useReads<T>(
  read: () => Promise<T>,
  keep: (its: T) => void,
  after: (last: T | null) => number | null,
  onError: (why: string | null) => void,
) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const look = async () => {
      let last: T | null = null;
      try {
        last = await read();
        // An answer for what was asked before must not take the place of the one for now.
        if (!gone) {
          keep(last);
          onError(null);
        }
      } catch (err) {
        if (!gone) onError(errorText(err));
      }
      const wait = after(last);
      if (!gone && wait !== null) timer = setTimeout(look, wait);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [read, keep, after, onError]);
}

const everyNow = () => EVERY_MS;
/** A week is read again for each step only: it is much to read. The others are with each new reading. */
const everyStep = (last: Timeline | null) => last?.step ?? AGAIN_MS;
const ifFailed = (last: Timeline | null) => (last ? null : AGAIN_MS);

/** The record over `span`, read again as it grows so that the end of each lane stays now, and what is used now. */
function useUse(performance: PerformanceBridge, span: Span) {
  const [read, setRead] = useState<{ span: Span; timeline: Timeline } | null>(null);
  const [now, setNow] = useState<UsedBy | null>(null);
  const [warnings, setWarnings] = useState<PerformanceWarning[]>([]);
  const [recordFails, setRecordFails] = useState<string | null>(null);
  const [nowFails, setNowFails] = useState<string | null>(null);
  const [readings, setReadings] = useState(0);
  const each = span !== "7 days";
  useEffect(() => {
    if (!each) return;
    // The line at the sidebar's foot says why when this fails.
    return performance.hour(
      () => setReadings((was) => was + 1),
      () => undefined,
    );
  }, [performance, each]);
  useEffect(
    () =>
      performance.warnings(setWarnings, () => {
        setWarnings([]);
      }),
    [performance],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new reading is a reason to read the record again.
  const readRecord = useCallback(() => performance.timeline(span), [performance, span, readings]);
  const keepRecord = useCallback((timeline: Timeline) => setRead({ span, timeline }), [span]);
  const readNow = useCallback(() => performance.now(), [performance]);
  useReads(readRecord, keepRecord, each ? ifFailed : everyStep, setRecordFails);
  useReads(readNow, setNow, everyNow, setNowFails);
  const error =
    (recordFails && `Couldn’t read the record: ${recordFails}`) ||
    (nowFails && `Couldn’t read what is used now: ${nowFails}`);
  return { timeline: read?.span === span ? read.timeline : null, now, warnings, error };
}

/** Where the lanes are in the list, for what lies over all of them. */
function useLanes(list: RefObject<HTMLDivElement | null>, any: boolean) {
  const width = useWidth(list);
  const [lanes, setLanes] = useState<{ left: number; width: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again when the list's width changes or it gets its first row.
  useLayoutEffect(() => {
    const lane = list.current?.querySelector(".kd-lane");
    const box = lane?.getBoundingClientRect();
    const left = list.current?.getBoundingClientRect().left ?? 0;
    setLanes(box ? { left: box.left - left, width: box.width } : null);
  }, [width, any, list]);
  return lanes;
}

const MOST_TICKS = 5;
/** The room for one, with its weekday. */
const TICK_PX = 88;
/** The times over the lanes, as many as fit before "now". */
function ticks({ from, step, steps }: Timeline, span: Span, width: number): { share: number; time: string }[] {
  const count = Math.max(1, Math.min(MOST_TICKS, Math.floor(width / TICK_PX) - 1));
  return Array.from({ length: count }, (_, i) => {
    const at = new Date(from + (i / count) * step * steps);
    const day = span === "7 days" ? `${at.toLocaleDateString([], { weekday: "short" })} ` : "";
    return { share: i / count, time: `${day}${timeOfDay(at)}` };
  });
}

/** The longest slow moment of each step, so that none lies over another. */
function marked(timeline: Timeline): SlowMoment[] {
  const by = new Map<number, SlowMoment>();
  for (const moment of timeline.slow) {
    const step = stepOf(timeline, moment.at);
    if ((by.get(step)?.ms ?? 0) < moment.ms) by.set(step, moment);
  }
  return [...by.values()];
}

/** What the view's keys do: those you can change by their shortcuts, the others by the key. */
type Acts = { bound: Partial<Record<ShortcutId, () => void>>; fixed: Record<string, () => void> };

/** Whether a key is the view's: pressed in it, or on what the window holds it in while nothing in it has the focus. */
function isOurs(e: KeyboardEvent, view: HTMLElement | null): boolean {
  if (!view || isAside(view) || e.defaultPrevented || typing(e.target)) return false;
  return e.target instanceof Node && (view.contains(e.target) || e.target.contains(view)) && !layerOpen(view);
}

function useViewKeys(view: RefObject<HTMLElement | null>, acts: Acts, step: (e: KeyboardEvent) => void) {
  const latest = useRef({ acts, step });
  latest.current = { acts, step };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isOurs(e, view.current)) return;
      if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey) return latest.current.step(e);
      const { bound, fixed } = latest.current.acts;
      const act = actOf(e, bound) ?? fixed[keyOf(e, isMac()) ?? ""];
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);
}

const cells = (used: ProcessRow["used"]) => [used ? percent(used.cpu) : "–", used ? size(used.mb) : "–"];

type Session = Runs & { ring: RingState; path: string };
type Change = (to: Partial<PerformanceAt>) => void;
/** Starts a session in a folder and has it work in `folders` too; resolves with its id. */
type Start = (cwd: string, folders: string[], words: string) => Promise<string>;

/** What starting the session that improves MoonVane needs from the window, which outlives this view. */
interface Improve {
  start: Start;
  /** Whether one starts, also from before you went elsewhere and came back. */
  starting: boolean;
  onStarting: (starting: boolean) => void;
  /** Sends the first message to the session that just started, and shows it when `stays`. */
  onStarted: (id: string, message: string, stays: boolean) => void;
  /** Says why it didn't start to whoever left this view meanwhile. */
  onFailed: (why: string) => void;
}

/** Starts the session that improves MoonVane, on a press alone. `failed` says why it didn't. */
function useImprove(performance: PerformanceBridge, to: Improve) {
  const [failed, setFailed] = useState<string | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const improve = async (asked: Asked, from: number) => {
    if (to.starting) return;
    to.onStarting(true);
    setFailed(null);
    try {
      const time = timeOf(asked, from, Date.now());
      const { checkout, folder, readings } = await performance.improve(time.from, time.to);
      const message = taskOf(asked, readings);
      // Starting can take a while, and whoever went elsewhere meanwhile stays there.
      to.onStarted(await to.start(checkout, [folder], message), message, here.current);
    } catch (err) {
      (here.current ? setFailed : to.onFailed)(errorText(err));
    }
    to.onStarting(false);
  };
  return { failed, improve };
}

/** Manages stopping a session's child process behind confirmation. */
function useStopProcess(performance: PerformanceBridge) {
  const [target, setTarget] = useState<StopTarget | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);
  const confirm = async () => {
    if (!target || stopping) return;
    setStopping(true);
    setStopError(null);
    try {
      await performance.stopProcess(target.session, target.pid);
      setTarget(null);
    } catch (err) {
      setStopError(errorText(err));
      setTarget(null);
    }
    setStopping(false);
  };
  return { target, setTarget, stopping, stopError, confirm };
}

/** One process says nothing that its row doesn't. */
const opens = (row: Row | undefined): boolean => row !== undefined && row.processes.length > 1;
/** What opens a row to its processes, or closes it. */
const toggled = (row: Row | undefined, { open }: PerformanceAt): Partial<PerformanceAt> =>
  row && opens(row) ? { open: open === row.key ? null : row.key } : {};

export function PerformanceView(props: {
  performance: PerformanceBridge;
  sessions: readonly Session[];
  now: number;
  at: PerformanceAt;
  onAt: (change: (was: PerformanceAt) => PerformanceAt) => void;
  onSession: (id: string) => void;
  improving: Improve;
}) {
  const { performance, sessions, at, onAt, onSession } = props;
  const { starting } = props.improving;
  const { failed, improve } = useImprove(performance, props.improving);
  const { timeline, now, warnings, error } = useUse(performance, at.span);
  const stop = useStopProcess(performance);
  const view = useRef<HTMLElement>(null);
  const list = () => view.current?.querySelector(".kd-performance-lanes");
  /** Whether a row had the focus as ⇥ took you to another time. */
  const fromRow = useRef(false);

  // A line that stood at a time the record no longer has goes back to now.
  const cut = timeline && at.at !== null && at.at >= timeline.from ? at.at : null;
  const rows = useMemo(
    () => (timeline ? rowsOf(timeline, now, cut, sessions) : { sessions: [], parts: [] }),
    [timeline, now, cut, sessions],
  );
  const all = [...rows.sessions, ...rows.parts];
  const picked = all.find(({ key }) => key === at.picked) ?? all[0];
  const slow = timeline?.slow.find((moment) => moment.at === cut);

  const change: Change = (to) => onAt((was) => ({ ...was, ...to }));
  const last = (timeline?.steps ?? 1) - 1;
  const index = timeline && cut !== null ? stepOf(timeline, cut) : last;
  const goTo = (to: number) =>
    timeline && change({ at: to >= last ? null : timeline.from + (Math.max(to, 0) + 0.5) * timeline.step });
  const goToSlow = (by: -1 | 1) => {
    const next = slowBeside(timeline?.slow ?? [], cut, by);
    if (next) change({ at: next.at });
  };
  const chips = useKeys();
  const improveIt = () => timeline && void improve(slow ? { moment: slow } : { span: at.span }, timeline.from);
  const toNow = () => change({ at: null });
  const earlier = () => goTo(index - 1);
  const later = () => goTo(index + 1);
  useViewKeys(
    view,
    {
      bound: {
        "performance.memory": () => change({ memory: !at.memory }),
        "performance.now": toNow,
        "performance.open": () => change(toggled(picked, at)),
        "performance.improve": improveIt,
      },
      fixed: {
        ...{ H: earlier, L: later, ArrowLeft: earlier, ArrowRight: later },
        ...{ "[": () => goToSlow(-1), "]": () => goToSlow(1) },
      },
    },
    (e) =>
      stepTabs(e, SPANS, at.span, (span) => {
        fromRow.current ||= list()?.contains(document.activeElement) ?? false;
        change({ span, at: null });
      }),
  );
  // The rows go while another time is read, and the focus with them.
  useEffect(() => {
    if (!timeline || !fromRow.current) return;
    fromRow.current = false;
    const [has, its] = [document.activeElement, view.current];
    // Whoever went to something else meanwhile stays there. What the view is in only holds the focus for it.
    if (its && (has?.contains(its) || its.contains(has))) its.querySelector<HTMLElement>("[data-view-focus]")?.focus();
  }, [timeline]);

  return (
    <section ref={view} className="kd-performance" aria-label="Performance">
      <header className="kd-performance-head">
        <h1 className="kd-performance-title">
          Performance
          <HelpMark part="performance" />
        </h1>
        <div className="kd-performance-spans">
          <RadioGroup
            className="kd-tab-strip"
            aria-label="How far back"
            value={at.span}
            onValueChange={(to) => change({ span: SPANS.find((span) => span === to) ?? at.span, at: null })}
          >
            {SPANS.map((span) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={span} className="kd-tab">
                <Radio value={span} className="kd-sr-only" />
                {span}
              </label>
            ))}
          </RadioGroup>
          <Kbd keys="⇥" />
          <HelpMark part="performance.time" />
        </div>
        <Button variant="quiet" kbd={chips("performance.now")} disabled={cut === null} onClick={toNow}>
          Now
        </Button>
        <Button
          variant="secondary"
          disabled={!timeline || starting}
          {...(!slow && { kbd: chips("performance.improve") })}
          onClick={() => timeline && void improve({ span: at.span }, timeline.from)}
        >
          Improve MoonVane with Claude
        </Button>
        <HelpMark part="performance.improve" />
      </header>
      <div className="kd-performance-main">
        <PerformanceNotices
          {...{ error, failed, starting, warnings, sessions, slow }}
          stopError={stop.stopError}
          onStop={stop.setTarget}
          onImprove={improveIt}
        />
        {timeline ? (
          <Lanes {...{ timeline, rows, sessions, picked, at, index, change, goTo, onSession, onStop: stop.setTarget }}>
            {noteOf(timeline, all, cut, props.now, at.memory)}
          </Lanes>
        ) : (
          !error && <p className="kd-performance-note">Reading the record…</p>
        )}
      </div>
      <HelpKeys hints={hintsOf(chips, picked, (timeline?.slow.length ?? 0) > 0, at.memory)} />
      {stop.target && (
        <StopProcessSheet
          target={stop.target}
          stopping={stop.stopping}
          onConfirm={() => void stop.confirm()}
          onClose={() => stop.setTarget(null)}
        />
      )}
    </section>
  );
}

const mostMb = (rows: readonly Row[]) => Math.max(250, ...rows.flatMap(({ lane }) => lane.map((its) => its?.mb ?? 0)));

function PerformanceNotices(props: {
  error: string | false | null;
  failed: string | null;
  stopError: string | null;
  starting: boolean;
  warnings: readonly PerformanceWarning[];
  sessions: readonly Session[];
  slow: SlowMoment | undefined;
  onStop: (target: StopTarget) => void;
  onImprove: () => void;
}) {
  const { error, failed, stopError, starting, warnings, sessions, slow, onStop, onImprove } = props;
  return (
    <>
      {error && (
        <p className="kd-performance-error" role="alert">
          {error}
        </p>
      )}
      {failed && (
        <p className="kd-performance-error" role="alert">
          Couldn’t start a session: {failed}
        </p>
      )}
      {stopError && (
        <p className="kd-performance-error" role="alert">
          Couldn’t stop process: {stopError}
        </p>
      )}
      {starting && (
        <p className="kd-performance-note" role="status">
          Starting a session in your checkout of MoonVane…
        </p>
      )}
      {warnings.length > 0 && <WarningStrip warnings={warnings} sessions={sessions} onStop={onStop} />}
      {slow && <Slow moment={slow} starting={starting} onImprove={onImprove} />}
    </>
  );
}

/** With seconds where a step is less than a minute, so that each has a time of its own. */
const timeOfLine = ({ step }: Timeline, cut: number, now: number) =>
  step < 60_000 ? new Date(cut).toLocaleTimeString("en-GB", { timeStyle: "medium" }) : clockTime(cut, now);

/** What the lanes and the numbers are, in words. */
function noteOf(timeline: Timeline, rows: readonly Row[], cut: number | null, now: number, memory: boolean): string {
  const used = sum(rows.map((row) => row.used));
  const total = used ? `: ${percent(used.cpu)} and ${size(used.mb)} in all` : "";
  const minutes = Math.round(timeline.step / 60_000);
  return [
    memory
      ? `The lanes show memory, up to ${size(mostMb(rows))}.`
      : "The lanes show CPU, up to 200 %, which is two cores.",
    `The numbers are those ${cut === null ? "now" : `at the line, ${timeOfLine(timeline, cut, now)}`}${total}.`,
    ...(minutes > 1 ? [`Each step has the most of ${minutes} minutes.`] : []),
  ].join(" ");
}

/** Warning strip over the lanes when a session child process stays over CPU or memory thresholds. */
function WarningStrip(props: {
  warnings: readonly PerformanceWarning[];
  sessions: readonly Session[];
  onStop: (target: StopTarget) => void;
}) {
  const { warnings, sessions, onStop } = props;
  const top = warnings[0];
  if (!top) return null;
  const sessionName = sessions.find((s) => s.link === top.session)?.name ?? "a session";
  const mins = Math.max(1, Math.round(top.forMs / 60_000));
  const what =
    top.kind === "cpu"
      ? `${top.name} has used ${percent(top.cpu)} CPU for ${mins} min`
      : `${top.name} memory reached ${size(top.mb)} and keeps climbing`;
  const more = warnings.length > 1 ? ` (+${warnings.length - 1} more)` : "";
  return (
    <div className="kd-performance-warning" role="status">
      <TriangleAlert aria-hidden="true" />
      <p>
        <b>{what}</b> in {sessionName} (PID {top.pid}){more}.
      </p>
      <Button
        variant="secondary"
        onClick={() => onStop({ session: top.session, sessionName, pid: top.pid, name: top.name })}
      >
        Stop process…
      </Button>
    </div>
  );
}

/** The rows with their lanes, and what lies over all of them. */
function Lanes(props: {
  timeline: Timeline;
  rows: { sessions: Row[]; parts: Row[] };
  sessions: readonly Session[];
  picked: Row | undefined;
  at: PerformanceAt;
  /** The step the line stands at. */
  index: number;
  change: Change;
  goTo: (step: number) => void;
  onSession: (id: string) => void;
  onStop: (target: StopTarget) => void;
  /** What stands under the lanes. */
  children: string;
}) {
  const { timeline, rows, sessions, picked, at, index, change, goTo, onSession, onStop, children } = props;
  const list = useRef<HTMLDivElement>(null);
  const lanes = useLanes(list, rows.sessions.length + rows.parts.length > 0);
  const of = at.memory ? "mb" : "cpu";
  const most = at.memory ? mostMb([...rows.sessions, ...rows.parts]) : MOST_CPU;
  const laneOf = ({ name, lane }: ProcessRow) => {
    const peak = Math.max(0, ...lane.map((its) => its?.[of] ?? 0));
    const label = `${name}: at most ${at.memory ? size(peak) : percent(peak)}`;
    return <Lane {...{ lane, of, most, label }} steps={timeline.steps} />;
  };
  // A press on a lane puts the line there. It also picks the row, whose title lies over the whole of it.
  const onPress = (e: MouseEvent) => {
    const box = list.current?.getBoundingClientRect();
    if (!lanes || !box || !(e.target instanceof Element) || !e.target.closest(".kd-list-row")) return;
    if (e.target.closest(".kd-performance-stop-btn")) return;
    const share = (e.clientX - box.left - lanes.left) / lanes.width;
    if (share >= 0 && share <= 1) goTo(Math.round(share * (timeline.steps - 1)));
  };
  const groups = [
    { title: "Sessions", count: sessions.length, its: rows.sessions },
    { title: "MoonVane", count: rows.parts.length, its: rows.parts },
  ];
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: H and L move the line by key. */}
      <div ref={list} className="kd-performance-lanes" onClick={onPress}>
        {lanes && (
          <Axis {...{ timeline, lanes, index }} span={at.span} onSlow={(moment) => change({ at: moment.at })} />
        )}
        <GroupedList columns={COLUMNS} title="minmax(160px, 1fr)">
          {groups.map(
            ({ title, count, its }) =>
              its.length > 0 && (
                <ListGroup key={title} title={title} count={count}>
                  {its.map((row) => (
                    <OneRow
                      key={row.key}
                      {...{ row, laneOf, change, onSession, onStop }}
                      session={sessions.find(({ id }) => id === row.session)}
                      picked={row === picked}
                      open={at.open === row.key && opens(row)}
                      onToggle={() => change(toggled(row, at))}
                    />
                  ))}
                </ListGroup>
              ),
          )}
        </GroupedList>
      </div>
      <p className="kd-performance-note">{children}</p>
    </>
  );
}

function OneRow(props: {
  row: Row;
  session: Session | undefined;
  picked: boolean;
  open: boolean;
  laneOf: (row: ProcessRow) => ReactNode;
  change: Change;
  onToggle: () => void;
  onSession: (id: string) => void;
  onStop: (target: StopTarget) => void;
}) {
  const { row, session, picked, open, laneOf, change, onToggle, onSession, onStop } = props;
  const chips = useKeys();
  const pick = () => change({ picked: row.key });
  // A part of MoonVane has nowhere to go, so ↵ opens what it is made of.
  const goes = session ? () => onSession(session.id) : onToggle;
  const its: MenuAction[] = opens(row)
    ? [
        {
          label: open ? "Close its processes" : "Open to its processes",
          keys: chips("performance.open"),
          onSelect: onToggle,
        },
      ]
    : [];
  return (
    <ListRow
      icon={session ? <StatusRing state={session.ring} size={14} /> : <AppWindow />}
      title={row.name}
      number=""
      picked={picked}
      onFocus={pick}
      onPick={pick}
      onOpen={goes}
      columns={COLUMNS}
      cells={[laneOf(row), ...cells(row.used)]}
      {...(opens(row) && {
        marked: (
          <>
            <span className="kd-performance-name">{row.name}</span> <Chevron open={open} />
          </>
        ),
        body: open ? (
          <Processes
            rows={row.processes}
            laneOf={laneOf}
            sessionLink={session?.link}
            sessionName={row.name}
            onStop={onStop}
          />
        ) : null,
      })}
      {...(session && {
        menu: {
          top: { kind: "header", ring: session.ring, name: session.name, folder: session.path },
          groups: [[{ label: "Go to session", keys: "↵", onSelect: goes }, ...its]],
        },
      })}
    />
  );
}

function hintsOf(chips: Chips, row: Row | undefined, slow: boolean, memory: boolean): KeyHint[] {
  return [
    [["H", "L"], "earlier, later"],
    ...(slow ? [[["[", "]"], "slow moments"] as const] : []),
    [["J", "K"], "next, previous"],
    ...(opens(row) ? [[[chips("performance.open")], "open to its processes"] as const] : []),
    [[chips("performance.memory")], memory ? "lanes show CPU" : "lanes show memory"],
    ...(row?.session ? [[["↵"], "go to session"] as const] : []),
    [[chips("performance.now")], "now"],
  ];
}

function Slow(props: { moment: SlowMoment; starting: boolean; onImprove: () => void }) {
  const { what, why } = slowWords(props.moment);
  const chips = useKeys();
  return (
    <div className="kd-performance-slow">
      <TriangleAlert aria-hidden="true" />
      <p role="status">
        <b>{what}</b> {why}
      </p>
      <Button variant="primary" kbd={chips("performance.improve")} disabled={props.starting} onClick={props.onImprove}>
        Improve this with Claude
      </Button>
    </div>
  );
}

/** The times, the slow moments and the line, over all the lanes. */
function Axis(props: {
  timeline: Timeline;
  span: Span;
  lanes: { left: number; width: number };
  /** The step the line stands at. */
  index: number;
  onSlow: (moment: SlowMoment) => void;
}) {
  const { timeline, span, lanes, index, onSlow } = props;
  const shareOf = (step: number) => `${(step / Math.max(timeline.steps - 1, 1)) * 100}%`;
  return (
    <div className="kd-performance-axis" style={lanes}>
      <div className="kd-performance-times" aria-hidden="true">
        {ticks(timeline, span, lanes.width).map(({ share, time }) => (
          <span key={share} style={{ left: `${share * 100}%` }}>
            {time}
          </span>
        ))}
        <span>now</span>
      </div>
      {marked(timeline).map((moment) => (
        <button
          key={moment.at}
          type="button"
          tabIndex={-1}
          className="kd-performance-mark"
          style={{ left: shareOf(stepOf(timeline, moment.at)) }}
          title={slowWords(moment).what}
          onClick={(e) => {
            e.stopPropagation();
            onSlow(moment);
          }}
        >
          <TriangleAlert aria-label={slowWords(moment).what} />
        </button>
      ))}
      <div className="kd-performance-line" style={{ left: shareOf(index) }} />
    </div>
  );
}

function ProcessItem(props: {
  row: ProcessRow;
  laneOf: (row: ProcessRow) => ReactNode;
  target: StopTarget | null;
  onStop: (target: StopTarget) => void;
}) {
  const { row, laneOf, target, onStop } = props;
  const rowContent = (
    <li className="kd-list-row">
      <span />
      <span className="kd-performance-process">
        <span className="kd-performance-process-name">{row.name}</span>
        {target && (
          <Button
            variant="quiet"
            className="kd-performance-stop-btn"
            aria-label={`Stop ${row.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onStop(target);
            }}
          >
            Stop
          </Button>
        )}
      </span>
      <span>{laneOf(row)}</span>
      {cells(row.used).map((cell, i) => (
        <span key={COLUMNS[i + 1]?.name} className="kd-list-cell" data-numeric="true">
          {cell}
        </span>
      ))}
    </li>
  );
  if (!target) return rowContent;
  return (
    <ContextMenu
      top={{ kind: "title", title: row.name, at: `PID ${target.pid}` }}
      groups={[[{ label: "Stop process…", destructive: true, onSelect: () => onStop(target) }]]}
    >
      {rowContent}
    </ContextMenu>
  );
}

function Processes(props: {
  rows: readonly ProcessRow[];
  laneOf: (row: ProcessRow) => ReactNode;
  sessionLink: string | undefined;
  sessionName: string;
  onStop: (target: StopTarget) => void;
}) {
  const { rows, laneOf, sessionLink, sessionName, onStop } = props;
  return (
    <ul className="kd-performance-processes">
      {rows.map((row) => {
        const target =
          sessionLink && row.stoppable && row.pid !== undefined
            ? { session: sessionLink, sessionName, pid: row.pid, name: row.name }
            : null;
        return <ProcessItem key={row.name} row={row} laneOf={laneOf} target={target} onStop={onStop} />;
      })}
    </ul>
  );
}
