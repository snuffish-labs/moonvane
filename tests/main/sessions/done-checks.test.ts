import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoneChecks } from "../../../src/main/sessions/done-checks.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import type { Checked } from "../../../src/shared/test-runs.js";

const CLAUDE = "11111111-1111-4111-8111-111111111111";
const use = (id: string, name: string, input: object) =>
  JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (id: string, content: string) =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });
const EDIT = [use("a", "Edit", { file_path: "/work/cart.ts" }), result("a", "The file was updated")];
const TEST = [use("b", "Bash", { command: "npm test" }), result("b", "Tests  212 passed (212)")];

let projects: string;
beforeEach(() => {
  projects = mkdtempSync(join(tmpdir(), "moonvane-checked-"));
  mkdirSync(join(projects, "-work"));
});
afterEach(() => rmSync(projects, { recursive: true, force: true }));

const transcript = (...lines: string[]) => writeFileSync(join(projects, "-work", `${CLAUDE}.jsonl`), lines.join("\n"));

/** One session, whose `checked` is what the reader last noted on it, as `Sessions.noteChecked` keeps it. */
function setup(first: Partial<SessionInfo> = { done: true }) {
  let session = { id: "1", cwd: "/work", state: "running", startedAt: 0, ...first } as SessionInfo;
  const noted: (Checked | null)[] = [];
  const failed = vi.fn();
  // Another done session, read before and never started, so a read of it says nothing but that it came.
  const last = { id: "last", cwd: "/work", state: "running", startedAt: 0, done: true, checked: null } as SessionInfo;
  let lastRead = () => {};
  const checks = new DoneChecks({
    sessions: () => [session, last],
    claudeSession: (id) => (id === "last" ? null : CLAUDE),
    planFile: () => "/work/plan.md",
    projects,
    note: (id, checked) => {
      if (id === "last") return lastRead();
      noted.push(checked);
      session = { ...session, checked };
    },
    failed,
  });
  const markNotDone = () => {
    const { done: _, ...rest } = session;
    session = rest;
  };
  /** Resolves once every read asked for so far has ended, since they run in the order asked. */
  const allRead = () =>
    new Promise<void>((done) => {
      lastRead = done;
      checks.turnEnded("last");
    });
  return { checks, noted, failed, markNotDone, allRead };
}

describe("how done sessions were checked", () => {
  it("reads a done session's transcript once, however often the sessions change meanwhile", async () => {
    transcript(...EDIT, ...TEST);
    const { checks, noted, allRead } = setup();
    checks.look();
    checks.look();
    await vi.waitFor(() => expect(noted).toEqual([{ tests: "passed", count: 212 }]));
    checks.look();
    await allRead();
    expect(noted).toHaveLength(1);
  });

  it("goes by the file of the plan the session runs", async () => {
    transcript(...EDIT, ...TEST, use("c", "Edit", { file_path: "/work/plan.md" }), result("c", "Updated"));
    const { checks, noted } = setup();
    checks.look();
    await vi.waitFor(() => expect(noted).toEqual([{ tests: "passed", count: 212 }]));
  });

  it("leaves a session that isn't done alone", async () => {
    transcript(...EDIT);
    const { checks, noted, allRead } = setup({});
    checks.look();
    checks.turnEnded("1");
    await allRead();
    expect(noted).toEqual([]);
  });

  it("has nothing to check of a coordinator you marked done", async () => {
    transcript(...EDIT, ...TEST);
    const { checks, noted, allRead } = setup({ done: true, coordinator: { mode: null, model: null } });
    checks.look();
    checks.turnEnded("1");
    await allRead();
    expect(noted).toEqual([]);
  });

  it("reads again when a done session ends a turn", async () => {
    transcript(...EDIT, ...TEST);
    const { checks, noted } = setup();
    checks.look();
    await vi.waitFor(() => expect(noted).toHaveLength(1));
    transcript(...EDIT, ...TEST, use("c", "Write", { file_path: "/work/new.ts" }), result("c", "File created"));
    checks.turnEnded("1");
    await vi.waitFor(() => expect(noted).toEqual([{ tests: "passed", count: 212 }, { tests: "none" }]));
  });

  it("notes nothing on a session marked not done while its read waited", async () => {
    transcript(...EDIT);
    const { checks, noted, markNotDone, allRead } = setup();
    checks.look();
    markNotDone();
    await allRead();
    expect(noted).toEqual([]);
  });

  it("goes on reading after a note that throws", async () => {
    transcript(...EDIT, ...TEST);
    const noted: (Checked | null)[] = [];
    const failed = vi.fn();
    const checks = new DoneChecks({
      sessions: () => [{ id: "1", cwd: "/work", state: "running", startedAt: 0, done: true }],
      claudeSession: () => CLAUDE,
      planFile: () => "/work/plan.md",
      projects,
      note: (_id, checked) => {
        noted.push(checked);
        if (noted.length === 1) throw new Error("the window is gone");
      },
      failed,
    });
    checks.look();
    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith("1", new Error("the window is gone")));
    checks.turnEnded("1");
    await vi.waitFor(() => expect(noted).toHaveLength(2));
    expect(noted[1]).toEqual({ tests: "passed", count: 212 });
  });

  it("says so, and notes nothing to show, when the transcript can't be read", async () => {
    const { checks, noted, failed, allRead } = setup();
    checks.look();
    await vi.waitFor(() => expect(noted).toEqual([null]));
    expect(failed).toHaveBeenCalledWith("1", expect.objectContaining({ message: expect.stringContaining(CLAUDE) }));
    // Once is enough: the session is read again when it ends a turn.
    checks.look();
    await allRead();
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("skips Claude transcript lookup cleanly for Antigravity sessions without reporting a failure", async () => {
    const noted: (Checked | null)[] = [];
    const failed = vi.fn();
    const checks = new DoneChecks({
      sessions: () => [
        {
          id: "agy-1",
          cwd: "/work/a",
          provider: "antigravity",
          state: "running",
          startedAt: 1,
          done: true,
        },
      ],
      claudeSession: () => "agy-conv-1",
      planFile: () => null,
      projects: join(tmpdir(), "nonexistent-projects"),
      note: (_id, checked) => noted.push(checked),
      failed,
    });
    checks.look();
    await vi.waitFor(() => expect(noted).toEqual([null]));
    expect(failed).not.toHaveBeenCalled();
  });
});
