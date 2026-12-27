// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { OpenAt } from "../../../src/renderer/pulls/place.js";
import {
  backFrom,
  behindOf,
  chatOf,
  holds,
  leftAt,
  moved,
  overOf,
  type Route,
  reviewOf,
  START,
  sessionOf,
  shownOf,
  type To,
  useRoute,
} from "../../../src/renderer/window/route.js";

const item = { organization: "shop", id: 9012, title: "Retry card payments" };
const review = { key: "contoso/r1/7", asReviewer: true, thread: null };
/** Each view, with something open in it where something can be. */
const PLACES: To[] = [
  { view: "session", id: "2" },
  { view: "home" },
  { view: "needs-you" },
  { view: "pulls", row: "contoso/r1/7", open: review },
  { view: "devops", tab: "sprint", open: [item] },
  { view: "history", scope: "plans", query: "cart", picked: "a" },
  { view: "cloud", id: "cloud-csv" },
];
const PAIRS = PLACES.flatMap((from) => PLACES.filter((to) => to !== from).map((to) => [from, to] as const));

/** To the view of `to`, with nothing said of what to open there. */
const only = (to: To): To => (to.view === "session" ? { view: to.view, id: to.id } : ({ view: to.view } as To));
/** What `route` has open in the view of `to`, of what `to` says. */
const openIn = (route: Route, { view, ...open }: To) => {
  const at: Record<string, unknown> = { ...route[view] };
  return Object.fromEntries(Object.keys(open).map((key) => [key, at[key]]));
};

describe("going from one view to another", () => {
  it.each(PAIRS)("from $view to $view, with something open and without, and back", (from, to) => {
    const { view: _, ...asked } = to;
    const { view: __, ...was } = from;
    const here = moved(START, from);
    const there = moved(here, to);
    expect([there.view, openIn(there, to)]).toEqual([to.view, asked]);
    // Nothing asked for: as you left it.
    const back = moved(there, only(from));
    expect([back.view, openIn(back, from)]).toEqual([from.view, was]);
    expect(moved(back, only(to))).toEqual(there);
    // Never opened: as it starts.
    const fresh = to.view === "session" ? { ...START.session, id: to.id } : START[to.view];
    expect(moved(here, only(to))[to.view]).toEqual(fresh);
  });
});

describe("going into Settings and back", () => {
  it.each(PLACES)("comes back to $view just as it was", (from) => {
    const here = moved(START, from);
    const there = moved(here, { view: "settings", section: "vim", query: "" });
    expect([there.view, there.settings.section]).toEqual(["settings", "vim"]);
    expect(backFrom(there)).toEqual({ ...here, settings: there.settings });
  });

  it("comes back to a session's Review, also after Settings was asked for twice", () => {
    const review = moved(START, { view: "session", id: "2", over: "review" });
    const twice = moved(moved(review, { view: "settings" }), { view: "settings", query: "Theme" });
    const back = backFrom(twice);
    expect([sessionOf(back), overOf(back), twice.settings.query]).toEqual(["2", "review", "Theme"]);
  });

  it("opens the section you were in last, and stays put when Settings doesn't show", () => {
    const first = moved(START, { view: "settings", section: "vim", query: "" });
    expect(moved(backFrom(first), { view: "settings" }).settings.section).toBe("vim");
    expect(backFrom(START)).toBe(START);
  });
});

describe("going into the Tour and back", () => {
  const on = (from: Route, ...views: ("tour" | "settings")[]) => views.reduce((at, view) => moved(at, { view }), from);
  const start = moved(START, { view: "session", id: "2", over: "review" });

  it("comes back to where you were, also from Settings over it and it over Settings", () => {
    expect(backFrom(on(start, "tour"))).toEqual({ ...start, tour: { ...start.tour, back: "session" } });
    for (const [first, second] of [
      ["tour", "settings"],
      ["settings", "tour"],
    ] as const) {
      const both = on(start, first, second);
      expect([backFrom(both).view, backFrom(backFrom(both)).view]).toEqual([first, "session"]);
      expect([holds(both, first), holds(both, second), overOf(behindOf(both))]).toEqual([true, true, "review"]);
      // Asked for again from the one over it, it is one step from where you were, not a round between the two.
      expect(backFrom(on(both, first)).view).toBe("session");
      expect(holds(on(both, first), second)).toBe(false);
    }
  });

  it("opens the feature you looked at last", () => {
    const looked = moved(start, { view: "tour", feature: "history" });
    expect(moved(backFrom(looked), { view: "tour" }).tour.feature).toBe("history");
  });
});

describe("going into a session", () => {
  const a = { view: "session", id: "a" } as const;
  const b = { view: "session", id: "b" } as const;
  const chat = { ...START.session, id: "a" };
  const author = { asReviewer: false, thread: 5 };
  const reading = { asReviewer: true, thread: null };
  /** The session after going to each of these in turn. */
  const been = (...ways: To[]) => ways.reduce(moved, START).session;

  /** Everything a session can have open. */
  const OPEN: [string, To][] = [
    ["its chat", a],
    ["its Review tab", reviewOf("a", "turn")],
    ["your own pull request", { ...a, over: "pull", own: author }],
    ["a review of your own", { ...a, over: "pull", own: reading }],
    ["a coordinator's Rules", { ...a, page: { tab: "Rules", draft: "d" } }],
  ];

  it.each(OPEN)("shows its chat from %s, to write in or to look at what was decided", (_what, from) => {
    for (const land of ["message", "decided"] as const) {
      const { own, ...there } = been(from, chatOf("a", land));
      expect(there).toEqual({ id: "a", over: null, page: { tab: "Conversation" }, land });
      expect(own?.asReviewer ?? true).toBe(true);
    }
  });

  it.each(OPEN)("shows its Review tab from %s, at what is asked for", (_what, from) => {
    expect(been(from, reviewOf("a", { path: "a.ts" }))).toMatchObject({
      ...{ id: "a", over: "review", land: { review: { path: "a.ts" } } },
    });
  });

  it.each(OPEN)("shows your own pull request from %s, at a thread", (_what, from) => {
    const own = { asReviewer: false, thread: 9 };
    expect(been(from, { ...a, over: "pull", own })).toMatchObject({ over: "pull", own, land: null });
  });

  it.each(OPEN)("forgets %s once another session or view shows, but that you are in Review", (what, from) => {
    const kept = { ...chat, over: what === "its Review tab" ? "review" : null };
    expect(been(from, b)).toEqual({ ...kept, id: "b" });
    expect(been(from, b, a)).toEqual(kept);
    expect(been(from, { view: "home" })).toEqual(kept);
    expect(been(from, { view: "home" }, a)).toEqual(kept);
  });

  it("keeps a review of your own behind the chat, and not its author view", () => {
    const behind = (own: OpenAt) => been({ ...a, over: "pull", own }, chatOf("a"), { ...a, over: "pull" }).own;
    expect(behind(reading)).toEqual({ ...reading, times: 1 });
    // The breadcrumb's Pull request then shows the author view on its first thread.
    expect(behind(author)).toBeNull();
  });

  it("opens your own pull request as you last had it, also after you went elsewhere", () => {
    const pull = { ...a, over: "pull" } as const;
    const read = { ...pull, own: reading };
    for (const away of [b, { view: "needs-you" }] as const) {
      expect(been(read, away, a, pull).own).toMatchObject(reading);
      expect(been({ ...pull, own: author }, away, a, pull).own).toBeNull();
    }
    // The last way counts, and each session has its own.
    expect(been(read, { ...pull, own: author }, b, pull).own).toBeNull();
    expect(been(read, { ...b, over: "pull" }).own).toBeNull();
  });

  it("goes back from a row to your own pull request while it is what you had open there", () => {
    const pull = { ...a, over: "pull" } as const;
    for (const away of [b, reviewOf("b", "turn"), { view: "needs-you" }] as const) {
      expect(been(pull, away, leftAt("a")).over).toBe("pull");
      expect(been({ ...pull, own: reading }, away, leftAt("a"))).toMatchObject({ over: "pull", own: reading });
      expect(been(pull, chatOf("a"), away, leftAt("a")).over).not.toBe("pull");
      expect(been(pull, away, a).over).not.toBe("pull");
    }
    // Its own row, while its chat shows, stays there.
    expect(been(pull, chatOf("a"), leftAt("a")).over).toBeNull();
  });

  it("counts each time your own pull request is opened, so the author view starts over", () => {
    const at = { ...a, over: "pull", own: author } as const;
    expect([been(at).own?.times, been(at, at).own?.times]).toEqual([1, 2]);
    expect(been(at, { ...a, over: "pull" }).own?.times).toBe(1);
  });

  it("asks once: not again after another move there", () => {
    expect(been(reviewOf("a", "turn"), { ...a, over: "review" }).land).toBeNull();
    expect(been(chatOf("a", "message"), a).land).toBeNull();
  });
});

describe("the session a route shows", () => {
  const at = (id: string) => moved(START, { view: "session", id });
  const both = [{ id: "1" }, { id: "2" }];

  it("is the one gone to while it is there, else the first row's, else home", () => {
    expect(sessionOf(shownOf(at("2"), both, "1", []))).toBe("2");
    expect(sessionOf(shownOf(at("9"), both, "1", []))).toBe("1");
    expect(sessionOf(shownOf(START, both, "1", []))).toBe("1");
    expect(shownOf(at("9"), [], undefined, []).view).toBe("home");
  });

  it("has nothing open that the one gone to had, which is gone", () => {
    const rules = moved(START, { view: "session", id: "9", page: { tab: "Rules" }, land: "message" });
    expect(shownOf(rules, both, "1", []).session).toEqual({ ...START.session, id: "1" });
  });

  it("has over its chat only what it can show, and Review again for the next session that has one", () => {
    const review = (id: string) => moved(moved(START, reviewOf("a", "turn")), { view: "session", id });
    const own = (id: string) => moved(START, { view: "session", id, over: "pull" });
    const [pull, coordinator] = [{}, {}];
    const queued = { id: "queued", state: "queued" };
    const all = [{ id: "a" }, { id: "review", pull }, { id: "lead", coordinator }, queued, { id: "own", own: {} }];
    const over = (route: Route) => overOf(shownOf(route, all, "a", []));
    expect([review("review"), review("lead"), review("queued"), own("a")].map(over)).toEqual([null, null, null, null]);
    expect([review("own"), own("own")].map(over)).toEqual(["review", "pull"]);
    expect(over(moved(review("lead"), { view: "session", id: "own" }))).toBe("review");
  });

  it("is the first row's again when the cloud session shown is removed", () => {
    const route = moved(at("2"), { view: "cloud", id: "cloud-csv" });
    expect(shownOf(route, both, "1", [{ id: "cloud-csv" }])).toBe(route);
    expect(sessionOf(shownOf(route, both, "1", []))).toBe("1");
  });

  it("is none in another view, which stays", () => {
    const route = moved(at("2"), { view: "history" });
    expect([shownOf(route, both, "1", []), sessionOf(route)]).toEqual([route, null]);
  });
});

describe("the window's route", () => {
  it("asks a function from where the window is by then, which can stay", () => {
    const { result } = renderHook(useRoute);
    act(() => {
      result.current.go({ view: "session", id: "2" });
      result.current.go((from) => (from.session.id === null ? { view: "home" } : null));
    });
    expect(sessionOf(result.current.route)).toBe("2");
  });

  it("forgets what to do on the way in once that is done", () => {
    const { result } = renderHook(useRoute);
    act(() => result.current.go(chatOf("2", "message")));
    expect(result.current.route.session.land).toBe("message");
    act(() => result.current.landed());
    expect(result.current.route.session).toEqual({ ...START.session, id: "2" });
  });

  it("changes a view behind the one that shows", () => {
    const { result } = renderHook(useRoute);
    act(() => result.current.change.pulls((was) => ({ ...was, open: review })));
    expect([result.current.route.view, result.current.route.pulls.open]).toEqual(["session", review]);
  });
});
