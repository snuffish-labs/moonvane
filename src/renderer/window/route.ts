// Where the window is (plan RO3): the view it shows, and where you are in each. Every way to another place, a row, a
// key, a notification or ⌘K, goes through `go`, so none forgets what has to come with it.

import { useCallback, useMemo, useState } from "react";
import { CONVERSATION, type Page } from "../coordinator/place.js";
import { DEVOPS_START, type DevOpsAt } from "../devops/place.js";
import { HISTORY_START, type HistoryAt } from "../history/place.js";
import { LIBRARY_START, type LibraryAt } from "../library/place.js";
import { NEEDS_YOU_START, type NeedsYouAt } from "../needs-you/place.js";
import { PERFORMANCE_START, type PerformanceAt } from "../performance/place.js";
import type { Asked } from "../pulls/asked.js";
import { type OpenAt, PULLS_START, type PullsAt } from "../pulls/place.js";
import type { ReviewAsk } from "../review/ReviewView.js";
import { SETTINGS_START, type SettingsAt } from "../settings/place.js";
import { TOUR_START, type TourAt } from "../tour/place.js";
import { isCloud } from "./sessions.js";

/**
 * What a session's view does once it has drawn what it needs: puts the caret in its message box, goes to what its
 * coordinator decided last, or has the review over it show what was asked for. It then says so (`landed`).
 */
export type Land = "message" | "decided" | { review: ReviewAsk } | Asked;

/** Where you are in the session you went to last. */
export type SessionAt = {
  /** Null until you have gone to one. */
  id: string | null;
  /** What stands over its chat: its Review tab, or your own pull request that it works on. */
  over: "review" | "pull" | null;
  /** How that pull request is open; null for its author view. `times` counts the opens, so each starts it over. */
  own: (OpenAt & { times: number }) | null;
  /** A coordinator's. */
  page: Page;
  land: Land | null;
};

/** Where you are in each view. The window keeps it while another view shows. */
type Places = {
  session: SessionAt;
  home: object;
  "needs-you": NeedsYouAt;
  pulls: PullsAt;
  devops: DevOpsAt;
  history: HistoryAt;
  library: LibraryAt;
  performance: PerformanceAt;
  /** The cloud session you went to last. */
  cloud: { id: string | null };
  settings: SettingsAt & Back;
  tour: TourAt & Back;
};
export type View = keyof Places;
/** A view in the sidebar's place too, with the view it was opened from, which it goes back to. */
type Cover = "settings" | "tour";
type Back = { back: View };
/** `returned`: the pull request, by key, that Esc came back to over a link, until you go elsewhere. */
type Returned = { returned?: string | undefined };
/**
 * `asReviewer`: the sessions whose own pull request you last read as its reviewer. It is kept when you go elsewhere, so
 * the breadcrumb's Pull request opens what you had open and not the author view. `onPull`: those you last had that
 * pull request open in, over the chat, so their row opens it again.
 */
export type Route = { view: View; asReviewer?: ReadonlySet<string>; onPull?: ReadonlySet<string> } & Places & Returned;
type OtherView = Exclude<View, "session">;
/** A session always by its id: until you have gone to one, the window shows the first, which may be another by then. */
type ToSession = { view: "session"; id: string; own?: OpenAt; asLeft?: boolean } & Partial<
  Pick<SessionAt, "over" | "page" | "land">
>;
/** A place to go to: a view, and what to open in it. What it leaves out is as you left it. */
type Place = ToSession | { [V in OtherView]: { view: V } & Partial<Omit<Places[V], "back">> }[OtherView];
export type To = Place & Returned;

/** A session with what you last had open there: your own pull request over its chat, else as `rowAt`. */
export const leftAt = (id: string): To => ({ ...rowAt(id), ...(!isCloud(id) && { asLeft: true }) }) as To;
/** What a row of the sidebar shows: its session, or its cloud session, which has a view of its own. */
export const rowAt = (id: string): To => ({ view: isCloud(id) ? "cloud" : "session", id });
/** A session's chat, from behind what stands over it. */
export const chatOf = (id: string, land: Land | null = null): To => ({
  view: "session",
  id,
  over: null,
  page: CONVERSATION,
  land,
});
/** A session's Review tab, at what is asked for. */
export const reviewOf = (id: string, ask: ReviewAsk): To => ({
  view: "session",
  id,
  over: "review",
  land: { review: ask },
});

/** Before you have gone anywhere: the first session, once there is one. */
export const START: Route = {
  view: "session",
  session: { id: null, over: null, own: null, page: CONVERSATION, land: null },
  home: {},
  "needs-you": NEEDS_YOU_START,
  pulls: PULLS_START,
  devops: DEVOPS_START,
  history: HISTORY_START,
  library: LIBRARY_START,
  performance: PERFORMANCE_START,
  cloud: { id: null },
  settings: { ...SETTINGS_START, back: "session" },
  tour: { ...TOUR_START, back: "session" },
};

/** What stays of a session once you go elsewhere: that you are in Review, where you find the next one too. */
const left = ({ id, over }: SessionAt): SessionAt => ({
  ...START.session,
  id,
  over: over === "review" ? over : null,
});

function inSession(from: Route, { view: _, own, asLeft, ...rest }: ToSession): SessionAt {
  const here = sessionOf(from) === rest.id;
  const was = here ? from.session : left(from.session);
  const open = asLeft && !here && from.onPull?.has(rest.id) ? { ...rest, over: "pull" as const } : rest;
  const again = open.over === "pull" && !was.own && from.asReviewer?.has(open.id);
  const opens = own ?? (again ? { asReviewer: true, thread: null } : null);
  const at = { ...was, land: null, ...open, ...(opens && { own: { ...opens, times: (was.own?.times ?? 0) + 1 } }) };
  // Behind the chat only a review is kept, as you left it.
  return at.over === "pull" || at.own?.asReviewer ? at : { ...at, own: null };
}

/** `was` with or without `session`, by whether its pull request stands over its chat; the same while that didn't change. */
function onPullAs(was: ReadonlySet<string> = new Set(), { id, over }: SessionAt): ReadonlySet<string> {
  if (id === null || was.has(id) === (over === "pull")) return was;
  const now = new Set(was);
  if (over === "pull") now.add(id);
  else now.delete(id);
  return now;
}

/** `was` with how the pull request that `session` shows is open; the same while it shows none. */
function readAs(was: ReadonlySet<string> = new Set(), { id, over, own }: SessionAt): ReadonlySet<string> {
  if (id === null || over !== "pull" || was.has(id) === (own?.asReviewer ?? false)) return was;
  const now = new Set(was);
  if (own?.asReviewer) now.add(id);
  else now.delete(id);
  return now;
}

export const isCover = (view: View): view is Cover => view === "settings" || view === "tour";

/** Whether a route shows `cover`, or the other one over it. */
export const holds = ({ view, ...at }: Route, cover: Cover): boolean =>
  view === cover || (isCover(view) && at[view].back === cover);

/** The route after going from `from` to `to`. */
export function moved(from: Route, { returned, ...to }: To): Route {
  return { ...placed(from, to), returned };
}

/** What a view knows of a link you followed or came back to, which any other way there forgets. */
const LINKED: { [V in View]?: Partial<Places[V]> } = {
  "needs-you": { linked: null },
  pulls: { from: null, place: null },
  devops: { from: null, linked: null },
};

function placed(from: Route, to: Place): Route {
  if (to.view === "session") {
    const session = inSession(from, to);
    const kept = { asReviewer: readAs(from.asReviewer, session), onPull: onPullAs(from.onPull, session) };
    return { ...from, view: to.view, session, ...kept };
  }
  if (to.view === "settings" || to.view === "tour") {
    const { view, ...open } = to;
    // Opened again, also from the one over it, it keeps the way back it had. Not `left`: you come back to the session as
    // it was, with its Review or its page.
    const back = holds(from, view) ? from[view].back : from.view;
    return { ...from, view, [view]: { ...from[view], ...open, back } };
  }
  const { view, ...open } = to;
  // Esc goes back over a link only while you are where it took you.
  const linked = LINKED[view] ?? {};
  return { ...from, session: left(from.session), view, [view]: { ...from[view], ...linked, ...open } };
}

/** The route on the way back from Settings or the Tour, with every view as it was when it opened. */
export const backFrom = (from: Route): Route => (isCover(from.view) ? { ...from, view: from[from.view].back } : from);

/** The route behind Settings and the Tour, which can stand over each other; any other as it is. */
export const behindOf = (route: Route): Route => (isCover(route.view) ? behindOf(backFrom(route)) : route);

/** The session a route shows; null where it shows another view. */
export const sessionOf = ({ view, session }: Route): string | null => (view === "session" ? session.id : null);

/** The row of the sidebar that a route shows, by its session's id or its cloud session's; null in the other views. */
export const rowOf = (route: Route): string | null => (route.view === "cloud" ? route.cloud.id : sessionOf(route));

/** What stands over the chat of the session a route shows; null for the chat, and where it shows another view. */
export const overOf = ({ view, session }: Route): SessionAt["over"] => (view === "session" ? session.over : null);

/** What the window knows of a session to say what can stand over its chat. */
type Shows = { id: string; pull?: unknown; own?: unknown; coordinator?: unknown; state?: string };

/**
 * A review session, a coordinator and a session that is queued, with no folder yet, have no Review tab, and only the
 * session of your own pull request can show that.
 */
function canShow(over: SessionAt["over"], { pull, own, coordinator, state }: Shows): boolean {
  if (over === "pull") return Boolean(own);
  return over === null || !(pull || coordinator || state === "queued");
}

/** What the window shows: the session or cloud session you went to while it is there, else the first row's, else home. */
export function shownOf(
  route: Route,
  sessions: readonly Shows[],
  first: string | undefined,
  cloud: readonly { id: string }[],
): Route {
  const removed = route.view === "cloud" && !cloud.some((c) => c.id === route.cloud.id);
  if (route.view !== "session" && !removed) return route;
  const id = sessionOf(route);
  const there = sessions.find((s) => s.id === id) ?? sessions.find((s) => s.id === first);
  if (!there) return moved(route, { view: "home" });
  const at = there.id === id ? route : moved(route, { view: "session", id: there.id });
  // You stay in Review for the next session that has one.
  return canShow(at.session.over, there) ? at : { ...at, session: { ...at.session, over: null } };
}

/** Goes to a place. A function is asked from where, which may have changed since you knew; null stays. */
export type Go = (to: To | ((from: Route) => To | null)) => void;
/** Changes where you are in one view, and leaves the window where it is. */
type Change<At> = (change: (was: At) => At) => void;

export function useRoute() {
  const [route, setRoute] = useState(START);
  const go: Go = useCallback(
    (to) =>
      setRoute((from) => {
        const there = typeof to === "function" ? to(from) : to;
        return there ? moved(from, there) : from;
      }),
    [],
  );
  const change = useMemo(() => {
    const within =
      <V extends View>(view: V): Change<Places[V]> =>
      (to) =>
        setRoute((was) => {
          const at = to(was[view]);
          return at === was[view] ? was : { ...was, [view]: at };
        });
    return {
      ...{ needsYou: within("needs-you"), pulls: within("pulls") },
      ...{ devops: within("devops"), history: within("history") },
      ...{ library: within("library"), performance: within("performance") },
    };
  }, []);
  const covers = useMemo(() => {
    const within =
      <V extends Cover>(view: V) =>
      (to: (was: Places[V]) => Omit<Places[V], "back">) =>
        setRoute((was) => ({ ...was, [view]: { ...was[view], ...to(was[view]) } }));
    return { settings: within("settings"), tour: within("tour"), back: () => setRoute(backFrom) };
  }, []);
  const landed = useCallback(
    () => setRoute((was) => (was.session.land ? { ...was, session: { ...was.session, land: null } } : was)),
    [],
  );
  return { route, setRoute, go, change, covers, landed };
}
