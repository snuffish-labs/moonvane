// @vitest-environment jsdom
import { type Card, EMPTY_USAGE, type ProposalCard } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanView } from "../../../src/main/plans/plans.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { CoordinatorOverview } from "../../../src/renderer/coordinator/Overview.js";
import { installBridge } from "../../../src/renderer/example/bridge.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import { SessionMenus } from "../../../src/renderer/window/row-menu.js";
import type { SessionEntry } from "../../../src/renderer/window/Window.js";
import type { WayOut } from "../../../src/shared/landing.js";
import type { Limits } from "../../../src/shared/limits.js";
import { rightClick } from "../../helpers/right-click.js";
import { rowActions } from "../../helpers/row-actions.js";
import "../../helpers/setup-ui-sdk.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const NOW = new Date(2026, 11, 23, 10).getTime();
const DAY = 24 * 3_600_000;

const working = { ring: "working", status: "Working" } as const;
const stopped = { ring: "idle", status: "Stopped" } as const;
const done = { ring: "done", status: "Done" } as const;

function snap(id: string, info: Partial<SessionInfo>, more: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
    info: { id, cwd: "/work/shop-web", state: "running", startedAt: NOW, ...info },
    ...{ connected: true, unreachable: false, ring: "idle", status: "Idle", since: NOW, usage: EMPTY_USAGE },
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
  };
}
const lane = (id: string, info: Partial<SessionInfo>, more: Partial<SessionSnapshot> = {}) =>
  snap(id, { startedBy: "co", begunAt: NOW, ...info }, more);

/** The one session the sidebar has a row for, and what its menu does. */
const entries: SessionEntry[] = [
  {
    ...{ id: "2", name: "Works", ring: "working", status: "Working", age: "now", steps: undefined },
    ...{ path: "~/work/shop-web", branch: [], activeAt: 0, asks: false, done: false },
  },
];
const actions = rowActions();

/** Draws the overview of the coordinator `co` among `sessions`. */
function show(
  sessions: readonly SessionSnapshot[],
  co: Partial<SessionSnapshot> = {},
  tokens = 0,
  wakes = 0,
  limits: Limits | null = { sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null },
  plans: Record<string, PlanView> = {},
) {
  // A test can draw it more than once.
  Reflect.deleteProperty(window, "moonvane");
  installBridge({ sessions: [], past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], plans });
  vi.useFakeTimers({ now: NOW });
  const all = [
    snap("co", { coordinator: { mode: null, model: null }, link: "c00d1a7e", tokens, wakes }, co),
    ...sessions,
  ];
  const onOpen = vi.fn();
  const views = { subscribe: () => () => undefined, getSnapshot: () => all, limits };
  const menus = { sessions: entries, mac: true, vimKeys: false, actions, onPlace: vi.fn() };
  render(
    <SessionMenus.Provider value={menus}>
      <CoordinatorOverview views={views} id="co" tools={null} onOpen={onOpen} />
    </SessionMenus.Provider>,
  );
  return onOpen;
}
const titles = () => [...document.querySelectorAll(".kd-surf-card-head")].map((h) => h.textContent);
const line = (name: string) =>
  screen.getByText(name).closest(".kd-surf-row-body")?.querySelector(".kd-surf-row-sub")?.textContent;
const empty = () => screen.queryByText(/^No sessions yet/)?.textContent;

const question = (text: string): Card => ({
  ...{ id: "q", kind: "question" },
  questions: [{ question: text, header: "Dates", multiSelect: false, options: [] }],
});
const proposal = (names: string[]): ProposalCard => ({
  ...{ id: "p", kind: "proposal", mode: null, model: null },
  sessions: names.map((name) => ({ folder: "/work/shop-web", name, brief: "Do it.", owns: "", branch: name })),
});

/** Its pull request is open. */
const wayOut: WayOut = {
  ...{ next: null, others: 0, opens: true },
  pull: { key: { organization: "shop", repositoryId: "501", id: 7 }, draft: true },
};

describe("CoordinatorOverview", () => {
  it("groups the coordinator's own sessions, the one that needs you first, and opens one from its row", () => {
    const onOpen = show([
      lane("1", { title: "Idles" }),
      lane("2", { title: "Works" }, working),
      lane("3", { title: "Is done" }, done),
      lane("8", { title: "Landed", wayOut }, done),
      // One that works on for its pull request isn't only waiting for it.
      lane("9", { title: "Goes on", wayOut }, working),
      lane("4", { title: "Stopped", state: "stopped" }, stopped),
      lane("5", { title: "Asks" }, { ring: "waiting", status: "Question" }),
      lane("6", { title: "Works too" }, working),
      snap("7", { title: "Not its own" }, working),
    ]);
    expect(titles()).toEqual([
      "Needs you · 1",
      "Stopped · 1",
      "Ready for review · 1",
      "Pull request open · 1",
      "Working · 3",
      "Idle · 1",
      "Today",
    ]);
    const group = screen.getByRole("region", { name: "Working · 3" });
    expect(within(group).getAllByRole("button")).toHaveLength(3);
    fireEvent.click(within(group).getByRole("button", { name: /^Works too/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("6");
    expect(screen.queryByText("Not its own")).toBeNull();
  });

  it("has the menu a session has in the sidebar on its row", async () => {
    const onOpen = show([lane("1", { title: "Idles" }), lane("2", { title: "Works" }, working)]);
    vi.useRealTimers();
    const menu = await rightClick(screen.getByText("Works").closest(".kd-surf-row") as Element, /^Works$/);
    expect(menu.rows).toContain("Archive⌘⌫");
    menu.pick(/^Rename/);
    expect(actions.rename).toHaveBeenCalledExactlyOnceWith("2");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("says of an idle session that its folder was made again, in place of its task", () => {
    show([lane("1", { title: "Is back", task: "Adds the export", turns: 14, folderBack: true })]);
    expect(line("Is back")).toBe("Its folder was made again · 14 turns");
  });

  it("has those that wait for a free place in a group of their own, and one that couldn't start under Stopped", () => {
    const queued = { state: "queued" as const };
    show([
      lane("1", { title: "Idles" }),
      lane("2", { title: "Waits", ...queued }, { status: "Queued" }),
      lane("3", { title: "Can't", ...queued, error: "There is already a branch lanes/1." }, { status: "Queued" }),
    ]);
    expect(titles()).toEqual(["Stopped · 1", "Queued · 1", "Idle · 1", "Today"]);
    expect(line("Waits")).toBe("Starts when one of the others is done · not started");
    expect(line("Can't")).toBe("It couldn't start: There is already a branch lanes/1.");
  });

  it("says of a queued one until when the 5-hour window holds it back", () => {
    const queued = { state: "queued" as const };
    const window = { used: 80, resetsAt: NOW + 51 * 60_000 };
    const limits = { sessions: 1, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window };
    show([lane("1", { title: "Waits", ...queued }), lane("2", { title: "Waits too", ...queued })], {}, 0, 0, limits);
    const at = new Date(window.resetsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(line("Waits")).toBe(`Starts when the 5-hour window resets at ${at} · not started`);
    expect(line("Waits too")).toBe(
      `Starts once one of the others is done and the 5-hour window has reset at ${at} · not started`,
    );
  });

  it("says what a queued one waits for in one order, and that the day's dollars are spent", () => {
    const queued = { state: "queued" as const };
    const window = { used: 80, resetsAt: NOW + 51 * 60_000 };
    const spentUp = { c00d1a7e: 31 };
    const limits = { sessions: 1, turns: 40, dollars: 30, spentUp, share: 80, raisedAt: null, window: null };
    const its = [lane("1", { title: "Waits", ...queued }), lane("2", { title: "Waits too", ...queued })];
    show(its, {}, 0, 0, limits);
    expect(line("Waits")).toBe("Starts at midnight, as $31 is spent today · not started");
    expect(line("Waits too")).toBe("Starts once one of the others is done and the day is over · not started");
    cleanup();
    show(its, {}, 0, 0, { ...limits, window });
    const at = new Date(window.resetsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(line("Waits too")).toBe(
      `Starts once one of the others is done, the day is over and the 5-hour window has reset at ${at} · not started`,
    );
  });

  it("says of a session that it is at its limit of turns, and not of one short of it", () => {
    show([lane("1", { title: "Full", turns: 40 }, working), lane("2", { title: "Almost", turns: 39 }, working)]);
    expect(line("Full")).toMatch(/40 turns · at its limit$/);
    expect(line("Almost")).toMatch(/39 turns$/);
  });

  it("shows how many sessions run of as many as Settings lets, and none before that is known", () => {
    show([lane("1", { title: "Works" }, working)], {}, 0, 0, {
      sessions: 5,
      turns: 40,
      dollars: 30,
      spentUp: {},
      share: 80,
      raisedAt: null,
      window: null,
    });
    expect(screen.getByRole("progressbar", { name: "Sessions running" }).getAttribute("max")).toBe("5");
    cleanup();
    show([lane("1", { title: "Works" }, working)], {}, 0, 0, null);
    expect(screen.queryByRole("progressbar", { name: "Sessions running" })).toBeNull();
  });

  it("says under each name what the session does, or how it was checked, and its counts", () => {
    const since = { added: 84, removed: 31, turns: 2, at: NOW };
    show([
      lane("1", { title: "#4211", task: "Writing tests", sinceLooked: since, turns: 6 }, working),
      lane(
        "2",
        {
          ...{ title: "#4220", task: "Upgrade", checked: { tests: "passed", count: 318 }, turns: 5 },
          ...{ sinceLooked: { ...since, added: 12, removed: 9 }, workLeft: { commits: 2, files: 0 } },
        },
        done,
      ),
      lane("3", { title: "#4215", checked: { tests: "failed" }, turns: 1 }, done),
      lane("4", { title: "#4216", checked: { tests: "none" }, workLeft: { commits: 1, files: 0 } }, done),
      lane("5", { title: "Just begun", task: "Just begun" }, working),
    ]);
    expect(line("#4211")).toBe("Writing tests · +84 −31 since you looked · 6 turns");
    expect(line("#4220")).toBe("tests ran, 318 passed · +12 −9 · 2 commits · 5 turns");
    expect(line("#4215")).toBe("the last test run failed · 1 turn");
    expect(line("#4216")).toBe("no tests run since the last edit · 1 commit");
    expect(line("Just begun")).toBeUndefined();
  });

  it("says what a session asks, and how one stopped with what it left", () => {
    const left = { commits: 0, files: 3 };
    const over = { state: "stopped" as const };
    show([
      lane("1", { title: "#4211", turns: 4 }, { ring: "waiting", card: question("Include the end date?") }),
      // A screen that waits is more than the question under it.
      lane("2", { title: "#4215", asked: { question: "Which one?", at: 1 } }, { ring: "waiting", status: "Surface" }),
      lane("3", { title: "#4216", ...over, error: "killed", exitCode: 1, workLeft: left, turns: 2 }, stopped),
      lane("4", { title: "#4217", ...over, error: "no such folder" }, stopped),
      lane("5", { title: "#4218", ...over }, stopped),
      // Claude Code ended by itself, or doesn't answer, in a process that main still runs.
      lane("6", { title: "#4219" }, stopped),
      lane("7", { title: "#4220" }, { ...stopped, unreachable: true }),
      lane(
        "8",
        {
          ...{ title: "#4212", asked: { question: "Should I add it?", at: 1 }, turns: 8 },
          sinceLooked: { added: 120, removed: 14 },
        } as Partial<SessionInfo>,
        { ring: "waiting", status: "Asked you" },
      ),
    ]);
    expect(line("#4211")).toBe("Asks: Include the end date? · 4 turns");
    expect(line("#4212")).toBe("Asks in its chat: Should I add it? · +120 −14 · 8 turns");
    expect(line("#4215")).toBe("Surface");
    expect(line("#4216")).toBe("The session's process ended · 2 turns · 3 files not committed");
    expect(line("#4217")).toBe("The session didn't start");
    expect(line("#4218")).toBe("You stopped it");
    expect(line("#4219")).toBe("The session's process ended");
    expect(line("#4220")).toBe("MoonVane can't reach it");
    const rings = [...screen.getByRole("region", { name: "Stopped · 5" }).querySelectorAll("[data-state]")];
    expect(rings.map((r) => r.getAttribute("data-state"))).toEqual(["error", "error", "idle", "error", "error"]);
  });

  it("says that it has no sessions, and where those it proposes are", () => {
    show([]);
    expect(empty()).toBe("No sessions yet.");
    expect(titles()).toEqual(["Today"]);
    cleanup();
    show([], { card: proposal(["a", "b", "c"]) });
    expect(empty()).toBe("No sessions yet. The three it proposes are in the conversation.");
    cleanup();
    show([], { card: proposal(["a"]) });
    expect(empty()).toBe("No sessions yet. The one it proposes is in the conversation.");
    cleanup();
    show([lane("1", {})], { card: proposal(["a"]) });
    expect(empty()).toBeUndefined();
  });

  it("shows what the coordinator took, how many sessions run and the 5-hour window once it is read", () => {
    const sonnet = { value: "sonnet", displayName: "Sonnet", description: "", resolvedModel: null };
    const settings = {
      model: "sonnet",
      effort: "low" as const,
      mode: "auto",
      readOnly: false,
      coordinator: true as const,
    };
    const lanes = ["1", "2", "3"].map((id) => lane(id, { title: id }, working));
    show(lanes, { settings: { ...settings, models: [{ ...sonnet, efforts: ["low"] }] } }, 5100);
    expect(line("Coordinator")).toBe("5k tokens · Sonnet · low");
    const running = screen.getByRole("progressbar", { name: "Sessions running" });
    expect(running.getAttribute("aria-valuetext")).toBe("3 of 3");
    expect(running.hasAttribute("data-steps")).toBe(true);
    // Three at work is no finished bar.
    expect(document.querySelector("[data-done]")).toBeNull();
    expect(screen.queryByRole("progressbar", { name: /5-hour/ })).toBeNull();
    cleanup();
    const limit = { window: "five_hour", utilization: 13.6, resetsAt: (NOW + DAY) / 1000, status: "allowed" as const };
    show([lane("1", {}, { usage: { ...EMPTY_USAGE, rateLimits: [limit] } })]);
    const used = screen.getByRole("progressbar", { name: "5-hour window, percent" });
    expect(used.getAttribute("aria-valuetext")).toBe("14 of 100");
  });

  it("says how often MoonVane woke the coordinator, once it has", () => {
    show([lane("1", {})], {}, 5100);
    expect(line("Coordinator")).toBe("5k tokens");
    for (const [wakes, words] of [
      [1, "1 wake"],
      [2, "2 wakes"],
    ] as const) {
      cleanup();
      show([lane("1", {})], {}, 5100, wakes);
      expect(line("Coordinator")).toBe(`5k tokens · ${words}`);
    }
  });

  it("has work that was handed on once, by the session that does it now, and the one before while that waits for you", () => {
    const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: NOW };
    const first = { cwd: "/trees/a", title: "Phase 1", begunAt: NOW - DAY };
    const next = lane("2", { cwd: "/trees/a", title: "Phase 2", handoff }, working);
    show([lane("1", first), next]);
    expect(titles()).toEqual(["Working · 1", "Since yesterday"]);
    cleanup();
    show([lane("1", first, { ring: "waiting", status: "Waiting for you" }), next]);
    expect(titles()).toEqual(["Needs you · 1", "Working · 1", "Since yesterday"]);
  });

  it("names the last card after the day its first session started, which a restart doesn't move", () => {
    show([lane("1", { begunAt: NOW - DAY }), lane("2", {})]);
    expect(titles().at(-1)).toBe("Since yesterday");
    cleanup();
    show([lane("1", { begunAt: new Date(2026, 11, 21, 23).getTime() })]);
    expect(titles().at(-1)).toBe("Since Dec 21");
  });

  it("renders a still Spark (no spinner) for working sessions in the overview", () => {
    show([lane("1", {}, working)]);
    const spark = document.querySelector(".kd-coordinator-overview .kd-spark");
    expect(spark).not.toBeNull();
    expect(spark?.getAttribute("data-spinner")).toBe("none");
  });
});

describe("a session that runs a plan's phase", () => {
  const plan = (current: number, more: Partial<PlanView> = {}): PlanView => ({
    ...{ file: "docs/plan.md", path: "/docs/plan.md", title: "#4215 Report export", handoffs: [], error: null },
    phases: ["Map", "Service", "Button"].map((name, i) => ({ number: i + 1, name, done: i + 1 < current })),
    current,
    ...more,
  });
  const rings = () =>
    [...document.querySelectorAll(".kd-plan-ring")].map((r) => [
      r.querySelector("svg")?.getAttribute("data-state") ?? "working",
      r.hasAttribute("data-current"),
    ]);

  it("is one row, named for the plan, with the phase it is on and a ring for each", () => {
    show([lane("3", { title: "Next phase", task: "Putting it in", turns: 4 }, working)], {}, 0, 0, null, {
      "3": plan(2),
    });
    expect(titles()[0]).toBe("Working · 1");
    expect(line("#4215 Report export")).toBe("Phase 2/3 · Service · 4 turns");
    expect(rings()).toEqual([
      ["done", false],
      ["working", true],
      ["idle", false],
    ]);
  });

  it("needs you while its next phase waits for you to go on", () => {
    show([lane("3", { title: "Map" }, done)], {}, 0, 0, null, { "3": plan(1, { waits: true }) });
    expect(titles()[0]).toBe("Needs you · 1");
    expect(line("#4215 Report export")).toBe("Phase 1/3 · Map · Plan paused");
  });

  it("has no ring for each phase when they are more than twelve", () => {
    const phases = Array.from({ length: 13 }, (_, i) => ({ number: i + 1, name: `P${i + 1}`, done: false }));
    show([lane("3", {}, working)], {}, 0, 0, null, { "3": plan(1, { phases }) });
    expect(line("#4215 Report export")).toBe("Phase 1/13 · P1");
    expect(rings()).toEqual([]);
  });
});
