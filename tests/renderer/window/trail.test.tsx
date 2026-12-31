// @vitest-environment jsdom
import type { Inbox, InboxPull, Work } from "@moonvane/azure-devops/protocol";
import { act, renderHook } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { useCloses } from "../../../src/renderer/window/closes.js";
import {
  behindOf,
  type Go,
  overOf,
  type Route,
  sessionOf,
  shownOf,
  useRoute,
} from "../../../src/renderer/window/route.js";
import { areBeside, isStillThere, useTrail, wentTo } from "../../../src/renderer/window/trail.js";
import type { WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import type { Way } from "../../../src/shared/ipc.js";

const session = (id: string, more: Partial<SessionInfo> = {}) => ({ id, cwd: `/${id}`, ...more }) as SessionInfo;
const pull = (id: number) => ({ organization: "shop", repositoryId: "r1", id }) as InboxPull;
const inboxOf = (...ids: number[]) => ({ state: "synced", pulls: ids.map(pull) }) as unknown as Inbox;
const WORK = { state: "synced", items: [] } as unknown as Work;
const item = { organization: "shop", id: 9012, title: "Retry card payments" };
const other = { organization: "shop", id: 9013, title: "Refund twice" };
const opened = (id: number, asReviewer = true) => ({ key: `shop/r1/${id}`, asReviewer, thread: null });

type There = {
  sessions: SessionInfo[];
  cloud: { id: string }[];
  inbox: Inbox;
  work: Work;
  rows: WorkspaceEntry[];
};
const THERE: There = {
  sessions: [session("a"), session("b"), session("c")],
  cloud: [],
  inbox: inboxOf(7, 8),
  work: WORK,
  rows: [],
};

function sessionWords(route: Route): string {
  const { own, page } = route.session;
  const over = overOf(route) && `${overOf(route)}${own?.asReviewer ? " as reviewer" : ""}`;
  return [sessionOf(route), over, page.tab !== "Conversation" && page.tab].filter(Boolean).join(" ");
}

/** Where a route is, in words. */
function words(route: Route): string {
  const { view, pulls, devops } = route;
  if (view === "session") return sessionWords(route);
  if (view === "pulls") return pulls.open ? `pull ${pulls.open.key}` : "pulls";
  if (view === "devops") {
    const { tab, open, pipelines } = devops;
    if (open.length > 0) return `item ${open.map((i) => i.id).join(" > ")}`;
    return tab === "pipelines" && pipelines.open ? `run ${pipelines.picked}` : tab;
  }
  return view;
}

/** The window's route with its trail, as `main.tsx` ties them. */
function start(first: Partial<There> = {}) {
  const { result, rerender } = renderHook(
    (there: There) => {
      const { route, setRoute, go, change, covers } = useRoute();
      useCloses(there.work, there.inbox, change);
      const launched = useRef(false);
      const top = there.sessions[0]?.id;
      const shown = shownOf(route, there.sessions, top, there.cloud);
      const behind = shownOf(behindOf(route), there.sessions, top, there.cloud);
      const step = useTrail({
        ...{ route, shown, behind, launched },
        areBeside: (a, b) => areBeside(there.rows, a, b),
        isThere: (at) => isStillThere(at, there),
        goTo: (stop) => setRoute((from) => wentTo(from, stop)),
      });
      return { shown, go, change, covers, step, launched };
    },
    { initialProps: { ...THERE, ...first } },
  );
  let there = { ...THERE, ...first };
  const now = () => words(result.current.shown);
  return {
    now,
    route: () => result.current.shown,
    /** Goes to each place, one draw for each. */
    go: (...to: Parameters<Go>[0][]) => {
      for (const one of to) act(() => result.current.go(one));
    },
    act: (does: (on: typeof result.current) => void) => act(() => does(result.current)),
    have: (more: Partial<There>) => {
      there = { ...there, ...more };
      rerender(there);
    },
    /** One step, and where that is. */
    step: (way: Way) => {
      act(() => void result.current.step(way));
      return now();
    },
    /** Every place one way, to the end. */
    all: (way: Way) => {
      const places: string[] = [];
      for (;;) {
        let isGone = false;
        act(() => {
          isGone = result.current.step(way);
        });
        if (!isGone) return places;
        places.push(now());
      }
    },
  };
}

describe("back and forward", () => {
  it("goes all the way back through the views, and forward again to the same places", () => {
    const window = start();
    window.go({ view: "session", id: "b" }, { view: "session", id: "b", over: "review" }, { view: "pulls" });
    window.act(({ change }) => change.pulls((was) => ({ ...was, open: opened(7) })));
    window.go({ view: "devops", open: [item] }, { view: "settings" });
    const places = ["a", "b", "b review", "pulls", "pull shop/r1/7", "item 9012", "settings"];
    expect(window.all("back")).toEqual(places.slice(0, -1).reverse());
    expect(window.all("forward")).toEqual(places.slice(1));
  });

  it("has nowhere to go in a window that went nowhere", () => {
    const window = start();
    expect([window.all("back"), window.all("forward")]).toEqual([[], []]);
  });

  it("drops what was forward once you go somewhere new", () => {
    const window = start();
    window.go({ view: "pulls" }, { view: "history" });
    window.step("back");
    window.go({ view: "needs-you" });
    expect(window.all("forward")).toEqual([]);
    expect(window.all("back")).toEqual(["pulls", "a"]);
  });

  it("counts a tab, an item over another, a run and a coordinator's page, each once", () => {
    const window = start({ sessions: [session("a", { coordinator: true } as never)] });
    window.go({ view: "session", id: "a", page: { tab: "Landing" } }, { view: "devops", tab: "sprint" });
    window.go({ view: "devops", tab: "sprint" });
    window.act(({ change }) => change.devops((was) => ({ ...was, open: [item] })));
    window.act(({ change }) => change.devops((was) => ({ ...was, open: [item, other] })));
    window.go({ view: "devops", tab: "pipelines", open: [], pipelines: { picked: "r9", open: true } });
    expect(window.all("back")).toEqual(["item 9012 > 9013", "item 9012", "sprint", "a Landing", "a"]);
    expect(window.all("forward").at(-1)).toBe("run r9");
  });

  it("doesn't count a row you move to, a search, or what you write", () => {
    const window = start();
    window.go({ view: "devops" });
    window.act(({ change }) => change.devops((was) => ({ ...was, picked: "shop/1", all: { ...was.all, words: "x" } })));
    window.act(({ change }) => change.pulls((was) => ({ ...was, row: "shop/r1/8" })));
    window.act(({ covers }) => covers.settings((was) => ({ ...was, section: "vim" })));
    expect(window.all("back")).toEqual(["a"]);
  });
});

describe("what you wrote", () => {
  it("stays when you go back to before it", () => {
    const window = start();
    window.go({ view: "devops", open: [item] }, { view: "pulls" }, { view: "devops", open: [item] });
    const draft = { id: "d1", text: "Tried again after the timeout" } as never;
    window.act(({ change }) => change.devops((was) => ({ ...was, drafts: { "shop/9012": draft } })));
    expect(window.step("back")).toBe("pulls");
    expect(window.step("back")).toBe("item 9012");
    expect(window.route().devops.drafts).toEqual({ "shop/9012": draft });
  });

  it("stays in the review behind a chat, which isn't opened anew", () => {
    const window = start({ sessions: [session("a", { own: pull(7) } as never)] });
    window.go({ view: "session", id: "a", over: "pull", own: { asReviewer: true, thread: null } });
    const { own } = window.route().session;
    window.go({ view: "session", id: "a", over: null });
    expect(window.step("back")).toBe("a pull as reviewer");
    expect(window.route().session.own).toBe(own);
  });
});

describe("your own pull request, over its session", () => {
  it("opens as it was read then, not as it was read last", () => {
    const window = start({ sessions: [session("a", { own: pull(7) } as never), session("b")] });
    window.go(
      { view: "session", id: "a", over: "pull" },
      { view: "session", id: "a", over: "pull", own: { asReviewer: true, thread: null } },
      { view: "session", id: "b" },
    );
    expect(window.all("back")).toEqual(["a pull as reviewer", "a pull", "a"]);
    expect(window.all("forward")).toEqual(["a pull", "a pull as reviewer", "b"]);
  });
});

describe("what is gone", () => {
  it("skips an archived session, and stands once where both sides of it are the same", () => {
    const window = start();
    window.go({ view: "history" }, { view: "session", id: "b" }, { view: "history" }, { view: "pulls" });
    window.have({ sessions: [session("a"), session("c")] });
    expect(window.all("back")).toEqual(["history", "a"]);
    expect(window.all("forward")).toEqual(["history", "pulls"]);
  });

  it("goes on from the session the window shows in place of the one you archived", () => {
    const window = start();
    window.go({ view: "pulls" }, { view: "session", id: "b" });
    window.have({ sessions: [session("a"), session("c")] });
    expect(window.now()).toBe("a");
    expect(window.all("back")).toEqual(["pulls", "a"]);
  });

  it("skips a pull request that left the inbox, and one that Claude works on in a session since", () => {
    const window = start();
    window.go({ view: "pulls" });
    window.act(({ change }) => change.pulls((was) => ({ ...was, open: opened(7) })));
    window.act(({ change }) => change.pulls((was) => ({ ...was, open: opened(8) })));
    window.go({ view: "home" });
    window.have({ inbox: inboxOf(8), sessions: [...THERE.sessions, session("d", { pull: pull(8) } as never)] });
    expect(window.all("back")).toEqual(["pulls", "a"]);
  });

  it("skips a work item of Azure DevOps while nobody is signed in there", () => {
    const window = start();
    window.go({ view: "devops", open: [item] }, { view: "home" });
    window.have({ work: { state: "signed-out" } as Work });
    expect(window.all("back")).toEqual(["a"]);
  });
});

describe("where the window went by itself", () => {
  it("doesn't count what the launch opens", () => {
    const window = start();
    window.act(({ go, launched }) => {
      launched.current = true;
      go({ view: "session", id: "b" });
    });
    expect(window.now()).toBe("b");
    window.go({ view: "pulls" });
    expect(window.all("back")).toEqual(["b"]);
  });

  it("counts home in a window without sessions", () => {
    const window = start({ sessions: [] });
    window.go({ view: "pulls" });
    expect(window.all("back")).toEqual(["home"]);
  });

  it("counts a session you started, and not the one that shows until it is there", () => {
    const window = start();
    window.go({ view: "home" }, { view: "session", id: "new" });
    expect(window.now()).toBe("a");
    window.have({ sessions: [...THERE.sessions, session("new")] });
    expect(window.now()).toBe("new");
    expect(window.all("back")).toEqual(["home", "a"]);
  });
});

describe("Settings and the Tour", () => {
  it("comes back to Settings over the same view, so Esc goes where it did", () => {
    const window = start();
    window.go({ view: "session", id: "b", over: "review" }, { view: "settings" });
    window.act(({ covers }) => covers.back());
    window.go({ view: "pulls" });
    expect([window.step("back"), window.step("back")]).toEqual(["b review", "settings"]);
    window.act(({ covers }) => covers.back());
    expect(window.now()).toBe("b review");
  });
});

describe("panes side by side", () => {
  const pane = (id: string) => ({ id: `p-${id}`, active: { id } }) as WorkspaceEntry["panes"][number];
  const rows = [{ id: "w", panes: [pane("a"), pane("b")] } as unknown as WorkspaceEntry];

  it("doesn't count going from one to the other, since both show", () => {
    const window = start({ rows });
    window.go({ view: "session", id: "b" }, { view: "session", id: "a" }, { view: "session", id: "c" });
    expect(window.all("back")).toEqual(["a"]);
  });
});
