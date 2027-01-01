// @vitest-environment jsdom

import type { BuildCause, Discussions, Work } from "@moonvane/azure-devops/protocol";
import { type PipelineRun, type RunDetails, type RunState, runKey } from "@moonvane/pulls/protocol";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DevOpsView } from "../../../src/renderer/devops/DevOpsView.js";
import { Pipelines } from "../../../src/renderer/devops/pipelines/Pipelines.js";
import { usePipelines } from "../../../src/renderer/devops/pipelines/usePipelines.js";
import { DEVOPS_START, type DevOpsAt } from "../../../src/renderer/devops/place.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns, withOldRuns } from "../../../src/renderer/example/pipelines-data.js";
import { narrowTo } from "../../../src/renderer/places/narrowed.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { BothRuns, PipelinesBridge } from "../../../src/shared/ipc.js";
import { keyText } from "../../../src/shared/key-map.js";
import { placeOfItem } from "../../../src/shared/place.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { findWord } from "../../helpers/find.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { windowAt } from "../../helpers/setup-ui-sdk.js";
import { NOTHING_WAITS } from "./no-outbox.js";

beforeAll(keepFocus);

const NOW = Date.parse("2026-12-20T12:00:00Z");
const OUT = { state: "signed-out" } as const;
const never = () => new Promise<never>(() => {});
const fine = { error: null, signInRefused: false, offline: false, next: null } as const;
const { azure, gitHub } = pipelineRuns(NOW);
const itemsOf = (read: BothRuns["azure"]) => (read.state === "synced" ? read.items : []);

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  // Wide enough for the run beside the list.
  vi.stubGlobal("matchMedia", windowAt(1440));
});
afterEach(() => {
  cleanup();
  act(() => narrowTo(null));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const bridgeOf = (over: Partial<PipelinesBridge> = {}): PipelinesBridge => ({
  runs: vi.fn(async (): Promise<BothRuns> => ({ azure, gitHub })),
  jobs: vi.fn<PipelinesBridge["jobs"]>(async () => FAILED_JOBS),
  log: vi.fn<PipelinesBridge["log"]>(async () => FAILED_LOG),
  explain: vi.fn<PipelinesBridge["explain"]>(never),
  rerun: vi.fn<PipelinesBridge["rerun"]>(async () => {}),
  cancel: vi.fn<PipelinesBridge["cancel"]>(async () => {}),
  definitions: vi.fn<PipelinesBridge["definitions"]>(async () => []),
  trigger: vi.fn<PipelinesBridge["trigger"]>(async () => {}),
  ...over,
});

/** What the view asks for on its other tabs; nothing answers. */
const OTHERS = {
  discussions: { state: "syncing" } as Discussions,
  onSetAside: () => {},
  outbox: NOTHING_WAITS,
  sprint: {
    ...{ onTeam: () => () => {}, read: never, known: never, sizes: never, drop: never, teams: never },
    ...{ follow: never, onLooks: () => () => {}, look: never },
  },
  search: { find: never, issues: async () => null, more: never },
  items: {
    ...{ known: async () => null, read: never, start: vi.fn(), picture: vi.fn(), organizations: vi.fn() },
    ...{ comment: vi.fn(), states: vi.fn(), sprints: vi.fn(), move: vi.fn(), edit: vi.fn(), link: vi.fn() },
    ...{ check: vi.fn(), history: vi.fn(), split: vi.fn(), teammates: vi.fn(), people: vi.fn(async () => []) },
    ...{ linkables: vi.fn(async () => []), createTasks: vi.fn(), draft: vi.fn(), sumUp: vi.fn() },
  },
  onWords: () => {},
  claude: { sessions: [], onStart: () => {}, onSession: () => {} },
  onStandUp: never,
  keeping: {
    onKept: (fn: (kept: Record<string, never>) => void) => {
      fn({});
      return () => {};
    },
    keep: never,
  },
  builds: [],
  onReadNow: () => {},
};

const NO_WORK: Work = { state: "synced", at: "2026-12-20T11:59:00Z", items: [], failures: [], ...fine };
type Shown = Omit<ComponentProps<typeof DevOpsView>, "work" | "now" | "at" | "onAt" | "pipelines"> & {
  tab: "pipelines" | "work";
  bridge: PipelinesBridge;
};
function View({ tab, bridge, ...props }: Shown) {
  const [at, setAt] = useState<DevOpsAt>({ ...DEVOPS_START, tab });
  const pipelines = usePipelines(bridge, at.tab === "pipelines", "");
  return <DevOpsView {...props} pipelines={pipelines} work={NO_WORK} now={NOW} at={at} onAt={setAt} />;
}

/** Lets `ms` pass, and then what it brought ask for more: a run's jobs, and then a log. */
async function settle(ms = 0) {
  for (const time of [ms, 300, 1]) await act(() => vi.advanceTimersByTimeAsync(time));
}

async function show(bridge: PipelinesBridge, tab: Shown["tab"] = "pipelines") {
  const did = { onFix: vi.fn(), onSignIn: vi.fn(), onError: vi.fn() };
  render(<View {...OTHERS} {...did} bridge={bridge} tab={tab} />);
  await settle();
  return did;
}

const panel = () => screen.getByRole("complementary");
const rows = (group: string) =>
  within(screen.getByRole("region", { name: new RegExp(`^${group}`) }))
    .getAllByRole("button")
    .map((b) => b.closest("li")?.textContent);

/** One run as Azure DevOps gives it while it goes from the queue to its end. */
const [some] = itemsOf(azure);
function only(state: RunState, over: Partial<PipelineRun> = {}): BothRuns {
  if (!some) throw new Error("No run to start from");
  const at = new Date(NOW - 60_000).toISOString();
  const over2 = state === "failed" || state === "passed";
  const run: PipelineRun = {
    ...some,
    ...{ title: "Add a receipt", state, jobs: null, failedIn: null, waited: 0, queued: at, branch: "main", pull: null },
    ...{ onDefault: true, started: state === "queued" ? null : at, finished: over2 ? at : null, ...over },
  };
  return {
    azure: { state: "synced", at: new Date(Date.now()).toISOString(), items: [run], failures: [], ...fine },
    gitHub: OUT,
  };
}

describe("the list", () => {
  it("shows both places' runs by how they stand, and how many go on beside the tab's name", async () => {
    await show(bridgeOf());
    expect(screen.getByRole("heading", { name: "main is failing in shop-web." })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Pipelines · 3/ })).toBeTruthy();
    expect(rows("Running now")).toHaveLength(3);
    expect(rows("Failed last")[0]).toContain("Run the unit tests");
    expect(rows("Passed last")).toHaveLength(5);
  });

  it("says how long a deployment took without its wait for an approval", async () => {
    const times = {
      started: new Date(NOW - 11 * 3_600_000).toISOString(),
      finished: new Date(NOW - 1000).toISOString(),
    };
    await show(bridgeOf({ runs: async () => only("passed", { ...times, waited: 10.9 * 3_600_000 }) }));
    expect(rows("Passed last")[0]).toContain("5m 59s");
  });

  it("follows a run from the queue to where it failed, sooner while it goes on", async () => {
    const stands = [
      only("queued"),
      only("running", { jobs: { done: 1, of: 4 } }),
      only("failed", { failedIn: "Run the unit tests" }),
    ];
    const jobs = vi.fn(async () => FAILED_JOBS);
    const bridge = bridgeOf({ jobs, runs: vi.fn(async () => stands.shift() ?? only("passed")) });
    await show(bridge);
    expect(rows("Running now")[0]).toContain("waits to start");
    await settle(15_000);
    expect(rows("Running now")[0]).toContain("1 of 4 jobs done");
    jobs.mockClear();
    await settle(15_000);
    expect(rows("Failed last")[0]).toContain("Run the unit tests");
    expect(screen.queryByRole("region", { name: /^Running now/ })).toBeNull();
    // The panel followed it there.
    expect(jobs).toHaveBeenCalled();
    expect(within(panel()).getByText(/failed$/, { selector: ".kd-list-number" })).toBeTruthy();
    // With nothing going on it reads once a minute.
    await settle(15_000);
    expect(bridge.runs).toHaveBeenCalledTimes(3);
    await settle(45_000);
    expect(bridge.runs).toHaveBeenCalledTimes(4);
  });

  it("reads each minute while you are elsewhere, sooner while you look at a run that goes on", async () => {
    const bridge = bridgeOf();
    await show(bridge, "work");
    expect(bridge.runs).toHaveBeenCalledTimes(1);
    await settle(50_000);
    expect(bridge.runs).toHaveBeenCalledTimes(1);
    // What was read a while ago is read again as you look.
    fireEvent.click(screen.getByRole("tab", { name: /^Pipelines/ }));
    await settle();
    expect(bridge.runs).toHaveBeenCalledTimes(2);
    await settle(15_000);
    expect(bridge.runs).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    await settle(50_000);
    expect(bridge.runs).toHaveBeenCalledTimes(3);
    await settle(10_000);
    expect(bridge.runs).toHaveBeenCalledTimes(4);
  });

  it("reads at once when what you are signed in to changes", async () => {
    const bridge = bridgeOf();
    const { rerender } = renderHook(({ to }) => usePipelines(bridge, false, to), { initialProps: { to: "out" } });
    await settle();
    rerender({ to: "in" });
    await settle();
    expect(bridge.runs).toHaveBeenCalledTimes(2);
  });

  it("shows one place's runs when the title bar's switch is on it", async () => {
    await show(bridgeOf());
    act(() => narrowTo(placeOfItem({ organization: "example-labs/tidy-cli", project: "tidy-cli" })));
    expect(screen.queryByRole("region", { name: /^Running now/ })).toBeNull();
    expect(rows("Passed last")).toHaveLength(2);
    act(() => narrowTo(placeOfItem({ organization: "example-labs/other", project: "other" })));
    expect(screen.getByText("No pipeline has run in other lately.")).toBeTruthy();
  });

  it("keeps the picked run beside the list when a later read puts another one first", async () => {
    const [first, second] = itemsOf(gitHub);
    if (gitHub.state !== "synced" || !first || !second) throw new Error("Not read");
    const later = {
      ...gitHub,
      items: [{ ...first, id: 900, title: "Newer", queued: new Date(NOW).toISOString() }, first],
    };
    const reads: BothRuns[] = [{ azure: OUT, gitHub: { ...gitHub, items: [first] } }];
    await show(bridgeOf({ runs: vi.fn(async () => reads.shift() ?? { azure: OUT, gitHub: later }) }));
    expect(panel().getAttribute("aria-label")).toBe(first.title);
    await settle(15_000);
    expect(rows("Running now")[0]).toContain("Newer");
    expect(panel().getAttribute("aria-label")).toBe(first.title);
  });
});

describe("what passed long ago", () => {
  const { azure, gitHub } = withOldRuns(NOW);
  const withOld = () => bridgeOf({ runs: async () => ({ azure, gitHub }) });
  const LINE = "5 passed over 30 days ago";
  const line = () => screen.getByRole("button", { name: LINE });
  const heading = (words: string) => screen.queryByRole("region", { name: words });

  it("stands on one line at the end of what passed last, with where it ran", async () => {
    await show(withOld());
    expect(heading("Passed last, 6")).toBeTruthy();
    expect(rows("Passed last").at(-1)).toBe(`${LINE}shop-api, tidy-cli, atlas and 2 more`);
    expect(screen.queryByRole("button", { name: "First build" })).toBeNull();
  });

  it("shows when you open the line, with the first of it picked and in focus", async () => {
    await show(withOld());
    line().focus();
    await settle();
    expect(screen.getByText("What passed long ago shows when you open this line.")).toBeTruthy();
    fireEvent.click(line());
    await settle();
    expect(heading("Passed last, 11")).toBeTruthy();
    expect(screen.queryByRole("button", { name: LINE })).toBeNull();
    expect(document.activeElement?.textContent).toBe("Round refunds to whole cents");
    expect(panel().getAttribute("aria-label")).toBe("Round refunds to whole cents");
  });

  it("is still open when you come back from a run's page", async () => {
    await show(withOld());
    fireEvent.click(line());
    fireEvent.doubleClick(screen.getByRole("button", { name: "First build" }));
    await settle();
    expect(heading("Passed last, 11")).toBeNull();
    pressKey("Escape", document.body);
    await settle();
    expect(heading("Passed last, 11")).toBeTruthy();
    expect(panel().getAttribute("aria-label")).toBe("First build");
  });

  it("never folds a failure, however old", async () => {
    await show(bridgeOf({ runs: async () => only("failed", { finished: "2026-01-02T12:00:00Z" }) }));
    expect(rows("Failed last")).toHaveLength(1);
  });

  it("stands alone when nothing else is there, and names the pipelines in one repository's list", async () => {
    const items = itemsOf(gitHub).filter((r) => r.id === 22);
    await show(bridgeOf({ runs: async () => ({ azure: OUT, gitHub: { ...gitHub, items } as typeof gitHub }) }));
    expect(screen.queryByRole("region", { name: /^Passed last/ })).toBeNull();
    const only = () => screen.getByRole("button", { name: "1 passed over 30 days ago" }).closest("li")?.textContent;
    expect(only()).toContain("tidy-cli");
    act(() => narrowTo(placeOfItem({ organization: "example-labs/tidy-cli", project: "tidy-cli" })));
    expect(only()).toContain("Docs site");
  });

  it("is found with ⌘F, which opens the line", async () => {
    await show(withOld());
    const { count, field } = await findWord("First build");
    await settle();
    expect(count).toBe("1 of 1");
    expect(heading("Passed last, 11")).toBeTruthy();
    // The rows that come don't take the focus from the box.
    expect(document.activeElement).toBe(field);
  });
});

describe("what it says when there is nothing to list", () => {
  const trouble = { error: "no network", signInRefused: false, offline: false, next: null };

  it("says that nothing has run", async () => {
    await show(bridgeOf({ runs: async () => ({ azure: { ...azure, items: [] } as typeof azure, gitHub: OUT }) }));
    expect(screen.getByText("No pipeline has run lately in what you follow.")).toBeTruthy();
  });

  it("offers the sign-in when no place is signed in", async () => {
    const { onSignIn } = await show(bridgeOf({ runs: async () => ({ azure: OUT, gitHub: OUT }) }));
    fireEvent.click(screen.getByRole("button", { name: /Sign in|Settings/ }));
    expect(onSignIn).toHaveBeenCalled();
  });

  it("says that you may not see the builds, instead of that nothing ran", async () => {
    const error = "You may not see the builds in Payments.";
    const failures = [{ organization: "Azure DevOps", error, partial: true }];
    await show(
      bridgeOf({ runs: async () => ({ azure: { ...azure, items: [], failures } as typeof azure, gitHub: OUT }) }),
    );
    expect(screen.getByText("No runs could be read.")).toBeTruthy();
    expect(screen.getByText(new RegExp(error))).toBeTruthy();
  });

  it("shows why it couldn't be read, and reads again when you ask", async () => {
    const reads: BothRuns[] = [{ azure: { state: "failed", ...trouble }, gitHub: OUT }];
    const bridge = bridgeOf({ runs: vi.fn(async () => reads.shift() ?? { azure, gitHub }) });
    await show(bridge);
    expect(screen.getByText(/no network/)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
    await settle();
    expect(rows("Running now")).toHaveLength(3);
  });

  it("keeps the last runs while there is no network", async () => {
    await show(
      bridgeOf({ runs: async () => ({ azure: { ...azure, ...trouble, offline: true } as typeof azure, gitHub }) }),
    );
    expect(rows("Failed last")).toHaveLength(2);
    expect(screen.getByText("You are offline.")).toBeTruthy();
  });
});

describe("a run", () => {
  /** Shows the failed run on `main`, beside the list. */
  async function failed(over: Partial<PipelinesBridge> = {}) {
    const bridge = bridgeOf(over);
    const did = await show(bridge);
    fireEvent.focus(screen.getByRole("button", { name: /Show VAT on every line/ }));
    await settle();
    return { bridge, ...did };
  }

  it("shows its jobs, with the step it failed in open and that step's log", async () => {
    const { bridge } = await failed();
    const { getByRole, getByText } = within(panel());
    expect(getByText("Jobs, 1 of 4 failed")).toBeTruthy();
    expect(within(getByRole("list", { name: "Steps of Test" })).getAllByRole("button")).toHaveLength(2);
    expect(bridge.log).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3127 }), "test", "test-2");
    expect(getByRole("region", { name: "Log of Run the unit tests" }).textContent).toContain("1 of 212 tests failed");
    fireEvent.click(getByRole("button", { name: /^Lint/ }));
    fireEvent.click(getByRole("button", { name: /Check the style/ }));
    await settle();
    expect(bridge.log).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3127 }), "lint", "lint-1");
  });

  it.each(["W", ...NEW_KEYS])(
    "asks Claude why only when you do, once, with %s, and says what it answered",
    async (key) => {
      bindKeys({ "devops.why": key });
      let say = (_: BuildCause) => {};
      const explain = vi.fn(() => new Promise<BuildCause>((done) => (say = done)));
      await failed({ explain });
      expect(screen.getByRole("button", { name: /^Why did it fail/ }).textContent).toContain(keyText(key, false));
      expect(explain).not.toHaveBeenCalled();
      pressKey(key, document.body, { mac: false });
      pressKey(key, document.body, { mac: false });
      expect(explain).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 3127 }), "test", "test-2");
      expect(screen.getByText("Claude is reading the log…")).toBeTruthy();
      await act(async () => say({ title: "a test failed", why: "The price has a point, not a comma." }));
      expect(screen.getByText("The price has a point, not a comma.")).toBeTruthy();
    },
  );

  it("hands a session the run, its branch and the log it failed with", async () => {
    const { onFix } = await failed();
    pressKey("S", document.body);
    expect(onFix).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 3127, repository: "shop-web", branch: "main", commit: "7c1e09b4d2" }),
      expect.objectContaining({ name: "Run the unit tests", log: FAILED_LOG.log }),
      null,
    );
  });

  it("shows you the log but keeps Claude out where it may not read the code", async () => {
    const jobs = async (): Promise<RunDetails> => ({ ...FAILED_JOBS, claudeReads: false });
    const { bridge, onFix } = await failed({ jobs });
    expect(within(panel()).getByRole("region", { name: /^Log of/ })).toBeTruthy();
    expect(within(panel()).getByText(/Claude may not read this repository's code/)).toBeTruthy();
    pressKey("S", document.body);
    pressKey("W", document.body);
    expect(onFix).not.toHaveBeenCalled();
    expect(bridge.explain).not.toHaveBeenCalled();
  });

  it("opens over the list with ↵ and goes back with Esc", async () => {
    await failed();
    // The keyboard's ↵ on the row, which comes as a click.
    fireEvent.click(screen.getByRole("button", { name: /Show VAT on every line/ }));
    await settle();
    expect(screen.queryByRole("region", { name: /^Running now/ })).toBeNull();
    expect(screen.getByRole("region", { name: "Log of Run the unit tests" })).toBeTruthy();
    pressKey("Escape", document.body);
    expect(rows("Running now")).toHaveLength(3);
  });

  it("says that a run's jobs or its log couldn't be read", async () => {
    await failed({ log: () => Promise.reject(new Error("The log is gone")) });
    expect(within(panel()).getByText(/The log is gone/)).toBeTruthy();
    cleanup();
    await failed({ jobs: () => Promise.reject(new Error("no network")) });
    expect(within(panel()).getByText("Couldn't read its jobs: no network")).toBeTruthy();
  });

  it("follows a run on GitHub while Azure DevOps can't be read", async () => {
    const jobs = vi.fn<PipelinesBridge["jobs"]>(async () => FAILED_JOBS);
    const stale = { ...azure, ...fine, error: "The token ran out", signInRefused: true } as typeof azure;
    await show(bridgeOf({ jobs, runs: async () => ({ azure: stale, gitHub }) }));
    expect(jobs).toHaveBeenLastCalledWith(expect.objectContaining({ id: 812 }));
    const asked = jobs.mock.calls.length;
    await settle(15_000);
    expect(jobs.mock.calls.length).toBeGreaterThan(asked);
  });

  it("reads the jobs again with the next read when they couldn't be read, and not once they were", async () => {
    let down = true;
    const jobs = vi.fn(async () => (down ? Promise.reject(new Error("no network")) : FAILED_JOBS));
    await failed({ jobs });
    expect(within(panel()).getByText(/no network/)).toBeTruthy();
    down = false;
    fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
    await settle();
    expect(within(panel()).getByText("Jobs, 1 of 4 failed")).toBeTruthy();
    const asked = jobs.mock.calls.length;
    await settle(15_000);
    expect(jobs.mock.calls.length).toBe(asked);
  });

  it("goes back to where it failed when the run is tried again and the step you picked is gone", async () => {
    let renamed = false;
    const again = (id: string) => (renamed ? `${id}-again` : id);
    const jobs = async (): Promise<RunDetails> => ({
      ...FAILED_JOBS,
      jobs: FAILED_JOBS.jobs.map((j) => ({ ...j, id: again(j.id) })),
    });
    const items = () => {
      const finished = renamed ? new Date(NOW).toISOString() : null;
      return itemsOf(azure).map((r) => (r.id === 3127 && finished ? { ...r, finished } : r));
    };
    const { bridge } = await failed({
      jobs,
      runs: async () => ({ azure: { ...azure, items: items() } as typeof azure, gitHub }),
    });
    fireEvent.click(within(panel()).getByRole("button", { name: /^Install/ }));
    await settle();
    expect(bridge.log).toHaveBeenLastCalledWith(expect.anything(), "test", "test-1");
    renamed = true;
    await settle(15_000);
    expect(bridge.log).toHaveBeenLastCalledWith(expect.anything(), "test-again", "test-2");
  });

  it("stays on its page when it is no longer among the last runs, and opens no other by itself", async () => {
    let gone = false;
    const left = () => itemsOf(azure).filter((r) => !gone || r.id !== 3127);
    await failed({ runs: async () => ({ azure: { ...azure, items: left() } as typeof azure, gitHub }) });
    fireEvent.click(screen.getByRole("button", { name: /Show VAT on every line/ }));
    await settle();
    gone = true;
    await settle(15_000);
    expect(screen.getByRole("heading", { name: "Show VAT on every line" })).toBeTruthy();
    pressKey("Escape", document.body);
    await settle();
    fireEvent.focus(screen.getByRole("button", { name: "Nightly" }));
    await settle();
    expect(rows("Running now")).toHaveLength(3);
  });

  it("opens where it ran with O", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await failed();
    pressKey("O", document.body);
    expect(open).toHaveBeenCalledWith(expect.stringContaining("buildId=3127"), "_blank", "noopener");
  });
});

it("shows where a run failed on its page, also when it takes the place of one whose step you had picked", async () => {
  const bridge = bridgeOf();
  const runs = itemsOf(azure).filter((r) => r.state === "failed" || r.state === "passed");
  const [one, other] = runs;
  if (!one || !other) throw new Error("Two runs are needed");
  const page = (run: PipelineRun) => (
    <Pipelines
      {...{
        bridge,
        runs,
        reads: 1,
        root: { current: document.body },
        partly: false,
        place: null,
        now: NOW,
        room: true,
      }}
      {...{ onFix: vi.fn(), onAt: vi.fn(), onRest: vi.fn(), onError: vi.fn() }}
      at={{ picked: runKey(run), open: true, oldShown: false }}
    />
  );
  const { rerender } = render(page(one));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: /^Install/ }));
  await settle();
  expect(bridge.log).toHaveBeenLastCalledWith(one, "test", "test-1");
  // Azure DevOps gives the same step the same id in every run.
  rerender(page(other));
  await settle();
  expect(bridge.log).toHaveBeenLastCalledWith(other, "test", "test-2");
});

it("says a build's number once where its title is the pipeline's name", async () => {
  const nameless = (runs: BothRuns["azure"]): BothRuns["azure"] =>
    runs.state === "synced"
      ? { ...runs, items: runs.items.slice(0, 1).map((r) => ({ ...r, title: r.pipeline, number: "20261220.5" })) }
      : runs;
  await show(
    bridgeOf({ runs: async () => ({ azure: nameless(azure), gitHub: { ...gitHub, items: [] } as typeof gitHub }) }),
  );
  const [run] = itemsOf(azure);
  const said = screen.getAllByRole("listitem").find((li) => li.textContent?.includes("20261220.5"))?.textContent;
  expect(said?.split(run?.pipeline ?? "")).toHaveLength(2);
  expect(panel().textContent).toContain("20261220.5");
});

it("confirms re-run of a failed run, cancel of an active run, and manual pipeline trigger with inputs", async () => {
  const rerun = vi.fn<PipelinesBridge["rerun"]>(async () => {});
  const cancel = vi.fn<PipelinesBridge["cancel"]>(async () => {});
  const trigger = vi.fn<PipelinesBridge["trigger"]>(async () => {});
  const definitions = vi.fn<PipelinesBridge["definitions"]>(async () => [
    {
      organization: "harbor/web",
      project: "web",
      repository: "web",
      pipelineId: 9,
      name: "Deploy",
      defaultBranch: "main",
      inputs: [
        { name: "environment", type: "choice", required: true, default: "staging", options: ["staging", "production"] },
        { name: "dry_run", type: "boolean", default: "false" },
      ],
    },
  ]);
  const bridge = bridgeOf({ rerun, cancel, definitions, trigger });
  await show(bridge);

  // Active run is picked first (Running now group) -> Cancel run…
  fireEvent.click(within(panel()).getByRole("button", { name: /^Cancel run…/ }));
  const cancelDialog = screen.getByRole("dialog", { name: /^Cancel / });
  fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel run" }));
  await settle();
  expect(cancel).toHaveBeenCalledOnce();

  // Pick a failed run -> Re-run…
  const failedRun = itemsOf(azure).find((r) => r.state === "failed");
  expect(failedRun).toBeDefined();
  const failedBtn = screen.getAllByRole("button").find((b) => b.textContent?.includes(failedRun?.title ?? ""));
  expect(failedBtn).toBeDefined();
  if (failedBtn) fireEvent.focus(failedBtn);
  await settle();
  fireEvent.click(within(panel()).getByRole("button", { name: /^Re-run…/ }));
  const rerunDialog = screen.getByRole("dialog", { name: /^Re-run / });
  fireEvent.click(within(rerunDialog).getByLabelText("Re-run all jobs"));
  fireEvent.click(within(rerunDialog).getByRole("button", { name: "Re-run" }));
  await settle();
  expect(rerun).toHaveBeenCalledWith(failedRun, false);

  // Manual trigger via Run pipeline… beside list head
  fireEvent.click(screen.getByRole("button", { name: /^Run pipeline…/ }));
  await settle();
  const triggerDialog = screen.getByRole("dialog", { name: "Run a pipeline" });
  fireEvent.change(within(triggerDialog).getByLabelText("Branch"), { target: { value: "release/1.0" } });
  fireEvent.change(within(triggerDialog).getByLabelText("environment *"), { target: { value: "production" } });
  fireEvent.click(within(triggerDialog).getByRole("button", { name: "Run pipeline" }));
  await settle();
  expect(trigger).toHaveBeenCalledWith({
    organization: "harbor/web",
    project: "web",
    pipelineId: 9,
    branch: "release/1.0",
    inputs: { environment: "production", dry_run: "false" },
  });
});
