// @vitest-environment jsdom
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { LandingPage } from "../../../src/renderer/coordinator/Landing.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { Landing, Why } from "../../../src/shared/landing.js";
import "../../helpers/setup-ui-sdk.js";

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
  ...{ approval: null, card: null, proposes: null, settings: null, starting: false, reviewIn: null },
  ...more,
});
const works = (id: string, info: Partial<SessionInfo> = {}) =>
  session(id, info, { ring: "working", status: "Working" });

/** An order of the sessions in `whys`, by id; each is on its branch. */
const order = (whys: Record<string, Why | null>, more: Partial<Landing> = {}): Landing => ({
  ...{ onto: "main", yours: false },
  rows: Object.entries(whys).map(([id, why]) => ({ session: id, branch: `lanes/${id}`, why })),
  ...more,
});
const clean = (...after: string[]): Why => ({ is: "clean", after });

function show(first: Landing | Error | null, sessions: SessionSnapshot[]) {
  let push: (landing: Landing) => void = () => undefined;
  const source = {
    on: vi.fn((_id: string, fn: (landing: Landing) => void, onError: (err: Error) => void) => {
      push = fn;
      if (first instanceof Error) onError(first);
      else if (first) fn(first);
      return () => undefined;
    }),
    move: vi.fn<(id: string, session: string, by: 1 | -1) => Promise<void>>(async () => undefined),
  };
  const onOpen = vi.fn();
  render(<LandingPage {...{ id: "co", sessions, source, onOpen }} />);
  return { ...source, onOpen, push: (landing: Landing) => act(() => push(landing)) };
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
    expect(screen.getByText("The order to push in, from the merge forecast")).toBeTruthy();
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
      "conflicts in list.ts and 1 more file",
      "conflicts in a.ts and 2 more files with those before it taken together",
      "conflicts in list.ts",
    ]);
    expect(badges()).toEqual([
      ["would conflict with 2 danger"],
      ["not committed warn", "would conflict with main and 1 danger"],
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
      ["not committed warn"],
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
      ...{ session: "a", branch: null, why: { is: "unread", problem: "git add failed" } },
    };
    show(order({}, { rows: [unread] }), [session("a")]);
    expect(rows()).toEqual(["1Session agit add failedcouldn't be read"]);
  });

  it("moves the focused row by J and K, keeps the focus on it, and says where it stands", async () => {
    const all = [session("a"), session("b"), session("c")];
    const { move, push } = show(order({ a: clean(), b: clean("a"), c: clean("a", "b") }), all);
    act(() => row("a").focus());
    expect(row("a").getAttribute("aria-current")).toBe("true");
    press("j");
    expect(move).toHaveBeenLastCalledWith("co", "a", 1);
    // What Chrome does with the focus of a row that is put elsewhere.
    act(() => (document.activeElement as HTMLElement).blur());
    push(order({ b: clean(), a: clean("b"), c: clean("a", "b") }, { yours: true }));
    expect(document.activeElement).toBe(row("a"));
    expect(screen.getByRole("status").textContent).toBe("Session a is now 2 of 3");
    expect(screen.getByText("The order to push in, your order")).toBeTruthy();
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
    const { move, push } = show(landing, [session("a"), session("b"), session("c")]);
    fireEvent.click(button(/^Move up/));
    expect(move).toHaveBeenLastCalledWith("co", "c", -1);
    push(order({ c: clean(), a: clean("c"), b: clean("c", "a") }));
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
    const { move, push } = show(order({ a: clean() }), [session("a"), session("b")]);
    expect([button(/^Move down/).disabled, button(/^Move up/).disabled]).toEqual([true, true]);
    push(order({ a: clean(), b: clean("a") }));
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
    const { push } = show(null, [session("a")]);
    expect(screen.getByText("Working out the order from git.")).toBeTruthy();
    push(order({ a: null }, { onto: null, problem: "Git took longer than 60 s, so MoonVane stopped it." }));
    expect(screen.getByRole("alert").textContent).toContain("Git took longer than 60 s");
    expect(rows()).toEqual(["1Session a"]);
    cleanup();
    show(new Error("no such session"), [session("a")]);
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read the order. no such session");
  });
});
