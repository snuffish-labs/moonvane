// The line at the sidebar's foot (plan PM4, board PM-foot): what MoonVane and its sessions use, over the last hour. It
// loads with the first reading and keeps its own state, so a reading draws nothing else in the window again.

import { HoverCard, HoverCardContent, HoverCardTrigger } from "@ui-sdk/react/hover-card";
import { AppWindow, TriangleAlert } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PerformanceBridge, PerformanceWarning, Lane as Steps, Timeline } from "../../shared/performance.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { clockTime } from "../clock.js";
import { Lane } from "./Lane.js";
import { percent, type Row, type Runs, rowsOf, size, slowWords, sum } from "./rows.js";
import "./performance.css";

/** A session that used less over the last reading counts as idle: a hundredth of a core. */
const IDLE_CPU = 0.01;
/** As many busy sessions as the card has lines for. */
const MOST_BUSY = 4;

const total = (lanes: readonly Steps[], steps: number): Steps =>
  Array.from({ length: steps }, (_, i) => sum(lanes.map((lane) => lane[i])));

export function PerformanceFoot(props: {
  performance: PerformanceBridge;
  sessions: readonly (Runs & { ring: RingState })[];
  onOpen: () => void;
  onError: (why: string) => void;
}) {
  const { performance, sessions, onOpen, onError } = props;
  const [hour, setHour] = useState<Timeline | null>(null);
  const [warnings, setWarnings] = useState<PerformanceWarning[]>([]);
  const [open, setOpen] = useState(false);
  // The card would lie over the view that a press leads to, also when it was about to open as you pressed.
  const pressed = useRef(false);
  const again = () => {
    pressed.current = false;
  };
  useEffect(
    () => performance.hour(setHour, (err) => onError(`Couldn’t read what MoonVane uses: ${err.message}`)),
    [performance, onError],
  );
  useEffect(
    () =>
      performance.warnings(setWarnings, () => {
        setWarnings([]);
      }),
    [performance],
  );
  if (!hour) return null;
  const lane = total([...Object.values(hour.parts), ...Object.values(hour.sessions)], hour.steps);
  const last = lane.findLast((its) => its !== null);
  if (!last) return null;
  const warn = warnings[0];
  const warnLabel = warn ? `, warning: ${warn.name}` : "";
  return (
    <HoverCard open={open} onOpenChange={(to) => setOpen(to && !pressed.current)}>
      <HoverCardTrigger
        render={<button type="button" />}
        className="kd-performance-foot"
        data-warning={warn ? "true" : undefined}
        aria-label={`Performance: CPU ${percent(last.cpu)}, ${size(last.mb)}${warnLabel}`}
        onPointerEnter={again}
        onPointerLeave={again}
        onFocus={again}
        onClick={(e) => {
          pressed.current = true;
          setOpen(false);
          // The view's keys work at once, also when it was open already.
          e.currentTarget.blur();
          onOpen();
        }}
      >
        <span className="kd-performance-foot-cpu">
          {warn && <TriangleAlert className="kd-performance-foot-warn" aria-hidden="true" />}
          <span className="kd-performance-foot-name">CPU </span>
          {percent(last.cpu)}
        </span>
        <Lane {...{ lane, steps: hour.steps, of: "cpu", most: mostOf(lane), label: "over the last hour" }} />
        <span>{size(last.mb)}</span>
      </HoverCardTrigger>
      <HoverCardContent className="kd-performance-card" side="right" align="end" sideOffset={4}>
        <Card hour={hour} sessions={sessions} warnings={warnings} />
      </HoverCardContent>
    </HoverCard>
  );
}

/** The height of a curve that has no scale beside it: a core at least, so that next to nothing stays low. */
const mostOf = (lane: Steps) => Math.max(1, ...lane.map((its) => its?.cpu ?? 0));

function Card({
  hour,
  sessions,
  warnings,
}: {
  hour: Timeline;
  sessions: readonly (Runs & { ring: RingState })[];
  warnings: readonly PerformanceWarning[];
}) {
  const now = hour.from + hour.step * hour.steps;
  const latest = Math.max(...[...Object.values(hour.parts)].map((lane) => lane.findLastIndex((its) => its !== null)));
  const { sessions: rows, parts } = rowsOf(hour, null, hour.from + latest * hour.step, sessions);
  const running = rows
    .filter((row) => row.session !== null && row.used !== null)
    .sort((a, b) => (b.used?.cpu ?? 0) - (a.used?.cpu ?? 0));
  const busy = running.filter((row) => (row.used?.cpu ?? 0) >= IDLE_CPU).slice(0, MOST_BUSY);
  const idle = running.filter((row) => !busy.includes(row));
  const own = { lane: total(Object.values(hour.parts), hour.steps), used: sum(parts.map(({ used }) => used)) };
  const slow = hour.slow.at(-1);
  const words = slow && slowWords(slow);
  const warn = warnings[0];
  const warnSession = warn ? (sessions.find((s) => s.link === warn.session)?.name ?? "a session") : null;
  const line = (key: string, icon: ReactNode, name: string, { lane, used }: Pick<Row, "lane" | "used">) => (
    <li key={key}>
      {icon}
      <span className="kd-performance-card-name">{name}</span>
      <Lane {...{ lane, steps: hour.steps, of: "cpu", most: mostOf(lane), label: `${name} over the last hour` }} />
      <span>{used && percent(used.cpu)}</span>
      <span>{used && size(used.mb)}</span>
    </li>
  );
  return (
    <>
      <p className="kd-performance-card-title">
        <b>Performance</b> <span>the last 30 s, and the last hour</span>
      </p>
      <ul>
        {busy.map((row) =>
          line(
            row.key,
            <StatusRing state={sessions.find(({ id }) => id === row.session)?.ring ?? "idle"} size={14} />,
            row.name,
            row,
          ),
        )}
        {idle.length > 0 && (
          <li className="kd-performance-card-idle">
            {`${idle.length} ${busy.length > 0 ? "other" : "idle"} ${idle.length === 1 ? "session" : "sessions"}, ${size(sum(idle.map(({ used }) => used))?.mb ?? 0)}`}
          </li>
        )}
      </ul>
      <ul>{line("own", <AppWindow aria-hidden="true" />, "MoonVane itself", own)}</ul>
      {warn && (
        <p className="kd-performance-card-slow">
          <TriangleAlert aria-hidden="true" />
          <span>
            {warn.name} {warn.kind === "cpu" ? `at ${percent(warn.cpu)} CPU` : `at ${size(warn.mb)}`}
            <small>in {warnSession}, press to inspect or stop</small>
          </span>
        </p>
      )}
      {slow && words && (
        <p className="kd-performance-card-slow">
          <TriangleAlert aria-hidden="true" />
          <span>
            {words.what}
            <small>{[clockTime(slow.at, now), words.why].filter(Boolean).join(", ")}</small>
          </span>
        </p>
      )}
    </>
  );
}
