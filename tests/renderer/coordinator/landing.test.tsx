// @vitest-environment jsdom
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { LandingPage } from "../../../src/renderer/coordinator/Landing.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { Landing, Shown, Why } from "../../../src/shared/landing.js";
import "../../helpers/setup-ui-sdk.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

afterEach(cleanup);

/** A session of the coordinator's, done with one commit to push unless `info` or `more` say otherwise. */
const session = (
  id: string,
  info: Partial<SessionInfo> = {},
  more: Partial<SessionSnapshot> = {},
): SessionSnapshot => ({
  info: {
    ...{ id, cwd: `/trees/${id}`, state: "running", startedAt: 1, startedBy: "co", title: `Session ${id}` },
    ...{ workLeft: { commits: 1, files: 0 }, ...info },
  },
  ...{ connected: true, unreachable: false, ring: "done", status: "Done", since: 1, usage: EMPTY_USAGE },
  ...{
    approval: null,
    card: null,
    proposes: null,
    settings: null,
    projectSettings: null,
    mcp: { servers: null, said: null },
    starting: false,
    covered: false,
  },
  ...more,
});
const works = (id: string, info: Partial<SessionInfo> = {}) =>
  session(id, info, { ring: "working", status: "Working" });

const WEB = "/work/shop-web";
/** An order of the sessions in `whys`, by id; each is on its branch. */
const order = (whys: Record<string, Why | null>, more: Partial<Landing> = {}): Landing => ({
  ...{ folder: WEB, onto: "main", to: "/srv/shop-web.git", host: null, pulls: false, yours: false },
  rows: Object.entries(whys).map(([id, why]) => ({ session: id, branch: `lanes/${id}`, tip: `tip-${id}`, why })),
  ...more,
});
const builtOnly = (on: string): Why => ({ is: "built-on", on: [on] });
const clean = (...after: string[]): Why => ({ is: "clean", after });

/** The page of a coordinator in shop-web, and in `folders` beside it. */
function show(first: Landing | Landing[] | Error | null, sessions: SessionSnapshot[], folders: string[] = []) {
  let tell: (landings: Landing[]) => void = () => undefined;
  const source = {
    on: vi.fn((_id: string, fn: (landings: Landing[]) => void, onError: (err: Error) => void) => {
      tell = fn;
      if (first instanceof Error) onError(first);
      else if (first) fn([first].flat());
      return () => undefined;
    }),
    move: vi.fn<(id: string, session: string, by: 1 | -1) => Promise<void>>(async () => undefined),
    push: vi.fn<(id: string, shown: Shown) => Promise<void>>(async () => undefined),
    leaveOut: vi.fn<(id: string, session: string, out: boolean) => Promise<void>>(async () => undefined),
    commit: vi.fn<(id: string, session: string, files: number) => Promise<void>>(async () => undefined),
  };
  const links = {
    ...{ onOpen: vi.fn(), onPull: vi.fn(), onPulls: vi.fn(), onSignIn: vi.fn() },
    onTrack: vi.fn<(repository: { id: string; name: string }) => Promise<void>>(async () => undefined),
  };
  const coordinator: SessionInfo = { id: "co", cwd: WEB, state: "running", startedAt: 1, folders };
  render(<LandingPage {...{ coordinator, sessions, source, links }} />);
  return { ...source, ...links, tell: (...landings: Landing[]) => act(() => tell(landings)) };
}

const rows = () => [...document.querySelectorAll(".kd-surf-row")].map((r) => r.textContent);
const subs = () => [...document.querySelectorAll(".kd-surf-row-sub")].map((r) => r.textContent);
const badges = () =>
  [...document.querySelectorAll(".kd-surf-row-beside")].map((r) =>
    [...r.children].map((b) => [b.textContent, b.getAttribute("data-tone")].filter(Boolean).join(" ")),
  );
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const row = (name: string) => screen.getByRole("button", { name: new RegExp(`Session ${name}`) });
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? window, { key });
const settled = () => act(async () => undefined);

describe("the orders of two repositories", () => {
  const API = "/work/shop-api";
  const its = (id: string) => session(id, { startedIn: API });
  const web = () => order({ a: clean(), b: clean("a") });
  const api = (more: Partial<Landing> = {}) => order({ x: clean(), y: clean("x") }, { folder: API, ...more });
  const showBoth = (...landings: Landing[]) => show(landings, [session("a"), its("x"), session("b"), its("y")], [API]);
  const card = (name: string) => screen.getByRole("region", { name });
  const pushes = () => screen.getAllByRole("button", { name: /^Push in this order/ });

  it("stand on a card each, by the repository's name, and say whose order each is", () => {
    showBoth(web(), api({ yours: true }));
    expect(card("Order for shop-web").textContent).toContain("from the merge forecast1Session a");
    expect(card("Order for shop-api").textContent).toContain("your order1Session x");
    expect(screen.getByText("Where this work goes out: one order per repository, each sent by itself")).toBeTruthy();
  });

  it("have a button each, which sends its own order alone", async () => {
    const { push } = showBoth(web(), api());
    fireEvent.click(pushes()[1] as HTMLElement);
    expect(push).toHaveBeenCalledOnce();
    expect(push.mock.lastCall).toMatchObject(["co", { folder: API, rows: [{ session: "x" }, { session: "y" }] }]);
    await settled();
  });

  it("take the keys for the one you were in last, whose buttons alone show them", async () => {
    const { push, move } = showBoth(web(), api());
    const chips = () => pushes().map((b) => b.querySelector("kbd") !== null);
    expect(chips()).toEqual([true, false]);
    act(() => row("x").focus());
    expect(chips()).toEqual([false, true]);
    press("j");
    expect(move).toHaveBeenCalledExactlyOnceWith("co", "x", 1);
    await settled();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    fireEvent.keyDown(document.activeElement ?? window, { key: "Enter", ctrlKey: true });
    now.mockRestore();
    expect(push.mock.calls.map(([, shown]) => shown.folder)).toEqual([API]);
    await settled();
  });

  it("take the keys for one you clicked in, also where nothing takes the focus", () => {
    showBoth(web(), api());
    fireEvent.pointerDown(screen.getByText("Order for shop-api"));
    expect(pushes().map((b) => b.querySelector("kbd") !== null)).toEqual([false, true]);
  });

  it("leave out a repository whose sessions all wait in the queue, which is not one that is worked out", () => {
    show(
      [web(), order({}, { folder: API })],
      [session("q", { startedIn: API, state: "queued" }), session("a"), session("b")],
      [API],
    );
    expect(screen.queryByText(/shop-api/)).toBeNull();
  });

  it("leave out a repository in which no session started", () => {
    show([web(), order({}, { folder: API })], [session("a"), session("b")], [API]);
    expect(card("Order for shop-web")).toBeTruthy();
    expect(screen.queryByText(/shop-api/)).toBeNull();
  });
});

describe("a coordinator's Landing", () => {
  it("numbers the sessions in the order to push them in, and says why each stands there", () => {
    const whys: Record<string, Why> = {
      b: clean(),
      a: clean("b"),
      c: { is: "built-on", on: ["a"] },
      d: { is: "anywhere", only: "ci" },
    };
    show(order(whys), [session("a"), session("b"), session("c"), session("d")]);
    expect(rows()).toEqual([
      "1Session bmerges cleanly on the main branchready",
      "2Session amerges cleanly after 1ready",
      "3Session cbuilt on 2, so it goes after itready",
      "4Session dtouches only ci, so it can go anywhereready",
    ]);
    expect(screen.getByText("Where this work goes out: the order, the push and the pull requests")).toBeTruthy();
  });

  it("names two and more others by their numbers", () => {
    const whys: Record<string, Why> = {
      a: { is: "before-base", on: ["d", "c"] },
      b: clean("a"),
      c: clean("a", "b"),
      d: clean("a", "b", "c"),
      e: { is: "built-on", on: ["d", "c"] },
    };
    show(
      order(whys),
      Object.keys(whys).map((id) => session(id)),
    );
    expect(subs()).toEqual([
      "built on 3 and 4, so it belongs after them",
      "merges cleanly after 1",
      "merges cleanly after 1 and 2",
      "merges cleanly after 1, 2 and 3",
      "built on 3 and 4, so it goes after them",
    ]);
  });

  it("marks what would conflict: with other sessions, with the branch, or only in its place", () => {
    const conflict = (files: string[], target: boolean, ...others: string[]): Why => ({
      ...{ is: "conflict", with: others, target, files },
    });
    const whys = {
      a: conflict(["list.ts"], false, "b"),
      b: conflict(["list.ts", "menu.ts"], true, "a"),
      c: conflict(["a.ts", "b.ts", "c.ts"], false),
      d: conflict(["list.ts"], true),
    };
    show(order(whys), [session("a"), session("b", { workLeft: { commits: 1, files: 1 } }), session("c"), works("d")]);
    expect(subs()).toEqual([
      "conflicts in list.ts",
      "1 file not committed · conflicts in list.ts and 1 more file",
      "conflicts in a.ts and 2 more files with those before it taken together",
      "conflicts in list.ts",
    ]);
    expect(badges()).toEqual([
      ["would conflict with 2 danger"],
      ["would conflict with main and 1 danger", "CommitC"],
      ["would conflict here danger"],
      ["not done warn", "would conflict with main danger"],
    ]);
  });

  it("says what keeps a session from being ready, and first what one that isn't done does", () => {
    const whys = {
      a: clean(),
      b: clean("a"),
      c: clean(),
      d: clean(),
      e: { is: "nothing" },
      f: { is: "gone" },
    } as const;
    const landing = order(whys);
    show({ ...landing, rows: landing.rows.map((r) => (r.session === "d" ? { ...r, branch: null } : r)) }, [
      works("a", { task: "Writing\n tests" }),
      session("b", {}, { ring: "error", status: "Stopped" }),
      session("c", { workLeft: { commits: 0, files: 2 } }),
      session("d"),
      session("e", { workLeft: { commits: 0, files: 0 } }),
      session("f", { workLeft: null }),
    ]);
    expect(subs()[0]).toBe("Writing tests · merges cleanly on the main branch");
    expect(badges()).toEqual([
      ["not done warn"],
      ["stopped danger"],
      ["CommitC"],
      ["no branch danger"],
      ["nothing to push"],
      ["no worktree danger"],
    ]);
  });

  it("opens a session by its row, and leaves out one that is gone from the window", () => {
    const { onOpen } = show(order({ gone: clean(), a: clean("gone") }), [session("a")]);
    expect(rows()).toHaveLength(1);
    fireEvent.click(row("a"));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("goes by the session that runs the next phase in one's worktree, and opens that", () => {
    const next = { at: 1, file: "/h.md", phase: 1, tokens: 1, from: "c" };
    const phase = session("p", { cwd: "/trees/a", handoff: next, title: "Phase 2" });
    delete phase.info.startedBy;
    const { onOpen } = show(order({ a: clean() }), [session("a", {}, { ring: "idle", status: "Idle" }), phase]);
    expect(rows()).toEqual(["1Session amerges cleanly on the main branchready"]);
    fireEvent.click(row("a"));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("p");
  });

  it("says nothing of a row that names a session that closed, until main has the order without it", () => {
    show(order({ a: clean(), b: clean("a"), c: clean() }), [session("b"), session("c")]);
    expect(rows()).toEqual(["1Session b", "2Session cmerges cleanly on the main branchready"]);
  });

  it("says of a session git couldn't read what git said, and that it couldn't be read", () => {
    const unread: Landing["rows"][number] = {
      ...{ session: "a", branch: null, tip: null, why: { is: "unread", problem: "git add failed" } },
    };
    show(order({}, { rows: [unread] }), [session("a")]);
    expect(rows()).toEqual(["1Session agit add failedcouldn't be read"]);
  });

  it("moves the focused row by J and K, keeps the focus on it, and says where it stands", async () => {
    const all = [session("a"), session("b"), session("c")];
    const { move, tell } = show(order({ a: clean(), b: clean("a"), c: clean("a", "b") }), all);
    act(() => row("a").focus());
    expect(row("a").getAttribute("aria-current")).toBe("true");
    press("j");
    expect(move).toHaveBeenLastCalledWith("co", "a", 1);
    // What Chrome does with the focus of a row that is put elsewhere.
    act(() => (document.activeElement as HTMLElement).blur());
    tell(order({ b: clean(), a: clean("b"), c: clean("a", "b") }, { yours: true }));
    expect(document.activeElement).toBe(row("a"));
    expect(screen.getByText("Session a is now 2 of 3")).toBeTruthy();
    expect(screen.getByText("your order")).toBeTruthy();
    press("k");
    expect(move).toHaveBeenLastCalledWith("co", "a", -1);
    await settled();
  });

  it("leaves J and K to a list of the window's, such as the sidebar", () => {
    const { move } = show(order({ a: clean(), b: clean("a") }), [session("a"), session("b")]);
    const list = document.createElement("ul");
    list.setAttribute("data-nav-list", "");
    list.append(document.createElement("button"));
    document.body.append(list);
    expect(fireEvent.keyDown(list.firstElementChild as HTMLElement, { key: "j" })).toBe(true);
    list.remove();
    expect(move).not.toHaveBeenCalled();
  });

  it("takes the first down and the last up with none picked, and stops at the ends", async () => {
    const landing = order({ a: clean(), b: clean("a"), c: clean("a", "b") });
    const { move, tell } = show(landing, [session("a"), session("b"), session("c")]);
    fireEvent.click(button(/^Move up/));
    expect(move).toHaveBeenLastCalledWith("co", "c", -1);
    tell(order({ c: clean(), a: clean("c"), b: clean("c", "a") }));
    expect(button(/^Move up/).disabled).toBe(true);
    press("k");
    expect(move).toHaveBeenCalledOnce();
    fireEvent.click(button(/^Move down/));
    expect(move).toHaveBeenLastCalledWith("co", "c", 1);
    await settled();
  });

  it("picks a row for the buttons by a click on its number, without opening it", async () => {
    const { move, onOpen } = show(
      order({ a: clean(), b: clean("a"), c: clean() }),
      ["a", "b", "c"].map((id) => session(id)),
    );
    fireEvent.click(screen.getByText("2"));
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(button(/^Move down/));
    expect(move).toHaveBeenLastCalledWith("co", "b", 1);
    await settled();
  });

  it("has nothing to move with one session, and says why a move isn't kept", async () => {
    const { move, tell } = show(order({ a: clean() }), [session("a"), session("b")]);
    expect([button(/^Move down/).disabled, button(/^Move up/).disabled]).toEqual([true, true]);
    tell(order({ a: clean(), b: clean("a") }));
    move.mockRejectedValueOnce(new Error("disk full"));
    press("j");
    await settled();
    expect(screen.getByRole("alert").textContent).toBe("Couldn't move a session. Session a: disk full");
  });

  it("says that there is nothing to land, that git is still at it, and what git couldn't do", () => {
    show(order({}), []);
    expect(screen.getByText("Nothing to land yet. No session has started.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Move down/ })).toBeNull();
    cleanup();
    const { tell } = show(null, [session("a")]);
    expect(screen.getByText("Working out the order from git.")).toBeTruthy();
    tell(order({ a: null }, { onto: null, problem: "Git took longer than 60 s, so MoonVane stopped it." }));
    expect(screen.getByRole("alert").textContent).toContain("Git took longer than 60 s");
    expect(rows()).toEqual(["1Session a"]);
    cleanup();
    show(new Error("no such session"), [session("a")]);
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read the order. no such session");
  });
});

describe("Push in this order", () => {
  const NINE = new Date(2026, 11, 24, 9, 0).getTime();
  const three = () => [session("a"), session("b"), session("c")];
  const landing = (more: Partial<Landing> = {}) => order({ a: clean(), b: clean("a"), c: clean("a", "b") }, more);
  /** The same with what became of each session's push, by id. */
  const landingWith = (states: Record<string, Partial<Landing["rows"][number]>>, more: Partial<Landing> = {}) => {
    const now = landing(more);
    return { ...now, rows: now.rows.map((r) => ({ ...r, ...states[r.session] })) };
  };
  const pushButton = () => button(/^Push in this order/);
  const AZURE = { host: "azure", pulls: true } as const;
  const GITHUB = { host: "github", pulls: true } as const;
  const pushed = { pushed: { at: NINE } };
  const draft = (id: number, repositoryId = "r1") => ({
    ...{ key: { organization: "shop", repositoryId, id }, open: true, draft: true },
  });
  const words = () => document.querySelector(".kd-surf-hstack")?.previousElementSibling?.textContent;
  /** ⌘↵ or Ctrl↵, once the page has been there long enough to be read. */
  const enter = () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 1000);
    fireEvent.keyDown(window, { key: "Enter", ctrlKey: true });
  };
  afterEach(() => void vi.restoreAllMocks());

  it("says what it will do, and sends what stands on the page by the button or ⌘↵", async () => {
    const { push } = show(landing(), three());
    expect(words()).toBe("Pushes 3 branches, in this order.");
    expect(screen.getByText(/the only thing here that sends anything, and it is yours to press/)).toBeTruthy();
    fireEvent.click(pushButton());
    const shown = {
      ...{ folder: WEB, onto: "main", to: "/srv/shop-web.git", pulls: false, leaves: [] },
      rows: ["a", "b", "c"].map((id) => ({ session: id, branch: `lanes/${id}`, tip: `tip-${id}`, opens: false })),
    };
    expect(push).toHaveBeenLastCalledWith("co", shown);
    // Until main has done it, a second press is none.
    expect(pushButton().disabled).toBe(true);
    await settled();
    enter();
    expect(push).toHaveBeenCalledTimes(2);
    await settled();
  });

  const left = (id: string, files: number, more: Partial<SessionInfo> = {}, snapshot: Partial<SessionSnapshot> = {}) =>
    session(id, { workLeft: { commits: 1, files }, ...more }, snapshot);

  const ticks = () => screen.getAllByRole<HTMLInputElement>("checkbox");
  const out = { leftOut: true } as const;
  /** b is left out, and c is built on it. */
  const builtOnOut = (more: Partial<Landing> = {}) => {
    const on = order({ a: clean(), b: clean("a"), c: builtOnly("b") }, more);
    const its: Record<string, Partial<Landing["rows"][number]>> = { b: out, c: { holds: ["b"] } };
    return { ...on, rows: on.rows.map((r) => ({ ...r, ...its[r.session] })) };
  };

  it("has a tick on every row, all ticked, and leaves out the one you untick", async () => {
    const { leaveOut, tell, push, onOpen } = show(landing(GITHUB), three());
    expect(ticks().map((t) => t.checked)).toEqual([true, true, true]);
    let kept = () => undefined as void;
    leaveOut.mockReturnValueOnce(new Promise((done) => (kept = done)));
    fireEvent.click(screen.getByRole("checkbox", { name: "Send Session b" }));
    expect(leaveOut).toHaveBeenLastCalledWith("co", "b", true);
    expect(onOpen).not.toHaveBeenCalled();
    // Until main has kept it the button would send what the page no longer shows.
    expect(ticks().map((t) => t.checked)).toEqual([true, false, true]);
    expect(button(/^Push and open/).disabled).toBe(true);
    tell(landingWith({ b: out, c: { why: clean("a") } }, GITHUB));
    kept();
    await settled();
    expect(badges()).toEqual([["ready ok"], ["stays here"], ["ready ok"]]);
    expect(words()).toBe("Pushes 2 branches and opens 2 draft pull requests on GitHub, in this order. 1 stays here.");
    fireEvent.click(button(/^Push and open 2 drafts/));
    expect(push.mock.lastCall?.[1].leaves).toEqual(["b"]);
    expect(push.mock.lastCall?.[1].rows.map((r) => r.opens)).toEqual([true, false, true]);
    await settled();
    fireEvent.click(ticks()[1] as HTMLElement);
    expect(leaveOut).toHaveBeenLastCalledWith("co", "b", false);
    await settled();
  });

  it("puts the tick back and says why when the choice isn't kept", async () => {
    const { leaveOut } = show(landing(), three());
    leaveOut.mockRejectedValueOnce(new Error("disk full"));
    fireEvent.click(ticks()[1] as HTMLElement);
    await settled();
    expect(ticks()[1]?.checked).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("Couldn't keep your choice for Session b. disk full");
    expect(pushButton().disabled).toBe(false);
  });

  it("isn't held back by one you left out, whatever is in its way", () => {
    const [a, , c] = three();
    const unlike = [works("b"), left("b", 3), session("b", {}, { ring: "idle", status: "Stopped" })];
    for (const b of unlike) {
      show(
        landingWith({ b: out }),
        [a, b, c].flatMap((s) => s ?? []),
      );
      expect(badges()).toEqual([["ready ok"], ["stays here"], ["ready ok"]]);
      expect(words()).toBe("Pushes 2 branches, in this order. 1 stays here.");
      expect(pushButton().disabled).toBe(false);
      cleanup();
    }
    show(landingWith({ b: out }), [session("a"), session("b"), left("c", 1)]);
    expect(words()).toBe(
      "1 of 2 has work that isn't committed. Commit it here, or push the 1 that is ready. 1 stays here.",
    );
    cleanup();
    show(landingWith({ b: { ...out, failed: "Exports are frozen" } }), three());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps back one built on what you left out, says so, and sends the others", () => {
    const { push } = show(builtOnOut(AZURE), three());
    expect(ticks().map((t) => t.checked)).toEqual([true, false, true]);
    expect(subs()[2]).toBe("built on 2, which stays here");
    expect(badges()[2]).toEqual(["waits for 2 warn"]);
    expect(words()).toBe(
      "Pushes 1 branch and opens 1 draft pull request in Azure DevOps. 1 stays here, and 1 waits for it.",
    );
    fireEvent.click(button(/^Push and open 1 draft/));
    expect(push.mock.lastCall?.[1].leaves).toEqual(["c", "b"]);
    cleanup();
    // It can't go now anyway, so nor does it keep the others while it works.
    show(builtOnOut(), [session("a"), session("b"), works("c")]);
    expect(badges()[2]).toEqual(["not done warn", "waits for 2 warn"]);
    expect(pushButton().disabled).toBe(false);
  });

  it("sends nothing with all of them left out", () => {
    show(landingWith({ a: out, b: out, c: out }), three());
    expect(words()).toBe("Nothing is left to push. 3 stay here.");
    expect(pushButton().disabled).toBe(true);
    enter();
  });

  it("lets go of the tick of one that is sent, and keeps that of one you left out", () => {
    const opened = (id: number) => ({ ...draft(id), at: NINE });
    const { tell } = show(landingWith({ a: { ...pushed, pull: opened(7) }, b: out }, GITHUB), three());
    expect(ticks().map((t) => t.disabled)).toEqual([true, false, false]);
    tell(landingWith({ a: { ...pushed, pull: opened(7) }, b: out, c: { ...pushed, pull: opened(8) } }, GITHUB));
    expect(badges().map((b) => b.at(-1))).toEqual(["draft open ok", "stays here", "draft open ok"]);
    expect(button(/^Go to Pull requests/)).toBeTruthy();
    expect(words()).toMatch(/^Opened 2 draft pull requests .*\. 1 stays here\. Next: check and publish them\.$/);
    tell(landingWith({ b: { ...out, ...pushed } }, GITHUB));
    expect(badges()[1]).toEqual(["pushed, no pull request"]);
    expect(words()).not.toContain("here");
    tell(landing({ pushing: "a" }));
    expect(ticks().every((t) => t.disabled)).toBe(true);
  });

  it("waits while anything is in the way of any session, and says for what", () => {
    const { tell, push } = show(landing(), [session("a"), works("b"), session("c")]);
    expect(words()).toBe("Pushes 3 branches, in this order. It waits until every session is done.");
    expect(pushButton().disabled).toBe(true);
    enter();
    expect(push).not.toHaveBeenCalled();
    cleanup();
    show(landingWith({ c: { strayed: true } }), three());
    expect(badges()[2]).toEqual(["not its branch danger"]);
    expect(pushButton().disabled).toBe(true);
    tell(landing());
  });

  it("commits what a row has left, by its button or C, and says what git refused", async () => {
    const { commit, tell } = show(landing(), [session("a"), left("b", 3), left("c", 1)]);
    expect(subs().slice(1)).toEqual([
      "3 files not committed · merges cleanly after 1",
      "1 file not committed · merges cleanly after 1 and 2",
    ]);
    expect(badges()).toEqual([["ready ok"], ["CommitC"], ["Commit"]]);
    press("c");
    expect(commit).toHaveBeenLastCalledWith("co", "b", 3);
    // One at a time.
    press("c");
    expect(commit).toHaveBeenCalledOnce();
    await settled();
    // C is the picked row's, where that has something to commit.
    act(() => row("c").focus());
    expect(badges()).toEqual([["ready ok"], ["Commit"], ["CommitC"]]);
    commit.mockRejectedValueOnce(new Error("Author identity unknown"));
    press("c");
    expect(commit).toHaveBeenLastCalledWith("co", "c", 1);
    await settled();
    expect(screen.getByRole("alert").textContent).toBe("Couldn't commit Session c. Author identity unknown");
    tell(landing({ pushing: "a" }));
    expect(screen.getAllByRole<HTMLButtonElement>("button", { name: /^Commit/ }).every((b) => b.disabled)).toBe(true);
  });

  it.each(NEW_KEYS)("commits it on its changed key alone, %s, which the button shows", async (key) => {
    bindKeys({ "landing.commit": key });
    const { commit } = show(landing(), [session("a"), left("b", 3), session("c")]);
    expect(badges()[1]).toEqual([`Commit${keyText(key, false)}`]);
    pressKey("C", document.body, { mac: false });
    expect(commit).not.toHaveBeenCalled();
    pressKey(key, document.body, { mac: false });
    expect(commit).toHaveBeenCalledOnce();
    await settled();
  });

  it("pushes the others past work that isn't committed, and past what is built on it", async () => {
    const whys = {
      a: clean(),
      b: clean("a"),
      c: builtOnly("b"),
      d: builtOnly("c"),
    };
    const holds: Record<string, string[]> = { c: ["b"], d: ["b", "c"] };
    const on = order(whys);
    const { push } = show(
      { ...on, rows: on.rows.map((r) => ({ ...r, ...(holds[r.session] && { holds: holds[r.session] }) })) },
      [...[session("a"), left("b", 3), session("c"), session("d")]],
    );
    expect(badges()).toEqual([["ready ok"], ["CommitC"], ["waits for 2 warn"], ["waits for 2 warn"]]);
    const some = button(/^Push the 1 ready/);
    expect(some.closest(".kd-surf-hstack")?.previousElementSibling?.textContent).toBe(
      "1 of 4 has work that isn't committed. Commit it here, or push the 1 that is ready.",
    );
    fireEvent.click(some);
    expect(push.mock.lastCall?.[1].leaves).toEqual(["b", "c", "d"]);
    await settled();
    cleanup();
    show(landing(AZURE), [session("a"), left("b", 3), session("c")]);
    expect(button(/^Push the 2/).closest(".kd-surf-hstack")?.previousElementSibling?.textContent).toBe(
      "1 of 3 has work that isn't committed. Commit it here, or push the 2 that are ready, which opens 2 draft pull requests in Azure DevOps.",
    );
    cleanup();
    show(landing(), [left("a", 1), left("b", 1), left("c", 1)]);
    expect(words()).toBe("All 3 have work that isn't committed. Commit it here to push it.");
    expect(pushButton().disabled).toBe(true);
  });

  it("doesn't wait for work that is pushed, though a file is left in its folder since", () => {
    const on = order({ a: clean(), b: builtOnly("a") });
    const [a, b] = on.rows;
    if (!a || !b) throw new Error("no rows");
    const rows = [
      { ...a, pushed: { at: 1 } },
      { ...b, holds: ["a"] },
    ];
    const { push } = show({ ...on, rows }, [left("a", 1), session("b")]);
    expect(badges()).toEqual([["CommitC"], ["ready ok"]]);
    fireEvent.click(button(/^Push the 1 ready/));
    expect(push.mock.lastCall?.[1].leaves).toEqual(["a"]);
  });

  it("goes by what Claude finished where only its folder keeps a session from being done, and waits for the rest", () => {
    const idle = { ring: "idle", status: "Idle" } as const;
    show(landing(), [session("a"), left("b", 3, { finished: true }, idle), session("c")]);
    expect(badges()[1]).toEqual(["CommitC"]);
    expect(button(/^Push the 2 ready/).disabled).toBe(false);
    cleanup();
    show(landing(), [session("a"), left("b", 3, {}, idle), session("c")]);
    expect(badges()[1]).toEqual(["not done warn", "CommitC"]);
    expect(pushButton().disabled).toBe(true);
    cleanup();
    // Finished with nothing left to commit, something else keeps it from being done.
    show(landing(), [session("a"), left("b", 0, {}, idle), session("c")]);
    expect(badges()[1]).toEqual(["not done warn"]);
    cleanup();
    // While it works its files are its own.
    show(landing(), [session("a"), left("b", 3, {}, { ring: "working", status: "Working" }), session("c")]);
    expect(badges()[1]).toEqual(["not done warn"]);
    cleanup();
    // Work that was never committed is something to push.
    show(order({ a: { is: "nothing" } }), [left("a", 2)]);
    expect(subs()).toEqual(["2 files not committed"]);
  });

  it("passes over a session with nothing to push, which it doesn't count", () => {
    show(order({ a: clean(), b: { is: "nothing" } }), [session("a"), session("b")]);
    expect(words()).toBe("Pushes 1 branch.");
    expect(pushButton().disabled).toBe(false);
    cleanup();
    show(order({ b: { is: "nothing" } }), [session("b")]);
    expect(words()).toBe("Nothing is left to push.");
    expect(pushButton().disabled).toBe(true);
  });

  it("has nowhere to push to without an origin, and nothing it may push while git can't tell the order", () => {
    show(landing({ to: null }), three());
    expect(words()).toBe("There is nowhere to push to: the repository has no remote named origin.");
    expect(pushButton().disabled).toBe(true);
    cleanup();
    show(landing({ to: null, problem: "Git took longer than 60 s." }), three());
    expect(words()).toBe("Nothing can be pushed until git can tell the order.");
    expect(pushButton().disabled).toBe(true);
  });

  it("shows which one goes now, and moves nothing meanwhile", () => {
    const { tell } = show(landing(), three());
    tell(landingWith({ a: { pushed: { at: NINE } } }, { pushing: "b" }));
    expect(words()).toBe("Pushing in this order.");
    expect(badges()).toEqual([["pushed ok"], ["pushing"], ["ready ok"]]);
    expect([pushButton(), button(/^Move down/), button(/^Move up/)].map((b) => b.disabled)).toEqual([true, true, true]);
  });

  it("says once all are pushed how many and when, and nothing of an order you changed since", () => {
    vi.spyOn(Date, "now").mockReturnValue(NINE + 60_000);
    const at = (n: number) => ({ pushed: { at: NINE + n } });
    const next = "Next: open their pull requests where the repository is, as MoonVane can't there.";
    const { tell } = show(landingWith({ a: at(1), b: at(2), c: at(3) }), three());
    const time = new Date(NINE).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(words()).toBe(`Pushed 3 branches at ${time}, in this order. ${next}`);
    expect(badges()).toEqual([["pushed ok"], ["pushed ok"], ["pushed ok"]]);
    expect(pushButton().disabled).toBe(true);
    tell(landingWith({ a: at(3), b: at(1), c: at(2) }));
    expect(words()).toBe(`Pushed 3 branches at ${time}. ${next}`);
    // Those that were pushed from elsewhere aren't MoonVane's to count.
    tell(landingWith({ a: { pushed: { at: null } }, b: { pushed: { at: null } }, c: { pushed: { at: null } } }));
    expect(words()).toBe(`Nothing is left to push. ${next}`);
  });

  it("stops at a row with what git said there, and goes on from it", () => {
    const failed = "! [remote rejected] lanes/b (Exports are frozen)";
    const { push } = show(landingWith({ a: { pushed: { at: NINE } }, b: { failed } }), three());
    expect(badges()).toEqual([["pushed ok"], ["not pushed danger"], ["ready ok"]]);
    expect(screen.getByRole("alert").textContent).toBe(`Couldn't push Session b. ${failed}`);
    expect(screen.getByRole("alert").previousElementSibling).toBe(row("b").parentElement);
    expect(words()).toBe("Pushes the 2 branches left, in this order.");
    fireEvent.click(pushButton());
    expect(push).toHaveBeenCalledOnce();
    return settled();
  });

  it("says of one that was pushed what failed after it", () => {
    const failed = "could not lock config file .git/config: File exists";
    show(landingWith({ a: { pushed: { at: NINE }, failed } }), three());
    expect(badges()).toEqual([["pushed ok"], ["ready ok"], ["ready ok"]]);
    const said = `Session a was pushed, but then something failed. ${failed}`;
    expect(screen.getByRole("alert").textContent).toBe(said);
  });

  it("opens pull requests too where main says so, and says which are open", () => {
    vi.spyOn(Date, "now").mockReturnValue(NINE + 60_000);
    const at = (n: number) => ({ pushed: { at: NINE + n }, pull: { ...draft(n), at: NINE + n } });
    const { tell, onPull, onPulls } = show(landing(AZURE), three());
    expect(words()).toBe("Pushes 3 branches and opens 3 draft pull requests in Azure DevOps, in this order.");
    expect(button(/^Push and open 3 drafts/).disabled).toBe(false);
    tell(landingWith({ a: { pushed: { at: NINE } } }, { ...AZURE, pushing: "a" }));
    expect(badges()[0]).toEqual(["opening pull request"]);
    tell(landingWith({ a: at(1), b: { pushed: { at: null } } }, AZURE));
    expect(badges()).toEqual([["!1", "draft open ok"], ["pushed, no pull request yet warn"], ["ready ok"]]);
    const left = "Pushes the 1 branch left and opens 2 draft pull requests in Azure DevOps, in this order.";
    expect(words()).toBe(left);
    tell(landingWith({ a: at(1), b: at(2), c: at(3) }, AZURE));
    const time = new Date(NINE).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const done = `Opened 3 draft pull requests in Azure DevOps at ${time}, in this order. Next: check and publish them.`;
    expect(words()).toBe(done);
    fireEvent.click(button(/^!2/));
    expect(onPull).toHaveBeenCalledExactlyOnceWith(at(2).pull.key);
    fireEvent.click(button(/^Go to Pull requests/));
    expect(onPulls).toHaveBeenCalledOnce();
    // One that was completed since is not open, and it was still opened.
    tell(landingWith({ a: { ...at(1), pull: { ...at(1).pull, open: false } }, b: at(2), c: at(3) }, AZURE));
    expect(badges()[0]).toEqual(["pushed ok"]);
    expect(words()).toBe(done.replace("draft pull", "pull"));
    // You published them since.
    const out = (n: number) => ({ ...at(n), pull: { ...at(n).pull, draft: false } });
    tell(landingWith({ a: out(1), b: out(2), c: out(3) }, AZURE));
    expect(badges()[0]).toEqual(["!1", "pull request open ok"]);
    const next = "Next: follow them in Pull requests.";
    expect(words()).toBe(`Opened 3 pull requests in Azure DevOps at ${time}, in this order. ${next}`);
    // Two have more commits since, which you pushed too.
    const more = (n: number) => ({ ...out(n), pushed: { at: NINE + 1000 } });
    tell(landingWith({ a: out(1), b: more(2), c: more(3) }, AZURE));
    expect(words()).toContain(`at ${time}, in this order. Pushed 2 branches at ${time}. ${next}`);
  });

  it("opens the pull requests of branches that were pushed before, and says that they have none yet", async () => {
    const { push } = show(landingWith({ a: pushed, b: pushed, c: pushed }, GITHUB), three());
    expect(badges()).toEqual(Array(3).fill(["pushed, no pull request yet warn"]));
    expect(words()).toBe("Pushed 3 branches. Next: a pull request for each.");
    expect(screen.getByText("Drafts ask nobody for a review until you publish them.")).toBeTruthy();
    fireEvent.click(button(/^Open 3 drafts/));
    expect(push.mock.lastCall?.[1].rows.map((r) => r.opens)).toEqual([true, true, true]);
    await settled();
  });

  it("only pushes while you aren't signed in, says so first, and then leads to where you sign in", async () => {
    const out = { ...GITHUB, pulls: false };
    const { tell, onSignIn, push } = show(landing(out), three());
    const not = "It opens no pull requests: MoonVane isn't signed in to GitHub.";
    expect(words()).toBe(`Pushes 3 branches, in this order. ${not}`);
    fireEvent.click(button(/^Sign in to GitHub/));
    expect(onSignIn).toHaveBeenCalledOnce();
    fireEvent.click(pushButton());
    expect(push).toHaveBeenCalledOnce();
    await settled();
    tell(landingWith({ a: pushed, b: pushed, c: pushed }, out));
    expect(badges()[0]).toEqual(["pushed, no pull request yet warn"]);
    expect(words()).toContain("MoonVane isn't signed in to GitHub. Next: sign in, then open their pull requests here.");
    enter();
    expect(onSignIn).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledOnce();
  });

  it("offers to track a repository you don't, whose pull requests open on GitHub until then", async () => {
    const at = (n: number) => ({ pushed: { at: NINE }, pull: { ...draft(n, "501"), at: NINE } });
    const all = { a: at(1), b: at(2), c: at(3) };
    const { tell, onTrack, onPull } = show(landingWith(all, { ...GITHUB, untracked: "shop/web" }), three());
    const opens = vi.spyOn(window, "open").mockReturnValue(null);
    fireEvent.click(button(/^#2/));
    expect(opens).toHaveBeenCalledWith("https://github.com/shop/web/pull/2", "_blank", "noopener");
    expect(onPull).not.toHaveBeenCalled();
    expect(words()).toContain("Next: track shop/web, to follow them in Pull requests.");
    onTrack.mockRejectedValueOnce(new Error("The settings can't be saved"));
    fireEvent.click(button(/^Track shop\/web/));
    await settled();
    expect(onTrack).toHaveBeenCalledExactlyOnceWith({ id: "501", name: "shop/web" });
    expect(screen.getByRole("alert").textContent).toBe("Couldn't track shop/web. The settings can't be saved");
    tell(landingWith(all, GITHUB));
    expect(button(/^Go to Pull requests/)).toBeTruthy();
  });

  it("offers to open them ready for review where the repository allows no drafts", async () => {
    const failed = "shop/web doesn't allow draft pull requests, so none was opened.";
    const { push, tell } = show(
      landingWith({ a: { ...pushed, failed, noDrafts: true }, b: pushed, c: pushed }, GITHUB),
      three(),
    );
    push.mockRejectedValueOnce(new Error("Something moved since the page had this order."));
    fireEvent.click(button(/^Open the 3 ready for review/));
    expect(push.mock.lastCall?.[1]).toMatchObject({ ready: true, rows: [{ opens: true }, {}, {}] });
    await settled();
    expect(screen.getByText(/Something moved since/)).toBeTruthy();
    fireEvent.click(button(/^Open 3 drafts/));
    expect(push.mock.lastCall?.[1]).not.toHaveProperty("ready");
    await settled();
    const none = { ...pushed, failed, noDrafts: true } as const;
    // The push stopped there, so the others' branches aren't out yet.
    tell(landingWith({ a: none }, GITHUB));
    expect(button(/ready for review/).textContent).toBe("Push and open the 3 ready for review");
  });

  it("doesn't offer it for one that the button leaves out itself", () => {
    const failed = "shop/web doesn't allow draft pull requests, so none was opened.";
    const changed = works("a", { workLeft: { files: 1, commits: 0 } });
    show(landingWith({ a: { ...pushed, failed, noDrafts: true }, b: pushed }, GITHUB), [
      changed,
      works("b"),
      works("c"),
    ]);
    expect(button(/ready for review/).disabled).toBe(true);
  });

  it("goes on with a pull request that couldn't be opened, whose branch is pushed", () => {
    const failed = "Azure DevOps refused the sign-in";
    const there = { ...pushed, pull: { ...draft(1), at: NINE } };
    const { push } = show(landingWith({ a: there, b: { ...pushed, failed }, c: there }, AZURE), three());
    expect(badges()[1]).toEqual(["no pull request danger"]);
    const said = `Couldn't open the pull request of Session b. ${failed}. The branch is pushed.`;
    expect(screen.getByRole("alert").textContent).toBe(said);
    expect(words()).toBe("2 of 3 drafts are open. Next: the 1 that is left.");
    expect(screen.getByText("The button goes on from Session b. Nothing is pushed or opened twice.")).toBeTruthy();
    fireEvent.click(button(/^Open the 1 left/));
    expect(push).toHaveBeenCalledOnce();
    return settled();
  });

  it("says why main refused it", async () => {
    const { push } = show(landing(), three());
    push.mockRejectedValueOnce(new Error("Session b isn't done."));
    fireEvent.click(pushButton());
    await settled();
    expect(screen.getByRole("alert").textContent).toBe("Nothing was sent. Session b isn't done.");
    expect(pushButton().disabled).toBe(false);
  });

  it("carries data-view-focus on the Landing tabpanel", () => {
    show(landing(), three());
    expect(screen.getByRole("tabpanel", { name: "Landing" }).hasAttribute("data-view-focus")).toBe(true);
  });
});
