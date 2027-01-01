// What the Performance view's rows say (plan PM4): each session and each part of MoonVane, with its lane and what it used
// at the line. No React, so tests give it any record.

import type { Lane, SlowMoment, Timeline, Used, UsedBy } from "../../shared/performance.js";

/** A running session as the window names it, known in the record by its link. */
export interface Runs {
  id: string;
  link: string;
  name: string;
}

export interface ProcessRow {
  name: string;
  lane: Lane;
  used: Used | null;
  /** Live pid when this process is running now. */
  pid?: number;
  /** True when this process is a live child of a session that MoonVane may stop safely. */
  stoppable?: true;
}

export interface Row extends ProcessRow {
  /** Its part's name, its session's link, or `CLOSED`. */
  key: string;
  /** The session it is, while that runs. */
  session: string | null;
  processes: ProcessRow[];
}

/** The sessions that have closed since, which nothing names any more, have one row together. */
const CLOSED = "closed";

/** In the order they stand; those that used nothing are left out. */
const PARTS: readonly (readonly [part: string, name: string])[] = [
  ["window", "Window"],
  ["main", "Main"],
  ["sessions", "Session host"],
  ["graphics", "Graphics"],
  ["drawings", "Drawings"],
  ["reads", "Claude’s reads"],
  ["sync", "Sync"],
  ["terminals", "Terminals"],
  ["other", "Other"],
];

export const sum = (all: readonly (Used | null | undefined)[]): Used | null =>
  all.reduce<Used | null>(
    (total, its) => (its ? { cpu: its.cpu + (total?.cpu ?? 0), mb: its.mb + (total?.mb ?? 0) } : (total ?? null)),
    null,
  );

const together = (lanes: readonly Lane[]): Lane =>
  Array.from({ length: Math.max(0, ...lanes.map((lane) => lane.length)) }, (_, i) => sum(lanes.map((lane) => lane[i])));

/** The step that `at` falls in. */
export const stepOf = ({ from, step }: Timeline, at: number): number => Math.floor((at - from) / step);

const took = (lane: Lane) => lane.reduce((all, its) => all + (its?.cpu ?? 0), 0);

/**
 * The rows at `at`, or now by what was read a moment ago. The sessions stand by how much they used over the whole time,
 * so none moves while you look.
 */
export function rowsOf(
  timeline: Timeline,
  now: UsedBy | null,
  at: number | null,
  running: readonly Runs[],
): { sessions: Row[]; parts: Row[] } {
  const nowOf = (key: string, name?: string) =>
    name === undefined
      ? (now?.sessions[key] ?? now?.parts[key])
      : sum((now?.processes ?? []).filter((its) => its.of === key && its.name === name));
  const usedAt = (lane: Lane, key: string, name?: string) =>
    (at === null ? nowOf(key, name) : lane[stepOf(timeline, at)]) ?? null;
  const row = (key: string, name: string, session: string | null, lane: Lane): Row => {
    const names = new Set([
      ...Object.keys(timeline.processes[key] ?? {}),
      ...(now?.processes ?? []).filter((its) => its.of === key).map((its) => its.name),
    ]);
    const processes = [...names].map((process): ProcessRow => {
      const its = timeline.processes[key]?.[process] ?? [];
      const live =
        at === null
          ? (now?.processes ?? []).find((p) => p.of === key && p.name === process && p.stoppable && p.pid !== undefined)
          : undefined;
      return {
        name: process,
        lane: its,
        used: usedAt(its, key, process),
        ...(live?.pid !== undefined ? { pid: live.pid, stoppable: true as const } : {}),
      };
    });
    processes.sort((a, b) => took(b.lane) - took(a.lane) || (b.used?.mb ?? 0) - (a.used?.mb ?? 0));
    return { key, name, session, lane, used: usedAt(lane, key), processes };
  };
  const links = new Set(running.map(({ link }) => link));
  const closed = Object.entries(timeline.sessions).flatMap(([link, lane]) => (links.has(link) ? [] : [lane]));
  const sessions = running
    .map(({ id, link, name }) => row(link, name, id, timeline.sessions[link] ?? []))
    .sort((a, b) => took(b.lane) - took(a.lane));
  if (closed.length > 0) {
    const lane = together(closed);
    const name = closed.length === 1 ? "A session closed since" : `${closed.length} sessions closed since`;
    sessions.push({ key: CLOSED, name, session: null, lane, used: usedAt(lane, CLOSED), processes: [] });
  }
  const parts = PARTS.flatMap(([part, name]) => {
    const lane = timeline.parts[part];
    return lane || now?.parts[part] ? [row(part, name, null, lane ?? [])] : [];
  });
  return { sessions, parts };
}

export const percent = (cpu: number): string => `${Math.round(cpu * 100)} %`;
export const size = (mb: number): string => (mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1000).toFixed(1)} GB`);

/** What the window showed, in the words the preload writes of it (`view <route>`). */
const VIEWS: Record<string, string> = {
  session: "a session",
  home: "New session",
  "needs-you": "Needs you",
  pulls: "Pull requests",
  devops: "Work",
  history: "History",
  performance: "Performance",
  cloud: "a cloud session",
  settings: "Settings",
  tour: "the Tour",
};

/** What stood still, for how long, and what is known of why. */
export function slowWords({ where, ms, busyMs, doing }: SlowMoment): { what: string; why: string } {
  if (where === "main") {
    const what = `MoonVane stood still for ${ms} ms`;
    const waited = busyMs < ms / 2 ? "it mostly waited for something else" : "";
    return { what, why: [doing ? `while it answered ${doing}` : "", waited].filter(Boolean).join("; ") };
  }
  const view = VIEWS[/^view ([\w-]+)/.exec(doing ?? "")?.[1] ?? ""];
  const press = doing?.includes("after a key or a press") ? ", after a key or a press" : "";
  return { what: `The window stood still for ${ms} ms`, why: view ? `while it showed ${view}${press}` : "" };
}

/** The slow moment before `at`, or after it. */
export function slowBeside(slow: readonly SlowMoment[], at: number | null, by: -1 | 1): SlowMoment | undefined {
  if (by === 1) return at === null ? undefined : slow.find((its) => its.at > at);
  return slow.findLast((its) => at === null || its.at < at);
}
