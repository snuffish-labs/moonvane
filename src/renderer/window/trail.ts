// Where you have been in the window, for Back and Forward (plan BF1). It watches what shows, so every way to a place
// counts by itself, and it keeps only where you were, never what you wrote there: going back must not undo that.

import type { Inbox, Work } from "@moonvane/azure-devops/protocol";
import { runKey } from "@moonvane/pulls/protocol";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Way } from "../../shared/ipc.js";
import type { CoordinatorTab } from "../coordinator/place.js";
import { onGitHub } from "../devops/host.js";
import type { Runs } from "../devops/pipelines/usePipelines.js";
import { type DevOpsAt, type DevOpsTab, threadKey } from "../devops/place.js";
import type { LibraryAt } from "../library/place.js";
import { keyOf } from "../pulls/next.js";
import type { PullsAt } from "../pulls/place.js";
import { closesItems, hasOpen } from "./closes.js";
import {
  behindOf,
  moved,
  overOf,
  type Route,
  rowOf,
  type SessionAt,
  sessionOf,
  shownOf,
  type To,
  type View,
} from "./route.js";
import type { WorkspaceEntry } from "./Window.js";

/** One place you were at: what you would call a page. */
type Stop =
  | { view: "session"; id: string | null; over: SessionAt["over"]; asReviewer: boolean; tab: CoordinatorTab }
  | { view: "cloud"; id: string | null }
  | { view: "pulls"; open: { key: string; asReviewer: boolean } | null; from: PullsAt["from"] }
  | { view: "devops"; tab: DevOpsTab; open: DevOpsAt["open"]; run: string | null; from: DevOpsAt["from"] }
  | { view: "library"; making: LibraryAt["making"] }
  | { view: "settings" | "tour"; behind: Stop }
  | { view: Exclude<View, "session" | "cloud" | "pulls" | "devops" | "library" | "settings" | "tour"> };

/** Where you are, what was before it and what you went back from, each nearest last. */
export type Trail = { back: readonly Stop[]; now: Stop; forward: readonly Stop[] };

/** What moved the window when you didn't: the app itself, or a view it leaves again by itself for what you opened. */
export type Mover = "app" | "passing" | null;

/** As many as a browser keeps for a tab. */
const MOST = 50;

/** Where a route is. `behind`: the route under Settings and the Tour, which they go back to. */
export function stopOf(route: Route, behind: Route = behindOf(route)): Stop {
  const { view, session, cloud, pulls, devops, library } = route;
  switch (view) {
    case "session": {
      const { id, over, own, page } = session;
      return { view, id, over, asReviewer: over === "pull" && own?.asReviewer === true, tab: page.tab };
    }
    case "cloud":
      return { view, id: cloud.id };
    case "pulls": {
      const { open, from } = pulls;
      return { view, open: open && { key: open.key, asReviewer: open.asReviewer }, from };
    }
    case "devops": {
      const { tab, open, pipelines, from } = devops;
      const run = tab === "pipelines" && pipelines.open ? pipelines.picked : null;
      return { view, tab, open, run, from };
    }
    case "library":
      return { view, making: library.making };
    case "settings":
    case "tour":
      return { view, behind: stopOf(behind) };
    default:
      return { view };
  }
}

/** What tells one stop from another. */
function nameOf(stop: Stop): string {
  switch (stop.view) {
    case "session":
      return JSON.stringify([stop.view, stop.id, stop.over, stop.asReviewer, stop.tab]);
    case "cloud":
      return JSON.stringify([stop.view, stop.id]);
    case "pulls":
      return JSON.stringify([stop.view, stop.open?.key, stop.open?.asReviewer]);
    case "devops":
      return JSON.stringify([stop.view, stop.tab, stop.open.map(threadKey), stop.run]);
    // A new template is the same place once what you said of it has made it a draft.
    case "library":
      return JSON.stringify([stop.view, stop.making !== null]);
    default:
      return stop.view;
  }
}
const same = (a: Stop, b: Stop) => nameOf(a) === nameOf(b);

/** The way to a stop, from a route that isn't at it. */
function wayTo(stop: Exclude<Stop, { behind: Stop }>, from: Route): To | null {
  switch (stop.view) {
    case "session": {
      const { view, id, over, asReviewer, tab } = stop;
      if (id === null) return null;
      // Said only when it would open the other way: saying it opens your pull request anew, without what you had there.
      const kept = sessionOf(from) === id ? from.session.own?.asReviewer : undefined;
      const opens = kept ?? from.asReviewer?.has(id) ?? false;
      const own = over === "pull" && opens !== asReviewer && { own: { asReviewer, thread: null } };
      return { view, id, over, page: { tab }, ...own };
    }
    case "pulls": {
      const { view, open, from: link } = stop;
      return { view, open: open && { ...open, thread: null }, from: link, ...(open && { row: open.key }) };
    }
    case "devops": {
      const { view, tab, open, run, from: link } = stop;
      const was = from.devops.pipelines;
      const its = run === null ? { ...was, open: false } : { ...was, picked: run, open: true };
      return { view, tab, open, from: link, pipelines: tab === "pipelines" ? its : was };
    }
    default:
      return stop;
  }
}

/** The route `from`, gone to `stop`, with all else as it is. */
export function wentTo(from: Route, stop: Stop): Route {
  if ("behind" in stop) return moved(wentTo(from, stop.behind), { view: stop.view });
  const behind = behindOf(from);
  // As it was under Settings, with what was open there.
  if (same(stopOf(behind), stop)) return behind;
  const to = wayTo(stop, behind);
  return to ? moved(behind, to) : behind;
}

/** The session a stop puts in the window, also under Settings and the Tour. */
export const sessionIn = (stop: Stop): string | null =>
  "behind" in stop ? sessionIn(stop.behind) : stop.view === "session" ? stop.id : null;

/** The trail once the window shows `stop`. `byApp`: you didn't go there, the window took you, so it stands for where you were. */
export function shows(trail: Trail | null, stop: Stop, byApp: boolean): Trail {
  if (!trail) return { back: [], now: stop, forward: [] };
  if (byApp || same(trail.now, stop)) return { ...trail, now: stop };
  return { back: [...trail.back, trail.now].slice(-MOST), now: stop, forward: [] };
}

/** The trail one step `way`, past what isn't there any more and what shows already; null at its end. */
export function stepped(trail: Trail, way: Way, isThere: (stop: Stop) => boolean): Trail | null {
  const { now } = trail;
  const at = trail[way].findLastIndex((stop) => !same(stop, now) && isThere(stop));
  const stop = trail[way][at];
  if (!stop) return null;
  const other = way === "back" ? "forward" : "back";
  return { ...trail, now: stop, [way]: trail[way].slice(0, at), [other]: [...trail[other], now] };
}

/** The session whose chat a stop shows, with nothing over it. */
const chatOf = (stop: Stop | undefined) => (stop?.view === "session" && stop.over === null ? stop.id : null);

const isPullList = (stop: Stop) => stop.view === "pulls" && !stop.open;

/** Before you have gone anywhere, the window shows the first session, whichever that is. */
const isStart = ({ view, session }: Route) => view === "session" && session.id === null;

/** Whether two sessions show side by side in one workspace. */
export const areBeside = (rows: readonly WorkspaceEntry[], a: string | null, b: string | null): boolean =>
  a !== b && rows.some(({ panes }) => [a, b].every((id) => panes.some(({ active }) => active.id === id)));

/** Whether what a route shows is still there: its session, its cloud session, or what is open in its view. */
export function isStillThere(
  route: Route,
  at: {
    sessions: readonly SessionInfo[];
    cloud: readonly { id: string }[];
    inbox: Inbox;
    work: Work;
    runs: Runs | null;
  },
): boolean {
  const { open } = route.pulls;
  // One that Claude works on since is read in its session.
  if (route.view === "pulls" && open)
    return (
      hasOpen(at.inbox, open.key) &&
      !at.sessions.some(({ pull, own }) => [pull, own].some((p) => p && keyOf(p) === open.key))
    );
  if (route.view === "devops") {
    const { tab, open: items, pipelines } = route.devops;
    if (items.length > 0) return !closesItems(at.work) || items.every(onGitHub);
    const { runs } = at;
    const isRun = tab === "pipelines" && pipelines.open;
    return !isRun || runs?.state !== "synced" || runs.items.some((r) => runKey(r) === pipelines.picked);
  }
  const shown = shownOf(route, at.sessions, undefined, at.cloud);
  return rowOf(shown) === rowOf(route) && overOf(shown) === overOf(route);
}

/**
 * Keeps the trail of what shows, and steps along it: `step` says whether there was one to take, and `ways` where there is. `route` is where you went,
 * and `shown` where the window is: another session once that one is gone. `mover`: what made the last move.
 */
export function useTrail(p: {
  route: Route;
  shown: Route;
  behind: Route;
  mover: RefObject<Mover>;
  /** Whether two sessions show side by side, so going between them goes nowhere. */
  areBeside: (a: string | null, b: string | null) => boolean;
  /** Whether a place still is what it was once the window goes there. */
  isThere: (route: Route) => boolean;
  goTo: (stop: Stop) => void;
}): { step: (way: Way) => boolean; ways: Record<Way, boolean> } {
  const trail = useRef<Trail | null>(null);
  /** The last route that the window showed as you asked. */
  const landed = useRef<Route | null>(null);
  /** Where the window only passes, on its way to what you opened. */
  const passing = useRef<Stop | null>(null);
  const { route, shown, behind, mover } = p;
  const latest = useRef(p);
  useLayoutEffect(() => {
    latest.current = p;
  });
  useLayoutEffect(() => {
    const isAt = shown.view === route.view && rowOf(shown) === rowOf(route);
    const isKept = landed.current === route || isStart(route) || mover.current === "app";
    // A session you just started isn't in the list yet, so the window shows another until it is.
    if (!isAt && !isKept) return;
    const stop = stopOf(shown, behind);
    const was = trail.current?.now;
    const isBeside = latest.current.areBeside(chatOf(was), chatOf(stop));
    const isNew = !was || !same(was, stop);
    const isPassed = passing.current === was;
    trail.current = shows(trail.current, stop, isKept || isBeside || isPassed);
    // Only the list you weren't on: what you opened may show at once, without it.
    const isPassing = isNew ? mover.current === "passing" && isPullList(stop) : isPassed;
    passing.current = isPassing ? stop : null;
    mover.current = null;
    if (isAt) landed.current = route;
  }, [route, shown, behind, mover]);
  const next = useCallback((way: Way) => {
    const { route, isThere } = latest.current;
    return trail.current && stepped(trail.current, way, (stop) => isThere(wentTo(route, stop)));
  }, []);
  const [ways, setWays] = useState({ back: false, forward: false });
  // After every draw, as what is gone since is no step either. Set only on a change: while a transition waits, a set to
  // the same would draw the window again with its route worked out anew, and so on without end.
  useLayoutEffect(() => {
    const [back, forward] = [next("back") !== null, next("forward") !== null];
    if (ways.back !== back || ways.forward !== forward) setWays({ back, forward });
  });
  const step = useCallback(
    (way: Way) => {
      const to = next(way);
      if (!to) return false;
      trail.current = to;
      latest.current.goTo(to.now);
      return true;
    },
    [next],
  );
  return { step, ways };
}
