// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { draftsKey, writeDrafts as writePullDrafts } from "../../../src/renderer/pulls/drafts.js";
import { writeDrafts } from "../../../src/renderer/review/session-kept.js";
import { ClearSheet } from "../../../src/renderer/window/ClearSheet.js";
import { type Clearable, clearable, clearFacts, hasDrafts, isBusyAgain } from "../../../src/renderer/window/clear.js";
import { underParents, workspaceRows } from "../../../src/renderer/window/sessions.js";
import type { SessionEntry, WorkspaceEntry } from "../../../src/renderer/window/Window.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(cleanup);

const NOW = Date.now();
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** A session that was idle for an hour, called by its id. */
const entry = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({
  ...{ id, name: id, ring: "idle", status: "Idle", path: "~/p", activeAt: NOW - HOUR },
  ...more,
});
const alone = (session: SessionEntry, pinned?: number): WorkspaceEntry => ({
  ...{ id: `w-${session.id}`, sessions: [session], panes: [], dividers: [], focus: session },
  ...(pinned !== undefined && { pinned }),
});
/** One workspace with `over` and, under it, each of `rest`, which says what it was started from. */
function tree(over: SessionEntry, rest: readonly SessionEntry[], pinned?: number): WorkspaceEntry[] {
  const all = [over, ...rest];
  const tabs: [string, ...string[]] = [over.id, ...rest.map((s) => s.id)];
  const from = all.map(({ id, startedBy }) => ({ id, ...(startedBy !== undefined && { childOf: startedBy }) }));
  const root = { kind: "pane" as const, id: "p", tabs, active: over.id };
  const row = { id: "w", root, focus: over.id, ...(pinned !== undefined && { pinned }) };
  return workspaceRows([row], underParents(all, from));
}
const listed = (rows: readonly WorkspaceEntry[], under: string | null = null, drafted = "") =>
  clearable(rows, NOW, under, (id) => id === drafted).map(
    ({ session, why, said, ticked }) => `${session.id}: ${why}, ${said}${ticked ? "" : ", not ticked"}`,
  );

describe("what Clear sessions lists", () => {
  it("has what you are done with, what you never used and what was idle for a day, each with how long ago", () => {
    const rows = [
      entry("done", { ring: "done", status: "Done", done: true }),
      entry("review", { dealtWith: true }),
      entry("unused", { unused: true, activeAt: NOW - 3 * DAY }),
      entry("old", { activeAt: NOW - 4 * DAY }),
      entry("stopped", { status: "Stopped", stopped: true, activeAt: NOW - 2 * DAY }),
      entry("recent"),
      entry("there", { server: "north", activeAt: NOW - 4 * DAY }),
    ].map((s) => alone(s));
    expect(listed(rows)).toEqual([
      "done: finished, Done · 1h",
      "review: finished, reviewed · 1h",
      "unused: unused, no message · 3d",
      "old: idle, 4d, not ticked",
      "stopped: idle, 2d, not ticked",
    ]);
  });

  it("never has one that archiving would cost you something", () => {
    const old = { done: true, activeAt: NOW - 3 * DAY };
    const kept: Partial<SessionEntry>[] = [
      { ring: "working" },
      { ring: "waiting" },
      { asks: true },
      { workLeft: { files: 1, commits: 0 } },
      { workLeft: null },
      { unsent: true },
      { failed: true },
      { queued: true },
      { starting: true },
      { keeps: true },
      { cloud: true },
      { earlierPhases: [entry("phase 1", { ring: "working" })] },
    ];
    for (const more of kept) expect([more, listed([alone(entry("s", { ...old, ...more }))])]).toEqual([more, []]);
    expect(listed([alone(entry("s", old), 1)])).toEqual([]);
    expect(listed([alone(entry("s", old))], null, "s")).toEqual([]);
    expect(listed([alone(entry("s", { ...old, earlierPhases: [entry("p1")] }))], null, "p1")).toEqual([]);
    expect(listed([alone(entry("s", { ...old, workLeft: { files: 0, commits: 0 } }))])).toHaveLength(1);
  });

  it("has what stands under a pinned session or a coordinator, but not that one", () => {
    const review = entry("review", { dealtWith: true, startedBy: "top" });
    expect(listed(tree(entry("top", { done: true }), [review], 1))).toEqual(["review: finished, reviewed · 1h"]);
    expect(listed(tree(entry("top", { done: true, coordinator: true }), [review]))).toHaveLength(1);
    expect(listed(tree(entry("top", { done: true }), [review]))).toHaveLength(2);
  });

  it("has only those under the session whose menu it was opened from, however far down", () => {
    const rows = [
      ...tree(entry("top", { done: true }), [
        entry("next", { done: true, startedBy: "top" }),
        entry("its review", { dealtWith: true, startedBy: "next" }),
      ]),
      alone(entry("other", { done: true })),
    ];
    expect(listed(rows, "top")).toHaveLength(2);
    expect(listed(rows, "next")).toEqual(["its review: finished, reviewed · 1h"]);
  });
});

it("knows one that has got something to do since it was listed, a phase of a plan's row too", () => {
  const rows = [alone(entry("a", { ring: "working", earlierPhases: [entry("a1")] })), alone(entry("b"))];
  expect(["a", "a1", "b", "gone"].map((id) => isBusyAgain(rows, id))).toEqual([true, true, false, false]);
});

describe("what a session's row can't say", () => {
  const info = (more: Partial<SessionInfo> = {}): SessionInfo => ({
    ...{ id: "1", cwd: "/work/shop", state: "running", startedAt: 0, workLeft: { files: 0, commits: 0 } },
    ...more,
  });
  const finding = { file: "a.ts", line: 1, title: "", body: "", ticked: true } as never;
  const review = { by: "team-review", at: 9, from: 0 };
  const skill = { name: "team-review", of: "abc", at: 5 };

  it("knows a review whose findings you have sent or discarded from one that still has some", () => {
    const reads = (reviews: SessionInfo["reviews"]) =>
      clearFacts(info({ skill }), false, [info({ link: "abc", ...(reviews && { reviews }) })]).dealtWith === true;
    expect(reads([{ ...review, findings: [], over: true }])).toBe(true);
    expect(reads([{ ...review, findings: [] }])).toBe(true);
    expect(reads([{ ...review, findings: [finding] }])).toBe(false);
    expect(reads([{ ...review, by: "code-review", findings: [] }])).toBe(false);
    // An earlier run's, from before this one started.
    expect(reads([{ ...review, at: 4, findings: [], over: true }])).toBe(false);
    expect(reads(undefined)).toBe(false);
    expect(clearFacts(info({ skill }), false, [])).toEqual({});
  });

  it("knows one without a message from one that has run, or has a start or drafts of its own", () => {
    expect(clearFacts(info(), false, [])).toEqual({ unused: true });
    for (const more of [{ turns: 1 }, { task: "Refunds" }, { schedule: "nightly" }, { skill }])
      expect(clearFacts(info(more), false, [])).toEqual({});
  });

  it("keeps one with something you wrote, findings that wait, something that runs on or work on its way out", () => {
    const wayOut = { next: "push" as const, others: 0, opens: true };
    const server = { id: "b", command: "npm start", server: true } as never;
    const keeps = (more: Partial<SessionInfo>, written = false) =>
      clearFacts(info({ turns: 1, ...more }), written, []).keeps === true;
    expect([keeps({}), keeps({}, true)]).toEqual([false, true]);
    for (const more of [{ background: [server] }, { runsBeside: true as const }, { wayOut }])
      expect(keeps(more)).toBe(true);
    expect(keeps({ reviews: [{ ...review, findings: [finding] }] })).toBe(true);
    expect(keeps({ reviews: [{ ...review, findings: [finding], over: true }] })).toBe(false);
  });

  it("keeps one whose folder hasn't been read yet, unless it has no work of its own", () => {
    const { workLeft: _, ...unread } = info({ turns: 1 });
    expect(clearFacts(unread, false, [])).toEqual({ keeps: true });
    expect(clearFacts({ ...unread, readOnly: true }, false, [])).toEqual({});
  });

  it("knows the comments you never sent, in its Review and on its pull request, and doesn't take unreadable ones for none", () => {
    const pull = { organization: "contoso", project: "Shop", repositoryId: "r", id: 7 } as never;
    const its = info({ link: "abc", pull });
    const draft = { path: "a.ts", line: 1, removed: false, text: "Why one?" };
    expect(hasDrafts(its)).toBe(false);
    writePullDrafts(draftsKey(pull), [{ ...draft, head: null }]);
    expect([hasDrafts(its), hasDrafts(info({ link: "abc" }))]).toEqual([true, false]);
    writeDrafts("abc", [draft]);
    expect(hasDrafts(info({ link: "abc" }))).toBe(true);
    localStorage.setItem("kladler.reviewDrafts", "{");
    expect(hasDrafts(info({ link: "abc" }))).toBe(true);
    localStorage.clear();
  });
});

describe("the dialog", () => {
  const one = (id: string, why: Clearable["why"]): Clearable => ({
    ...{ session: entry(id), why, said: "2d", ticked: why !== "idle" },
  });
  const LIST = [one("a", "finished"), one("b", "finished"), one("c", "unused"), one("d", "idle")];
  function open(list = LIST) {
    const props = { onArchive: vi.fn(), onClose: vi.fn() };
    const sheet = (now: readonly Clearable[]) => <ClearSheet under={null} list={now} {...props} />;
    const { rerender } = render(sheet(list));
    const archived = () => props.onArchive.mock.calls.map(([its]) => its.map((c: Clearable) => c.session.id).join(" "));
    return { ...props, archived, change: (now: readonly Clearable[]) => rerender(sheet(now)) };
  }
  const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("checkbox", { name });

  it("opens with all but the idle ones ticked, and ↵ archives those", () => {
    const { archived, onClose } = open();
    expect(screen.getByRole("button", { name: /^Archive 3/ })).toBeTruthy();
    // The ↵ that picked it in the command menu may still be held.
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter", repeat: true });
    expect(archived()).toEqual([]);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter" });
    expect(archived()).toEqual(["a b c"]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("ticks a group at once, and shows when only some of it is ticked", () => {
    const { archived } = open();
    fireEvent.click(box(/^a/));
    expect([box(/^Finished/).checked, box(/^Finished/).indeterminate]).toEqual([false, true]);
    fireEvent.click(box(/^Finished/));
    expect([box(/^a/).checked, box(/^Finished/).indeterminate]).toEqual([true, false]);
    fireEvent.click(box(/^Finished/));
    fireEvent.click(box(/^Idle for over a day/));
    fireEvent.click(screen.getByRole("button", { name: /^Archive 2/ }));
    expect(archived()).toEqual(["c d"]);
  });

  it("follows the sessions while it is open, and keeps what you changed", () => {
    const { change, archived } = open();
    fireEvent.click(box(/^b/));
    change([...LIST.slice(1), one("e", "finished")]);
    expect(within(screen.getByRole("region", { name: "Finished" })).getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter" });
    expect(archived()).toEqual(["c e"]);
  });

  it("has nothing to archive with none ticked, and says so with none to list", () => {
    const { change, archived } = open([one("d", "idle")]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Archive 0/ }).disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Enter" });
    expect(archived()).toEqual([]);
    change([]);
    expect(screen.getByText("Nothing to clear now.")).toBeTruthy();
  });
});
