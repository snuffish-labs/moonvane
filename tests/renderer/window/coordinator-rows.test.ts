import { describe, expect, it } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { coordinatorRows, coordinatorStatus } from "../../../src/renderer/window/coordinator-rows.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";

const row = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: id, ring: "idle", status: "Idle", age: "2m", path: `~/trees/${id}` },
  ...more,
});
const own = row("c", { ring: "idle", status: "Idle", coordinator: true, path: "~/code/shop-web" });
const its = (rings: string, pushed = false) =>
  [...rings].map((r) => ({
    ring: ({ n: "waiting", w: "working", d: "done", i: "idle" } as const)[r as "n" | "w" | "d" | "i"],
    pushed,
  }));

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
  ])("says of %s the most urgent first", (rings, ring, status) => {
    expect(coordinatorStatus({ own, proposes: null, its: its(rings) })).toEqual({ ring, status });
  });

  it("doesn't say that nothing is pushed once a remote has one of the branches, or while one isn't known", () => {
    const unknown = [...its("dd"), { ring: "done" as const, pushed: undefined }];
    expect(coordinatorStatus({ own, proposes: null, its: unknown }).status).toBe("3 done");
    const pushed = [...its("dd"), ...its("d", true)];
    expect(coordinatorStatus({ own, proposes: null, its: pushed })).toEqual({ ring: "done", status: "3 done" });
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
    const asks = row("c", { ring: "waiting", status: "Trust" });
    expect(coordinatorStatus({ own: asks, proposes: null, its: its("ww") })).toBe(asks);
    const stopped = row("c", { status: "Stopped", stopped: true });
    // Its process ended with the proposal still in the window, or Claude Code did inside a process that runs.
    expect(coordinatorStatus({ own: stopped, proposes: 3, its: its("ww") })).toBe(stopped);
    const exited = row("c", { status: "Stopped" });
    expect(coordinatorStatus({ own: exited, proposes: null, its: its("ww") })).toBe(exited);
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
    proposes: null,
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
    // Until its branch is read, and on a detached HEAD.
    expect(rows[2]?.path).toBe("shop-web");
    expect(rows[3]).toEqual(row("x"));
  });

  it("counts a session that goes on in the next phase's, which has the row", () => {
    const next = row("n", { ring: "working", earlierPhases: [row("a", { ring: "done" })] });
    const rows = coordinatorRows([own, next], [coordinator, info("a", { startedBy: "c" }), info("n")]);
    expect(rows[0]).toMatchObject({ ring: "working", status: "1 session · 1 working" });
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
