import { describe, expect, it } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import * as words from "../../../src/renderer/window/coordinator-rows.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import type { WayOut } from "../../../src/shared/landing.js";
import type { Limits } from "../../../src/shared/limits.js";

const { coordinatorStatus } = words;
const coordinatorRows = (
  rows: Parameters<typeof words.coordinatorRows>[0],
  sessions: Parameters<typeof words.coordinatorRows>[1],
  limits: Limits | null = null,
) => words.coordinatorRows(rows, sessions, limits);

const row = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: id, ring: "idle", status: "Idle", age: "2m", path: `~/trees/${id}` },
  ...more,
});
const own = row("c", { ring: "idle", status: "Idle", coordinator: true, path: "~/code/shop-web" });
const its = (rings: string, pushed = false) =>
  [...rings].map((r) => ({
    ring: ({ n: "waiting", w: "working", d: "done", i: "idle", s: "error" } as const)[r as "n" | "w" | "d" | "i" | "s"],
    stopped: r === "s",
    pushed,
  }));

const way: WayOut = { next: null, others: 0, opens: true };
const open: WayOut = { ...way, pull: { key: { organization: "shop", repositoryId: "501", id: 7 }, draft: true } };

describe("a coordinator's words", () => {
  it.each([
    ["www", "working", "3 sessions · 3 working"],
    ["wwd", "working", "3 sessions · 2 working · 1 done"],
    ["w", "working", "1 session · 1 working"],
    ["nww", "waiting", "1 needs you · 2 working"],
    ["nwd", "waiting", "1 needs you · 1 working · 1 done"],
    ["nnd", "waiting", "2 need you · 1 done"],
    ["dddd", "done", "4 done · nothing pushed"],
    ["ddi", "idle", "3 sessions · 2 done · 1 idle"],
    ["sdd", "error", "1 stopped · 2 done"],
    ["ssw", "error", "2 stopped · 1 working"],
    ["nsw", "waiting", "1 needs you · 1 stopped · 1 working"],
  ])("says of %s the most urgent first", (rings, ring, status) => {
    expect(coordinatorStatus({ own, proposes: null, its: its(rings) })).toEqual({ ring, status });
  });

  it("doesn't say that nothing is pushed once a remote has one of the branches, or while one isn't known", () => {
    const unknown = [...its("dd"), { ring: "done" as const, pushed: undefined }];
    expect(coordinatorStatus({ own, proposes: null, its: unknown }).status).toBe("3 done");
    const pushed = [...its("dd"), ...its("d", true)];
    expect(coordinatorStatus({ own, proposes: null, its: pushed })).toEqual({ ring: "done", status: "3 done" });
  });

  it("says then how many of them still wait to be pushed, once all are done", () => {
    const left = (toPush: boolean[]) =>
      its("d".repeat(toPush.length), true).map((s, i) => ({ ...s, toPush: toPush[i] === true }));
    const say = (sessions: ReturnType<typeof left>) => coordinatorStatus({ own, proposes: null, its: sessions }).status;
    expect(say(left([true, true]))).toBe("2 done · 2 not pushed");
    expect(say(left([false, true]))).toBe("2 done · 1 not pushed");
    expect(say(left([false, false]))).toBe("2 done");
    const [works] = its("w");
    expect(say([...left([true]), { ...works, ring: "working", stopped: false, pushed: true, toPush: false }])).toBe(
      "2 sessions · 1 working · 1 done",
    );
  });

  it("says how many pull requests are open once nothing is left to push", () => {
    const say = (more: { out?: WayOut; toPush?: boolean }[]) => {
      const all = its("d".repeat(more.length), true).map((s, i) => ({ ...s, ...more[i] }));
      return coordinatorStatus({ own, proposes: null, its: all }).status;
    };
    expect(say([{ out: open }, { out: open }])).toBe("2 done · 2 pull requests open");
    expect(say([{ out: open }, {}])).toBe("2 done · 1 pull request open");
    expect(say([{ out: open }, { out: open, toPush: true }])).toBe("2 done · 1 not pushed");
    // Pushed isn't the end of it.
    const lacks: WayOut = { ...way, next: "open" };
    expect(say([{ out: lacks }, { out: lacks }])).toBe("2 done · no pull request yet");
    expect(say([{ out: open }, { out: lacks }])).toBe("2 done · 1 draft to open");
    // What you left out on Landing doesn't wait to go.
    const out: WayOut = { ...way, next: null, stays: "left-out" };
    expect(say([{ out: open }, { out }])).toBe("2 done · 1 pull request open");
    expect(say([{ out: lacks }, { out }])).toBe("2 done · no pull request yet");
    expect(say([{ out }, { out }])).toBe("2 done");
    expect(say([{ out: { ...open, next: null, stays: "left-out" } }, { out }])).toBe("2 done · 1 pull request open");
  });

  it("says its proposal before how its sessions do", () => {
    const waits = row("c", { ring: "waiting", status: "Proposal" });
    expect(coordinatorStatus({ own: waits, proposes: 3, its: [] })).toEqual({
      ring: "waiting",
      status: "Proposes 3 sessions",
    });
    expect(coordinatorStatus({ own: waits, proposes: 1, its: its("nw") }).status).toBe("Proposes 1 session");
  });

  it("keeps its own words with no sessions, while it waits for you and while it doesn't run", () => {
    expect(coordinatorStatus({ own, proposes: null, its: [] })).toBe(own);
    const spent = { proposes: null, its: [], spent: 31 };
    expect(coordinatorStatus({ own, ...spent })).toEqual({ ring: "idle", status: "Paused · $31 spent today" });
    const works = row("c", { ring: "working", status: "Working" });
    expect(coordinatorStatus({ own: works, ...spent })).toBe(works);
    const asks = row("c", { ring: "waiting", status: "Trust" });
    expect(coordinatorStatus({ own: asks, proposes: null, its: its("ww") })).toBe(asks);
    const starting = row("c", { status: "Starting", stopped: true });
    expect(coordinatorStatus({ own: starting, proposes: null, its: its("ww") })).toBe(starting);
  });

  it("says once it stopped how many of its sessions go on, whatever the window still holds of it", () => {
    const stopped = row("c", { ring: "error", status: "Stopped", stopped: true });
    const say = (rings: string) => coordinatorStatus({ own: stopped, proposes: 3, its: its(rings) });
    expect(say("wwd")).toEqual({ ring: "error", status: "Stopped · 3 sessions keep running" });
    expect(say("wss").status).toBe("Stopped · 1 session keeps running");
    expect(say("ss")).toBe(stopped);
    expect(say("")).toBe(stopped);
  });

  it("works while its own turn runs, unless one of its sessions needs you", () => {
    const works = row("c", { ring: "working", status: "Working" });
    const say = (rings: string) => coordinatorStatus({ own: works, proposes: null, its: its(rings) });
    expect(say("dd")).toEqual({ ring: "working", status: "2 done · nothing pushed" });
    expect(say("ii").ring).toBe("working");
    expect(say("nd").ring).toBe("waiting");
  });
});

describe("the rows of a coordinator and its sessions", () => {
  const info = (id: string, more: Partial<SessionInfo> = {}) => ({
    info: { id, cwd: `/Users/me/trees/${id}`, state: "running" as const, startedAt: 0, ...more },
    ...{ proposes: null, card: null },
  });
  const coordinator = info("c", { cwd: "/Users/me/code/shop-web", coordinator: { mode: null, model: null } });

  it("says where a session it started works by repository and branch, and the breadcrumb names the repository", () => {
    const branch = { name: "lanes/4211-date-filter", pushed: false };
    const rows = coordinatorRows(
      [own, row("a", { ring: "working", status: "Working" }), row("b"), row("x")],
      [coordinator, info("a", { startedBy: "c", branch }), info("b", { startedBy: "c" }), info("x")],
    );
    expect(rows[0]).toMatchObject({ ring: "working", status: "2 sessions · 1 working · 1 idle" });
    expect(rows[0]).not.toHaveProperty("age");
    expect(rows[1]).toMatchObject({
      ...{ status: "Working", age: "2m" },
      ...{ path: "shop-web @ lanes/4211-date-filter", project: "~/code/shop-web" },
    });
    // Files that aren't committed keep it from being done, which is no matter for one that stays.
    const stays: WayOut = { ...way, next: null, stays: "left-out" };
    const out = info("b", { startedBy: "c", branch, finished: true, wayOut: stays });
    const [over] = coordinatorRows(
      [own, row("a", { ring: "done", status: "Done" }), row("b")],
      [coordinator, info("a", { startedBy: "c", branch }), out],
    );
    expect(over).toMatchObject({ ring: "done", status: "2 done · nothing pushed" });
    const landed = info("a", { startedBy: "c", branch: { ...branch, pushed: true }, wayOut: open });
    const [says] = coordinatorRows([own, row("a", { ring: "done", status: "Done" })], [coordinator, landed]);
    expect(says?.status).toBe("1 done · 1 pull request open");
    const unsent = { ...landed, info: { ...landed.info, wayOut: { ...open, next: "push" as const } } };
    const [left] = coordinatorRows([own, row("a", { ring: "done", status: "Done" })], [coordinator, unsent]);
    expect(left?.status).toBe("1 done · 1 not pushed");
    // Until its branch is read, and on a detached HEAD.
    expect(rows[2]?.path).toBe("shop-web");
    expect(rows[3]).toEqual(row("x"));
  });

  it("counts work that was handed on once, by the session that does it now, unless the one before waits for you", () => {
    const handoff = { file: "/h.md", phase: null, tokens: 1, from: "claude-1", at: 1 };
    const all = [
      coordinator,
      info("a", { startedBy: "c", cwd: "/trees/a" }),
      info("b", { startedBy: "c", cwd: "/trees/a", handoff, branch: { name: "lanes/a", pushed: false } }),
    ];
    const say = (first: Partial<SessionEntry>) =>
      coordinatorRows([own, row("a", first), row("b", { ring: "done", status: "Done" })], all)[0]?.status;
    expect(say({})).toBe("1 done · nothing pushed");
    expect(say({ ring: "waiting", status: "Waiting for you" })).toBe("1 needs you · 1 done");
  });

  it("says which of its coordinator's repositories a session works in", () => {
    const branch = { name: "lanes/4211-date-filter", pushed: false };
    const both = { ...coordinator, info: { ...coordinator.info, folders: ["/home/me/code/shop-api"] } };
    const theirs = info("a", { startedBy: "c", startedIn: "/home/me/code/shop-api", branch });
    const rows = coordinatorRows([own, row("a"), row("b")], [both, theirs, info("b", { startedBy: "c", branch })]);
    expect(rows.slice(1).map(({ path, project }) => [path, project])).toEqual([
      ["shop-api @ lanes/4211-date-filter", "~/code/shop-api"],
      ["shop-web @ lanes/4211-date-filter", "~/code/shop-web"],
    ]);
  });

  it("says that sessions of its would conflict while it asks you about that, and what they do otherwise", () => {
    const card: SessionSnapshot["card"] = { id: "q", kind: "question", questions: [], coordinator: true };
    const clash = (id: string, session: string) =>
      info(id, { startedBy: "c", wouldConflict: [{ session, files: ["package.json"], parted: "" }] });
    const all = [clash("a", "b"), clash("b", "a"), info("d", { startedBy: "c" })];
    const say = (sessions: typeof all, asks = true) =>
      coordinatorRows(
        [asks ? { ...own, ring: "waiting", status: "Question" } : own, ...["a", "b", "d"].map((id) => row(id))],
        [asks ? { ...coordinator, card } : coordinator, ...sessions],
      )[0];
    expect(say(all)).toMatchObject({ ring: "waiting", status: "2 would conflict · asks you" });
    expect(say(all, false)).toMatchObject({ ring: "idle", status: "3 sessions · 3 idle" });
    expect(say(all.map((s) => info(s.info.id, { startedBy: "c" })))).toMatchObject({ status: "Question" });
  });

  it("says why a session it started stopped, with a cross on both rows, but not on one that you stopped", () => {
    const stopped = (id: string, more: Partial<SessionInfo> = {}) =>
      info(id, { startedBy: "c", state: "stopped", stoppedAt: 1, ...more });
    const rows = coordinatorRows(
      [own, ...["a", "b", "e", "y"].map((id) => row(id, { status: "Stopped", stopped: true })), row("x")],
      [
        coordinator,
        stopped("a", { error: "Killed", exitCode: 137 }),
        // Claude Code ended in a process that lives on.
        stopped("b", { error: "claude exited with code 137", state: "running" }),
        stopped("e", { error: "No branch" }),
        stopped("y", { exitCode: 0 }),
      ],
    );
    expect(rows.map(({ ring, status, age }) => [ring, status, age])).toEqual([
      ["error", "4 stopped", undefined],
      ["error", "Stopped · its process ended", undefined],
      ["error", "Stopped · its process ended", undefined],
      ["error", "Stopped · it didn't start", undefined],
      ["idle", "Stopped", "2m"],
      ["idle", "Idle", "2m"],
    ]);
  });

  it("says of a queued one how many run, which a stopped or done one doesn't, and when it couldn't start", () => {
    const its = (id: string, more: Partial<SessionInfo> = {}) => info(id, { startedBy: "c", ...more });
    const queued = { state: "queued" as const, branch: { name: "lanes/1", pushed: false } };
    const waits = (id: string) => row(id, { status: "Queued", stopped: true });
    const works = row("a", { ring: "working", status: "Working" });
    const rows = coordinatorRows(
      [own, works, row("s", { status: "Stopped", stopped: true }), row("d", { ring: "done" }), waits("q"), waits("f")],
      [
        coordinator,
        ...[its("a"), its("s", { state: "stopped" }), its("d", { done: true })],
        ...[its("q", queued), its("f", { ...queued, error: "There is already a branch lanes/1." })],
      ],
    );
    expect(rows[0]).toMatchObject({
      ring: "error",
      status: "1 stopped · 1 can't start · 1 working · 1 done · 1 queued",
    });
    expect(rows[4]).toMatchObject({ ring: "idle", status: "Queued · 1 running", path: "shop-web @ lanes/1" });
    expect(rows[5]).toMatchObject({ ring: "error", status: "Queued · can't start" });
    // One at rest keeps its place until it is done, and doesn't run.
    const rests = coordinatorRows(
      [own, works, row("i", { ring: "idle" }), waits("q")],
      [coordinator, its("a"), its("i"), its("q", queued)],
    );
    expect(rests[3]?.status).toBe("Queued · 2 not done");
    expect(coordinatorRows([own, waits("q")], [coordinator, its("q", queued)])[1]?.status).toBe("Queued");
  });

  it("says that a session is done again, after one more thing it was told", () => {
    const checked = { tests: "passed", count: 318 } as const;
    const done = info("a", {
      startedBy: "c",
      done: true,
      doneAgain: true,
      checked,
      workLeft: { files: 0, commits: 2 },
    });
    const rows = coordinatorRows([own, row("a", { ring: "done", status: "Done" })], [coordinator, done], null);
    expect(rows[1]?.status).toBe("Done again · all committed");
    // You changed a file there since.
    const edited = { ...done, info: { ...done.info, workLeft: { files: 1, commits: 2 } } };
    const after = coordinatorRows([own, row("a", { ring: "done", status: "Done" })], [coordinator, edited], null);
    expect(after[1]?.status).toBe("Done again");
    // A failed run stays in sight.
    const failed = { ...row("a", { ring: "done", status: "Done" }), checked: { tests: "failed" } as const };
    expect(coordinatorRows([own, failed], [coordinator, done], null)[1]).toMatchObject({
      ...{ status: "Done again", checked: { tests: "failed" } },
    });
  });

  it("says that it is paused, by how full a window and until when, while the window holds a queued one back", () => {
    const resetsAt = new Date().setHours(15, 0, 0, 0);
    const at = new Date(resetsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const limits: Limits = {
      sessions: 3,
      turns: 40,
      dollars: 30,
      spentUp: {},
      share: 80,
      raisedAt: null,
      window: { used: 80, resetsAt },
    };
    const queued = info("q", { startedBy: "c", state: "queued", branch: { name: "lanes/q", pushed: false } });
    const list = (a: Partial<SessionEntry>) => [own, row("a", a), row("q", { status: "Queued", stopped: true })];
    const works = { ring: "working", status: "Working" } as const;
    const sessions = [coordinator, info("a", { startedBy: "c" }), queued];
    const said = (a: Partial<SessionEntry>, held: Limits | null) =>
      coordinatorRows(list(a), sessions, held).map((r) => r.status);
    const paused = coordinatorRows(list(works), sessions, limits);
    expect(paused[0]).toMatchObject({ ring: "working", status: `Paused · window at 80% · on at ${at}` });
    expect(paused[2]).toMatchObject({ ring: "idle", status: "Queued · window at 80%" });
    // What only you can do comes first, and a raise lets them start.
    expect(said({ ring: "waiting" }, limits)[0]).toBe("1 needs you · 1 queued");
    expect(said({ status: "Stopped", stopped: true }, limits)[0]).toBe("1 stopped · 1 queued");
    expect(said(works, { ...limits, raisedAt: 1 })).toEqual([
      "2 sessions · 1 working · 1 queued",
      "Working",
      "Queued · 1 running",
    ]);
    // Without a free place the reset lets none start.
    expect(said(works, { ...limits, sessions: 1 })).toEqual([
      "2 sessions · 1 working · 1 queued",
      "Working",
      "Queued · 1 running",
    ]);
    // With none queued nothing waits for the window.
    expect(coordinatorRows(list(works).slice(0, 2), sessions.slice(0, 2), limits)[0]?.status).toBe(
      "1 session · 1 working",
    );
  });

  it("says that the day's dollars pause it, also while none waits, and before the window but after a place", () => {
    const window = { used: 80, resetsAt: Date.now() + 3_600_000 };
    const limits = { sessions: 3, turns: 40, dollars: 30, spentUp: { c0: 31 }, share: 80, raisedAt: null, window };
    const co = { ...coordinator, info: { ...coordinator.info, link: "c0" } };
    const said = (a: Partial<SessionEntry>, held: Limits, ...queued: string[]) => {
      const its = [info("a", { startedBy: "c" }), ...queued.map((q) => info(q, { startedBy: "c", state: "queued" }))];
      const rows = [own, row("a", a), ...queued.map((q) => row(q, { status: "Queued", stopped: true }))];
      return coordinatorRows(rows, [co, ...its], held).map((r) => r.status);
    };
    const works = { ring: "working", status: "Working" } as const;
    expect(said(works, limits)).toEqual(["Paused · $31 spent today", "Working"]);
    expect(said(works, limits, "q")).toEqual(["Paused · $31 spent today", "Working", "Queued · $31 spent today"]);
    expect(said(works, { ...limits, sessions: 1 }, "q")[2]).toBe("Queued · 1 running");
    // What only you can do comes first, and nothing is paused once all are done.
    expect(said({ ring: "waiting" }, limits)[0]).toBe("1 needs you");
    expect(said({ ring: "done", status: "Done" }, limits)[0]).toBe("1 done");
  });

  it("counts a session that goes on in the next phase's, which has the row", () => {
    const next = row("n", { ring: "working", earlierPhases: [row("a", { ring: "done" })] });
    const rows = coordinatorRows([own, next], [coordinator, info("a", { startedBy: "c" }), info("n")]);
    expect(rows[0]).toMatchObject({ ring: "working", status: "1 session · 1 working" });
  });

  it("has the error ring when the phase that has the row stopped by itself, not the one the coordinator started", () => {
    const next = row("n", { ring: "idle", status: "Stopped", earlierPhases: [row("a", { ring: "done" })] });
    const crashed = info("n", { state: "stopped", stoppedAt: 1, exitCode: 137, error: "Killed" });
    const rows = coordinatorRows([own, next], [coordinator, info("a", { startedBy: "c" }), crashed]);
    expect(rows[0]).toMatchObject({ ring: "error", status: "1 stopped" });
  });

  it("says a passed check in few words, and a failed or missing one as any row does", () => {
    const done = (id: string, checked: SessionEntry["checked"]) =>
      row(id, { ring: "done", status: "Done", ...(checked && { checked }) });
    const sessions = ["a", "b", "f"].map((id) => info(id, { startedBy: "c" }));
    const failed = done("f", { tests: "failed" });
    const rows = coordinatorRows(
      [own, done("a", { tests: "passed", count: 318 }), done("b", { tests: "ran" }), failed],
      [coordinator, ...sessions],
    );
    expect(rows.slice(1, 3).map((r) => r.status)).toEqual(["Done · tests ran, 318 passed", "Done · tests ran"]);
    expect(rows[1]).not.toHaveProperty("age");
    expect(rows[1]).not.toHaveProperty("checked");
    expect(rows[3]).toMatchObject({ status: "Done", age: "2m", checked: { tests: "failed" } });
  });
});
