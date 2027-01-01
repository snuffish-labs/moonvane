// @vitest-environment jsdom

import { type PipelineRun, type RunnablePipeline, runKey } from "@moonvane/pulls/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useCallback, useRef, useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkMain } from "../../../src/renderer/devops/ItemPanel.js";
import { Pipelines } from "../../../src/renderer/devops/pipelines/Pipelines.js";
import type { RunsAt } from "../../../src/renderer/devops/place.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns } from "../../../src/renderer/example/pipelines-data.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { PipelinesBridge } from "../../../src/shared/ipc.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import "../../helpers/setup-ui-sdk.js";
import { windowAt } from "../../helpers/setup-ui-sdk.js";

beforeAll(keepFocus);

const NOW = Date.parse("2026-12-20T12:00:00Z");
const { azure, gitHub } = pipelineRuns(NOW);
const ALL_RUNS: PipelineRun[] = [
  ...(azure.state === "synced" ? azure.items : []),
  ...(gitHub.state === "synced" ? gitHub.items : []),
];
const FAILED_RUN = ALL_RUNS.find((r) => r.state === "failed");
const RUNNING_RUN = ALL_RUNS.find((r) => r.state === "running");

const DEFS: RunnablePipeline[] = [
  {
    organization: "shop",
    project: "Payments",
    repository: "shop-web",
    id: 3,
    name: "web-ci",
    path: "\\CI",
    defaultBranch: "main",
  },
  {
    organization: "example-labs/atlas",
    project: "atlas",
    repository: "atlas",
    id: 9,
    name: "Release",
    path: ".github/workflows/release.yml",
    defaultBranch: "develop",
  },
];

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowAt(1440));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const bridgeOf = (over: Partial<PipelinesBridge> = {}): PipelinesBridge => ({
  runs: vi.fn(async () => ({ azure, gitHub })),
  jobs: vi.fn<PipelinesBridge["jobs"]>(async () => FAILED_JOBS),
  log: vi.fn<PipelinesBridge["log"]>(async () => FAILED_LOG),
  explain: vi.fn<PipelinesBridge["explain"]>(() => new Promise(() => {})),
  rerun: vi.fn<PipelinesBridge["rerun"]>(async () => undefined),
  cancel: vi.fn<PipelinesBridge["cancel"]>(async () => undefined),
  definitions: vi.fn<PipelinesBridge["definitions"]>(async () => DEFS),
  run: vi.fn<PipelinesBridge["run"]>(async () => ({ id: 99, url: null })),
  ...over,
});

const noop = () => {};

function Harness(props: {
  bridge: PipelinesBridge;
  initial?: PipelineRun;
  runs?: readonly PipelineRun[];
  onReadNow?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<RunsAt>({
    picked: props.initial ? runKey(props.initial) : null,
    open: false,
    oldShown: false,
  });
  const onAt = useCallback((change: Partial<RunsAt>) => setAt((was) => ({ ...was, ...change })), []);
  return (
    <div ref={root} tabIndex={-1}>
      <WorkMain name="Pipelines">
        <Pipelines
          bridge={props.bridge}
          runs={props.runs ?? ALL_RUNS}
          reads={1}
          root={root}
          partly={false}
          place={null}
          now={NOW}
          room
          at={at}
          onAt={onAt}
          onFix={noop}
          onRest={noop}
          onError={noop}
          onReadNow={props.onReadNow ?? noop}
        />
      </WorkMain>
    </div>
  );
}

describe("acting on pipelines (PA3)", () => {
  it("confirms and re-runs a failed run even when Claude may not read the repo, then refreshes", async () => {
    if (!FAILED_RUN) throw new Error("Expected a failed run in fixtures");
    const bridge = bridgeOf({ jobs: vi.fn(async () => ({ ...FAILED_JOBS, claudeReads: false })) });
    const onReadNow = vi.fn();
    render(<Harness bridge={bridge} initial={FAILED_RUN} onReadNow={onReadNow} />);

    fireEvent.click(screen.getByRole("button", { name: /Re-run failed/ }));
    const dialog = screen.getByRole("dialog", { name: "Re-run failed" });
    expect(dialog.textContent).toContain(FAILED_RUN.pipeline);
    expect(bridge.rerun).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: /Re-run failed/ }));
    await waitFor(() =>
      expect(bridge.rerun).toHaveBeenCalledExactlyOnceWith({
        organization: FAILED_RUN.organization,
        project: FAILED_RUN.project,
        id: FAILED_RUN.id,
      }),
    );
    expect(onReadNow).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows a visible alert when re-run fails instead of closing the sheet", async () => {
    if (!FAILED_RUN) throw new Error("Expected a failed run in fixtures");
    const bridge = bridgeOf({ rerun: vi.fn(async () => Promise.reject(new Error("Build queue is paused"))) });
    render(<Harness bridge={bridge} initial={FAILED_RUN} />);

    fireEvent.click(screen.getByRole("button", { name: /Re-run failed/ }));
    const dialog = screen.getByRole("dialog", { name: "Re-run failed" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Re-run failed/ }));
    await waitFor(() => expect(within(dialog).getByRole("alert").textContent).toContain("Build queue is paused"));
  });

  it("confirms and cancels a running pipeline, then refreshes", async () => {
    if (!RUNNING_RUN) throw new Error("Expected a running run in fixtures");
    const bridge = bridgeOf();
    const onReadNow = vi.fn();
    render(<Harness bridge={bridge} initial={RUNNING_RUN} onReadNow={onReadNow} />);

    fireEvent.click(screen.getByRole("button", { name: /Cancel run/ }));
    const dialog = screen.getByRole("dialog", { name: "Cancel run" });
    expect(bridge.cancel).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: /Cancel run/ }));
    await waitFor(() =>
      expect(bridge.cancel).toHaveBeenCalledExactlyOnceWith({
        organization: RUNNING_RUN.organization,
        project: RUNNING_RUN.project,
        id: RUNNING_RUN.id,
      }),
    );
    expect(onReadNow).toHaveBeenCalledOnce();
  });

  it("opens Re-run failed and Cancel run from row right-click menus", async () => {
    if (!FAILED_RUN || !RUNNING_RUN) throw new Error("Expected failed and running fixtures");
    const bridge = bridgeOf();
    render(<Harness bridge={bridge} initial={FAILED_RUN} />);

    const failedRow = screen.getByRole("button", { name: new RegExp(FAILED_RUN.title) });
    fireEvent.contextMenu(failedRow);
    fireEvent.click(screen.getByRole("menuitem", { name: /Re-run failed/ }));
    expect(screen.getByRole("dialog", { name: "Re-run failed" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const runningRow = screen.getByRole("button", { name: new RegExp(RUNNING_RUN.title) });
    fireEvent.contextMenu(runningRow);
    fireEvent.click(screen.getByRole("menuitem", { name: /Cancel run/ }));
    expect(screen.getByRole("dialog", { name: "Cancel run" })).toBeTruthy();
  });

  it("starts a manual pipeline run with selected pipeline, branch and optional inputs", async () => {
    const bridge = bridgeOf();
    const onReadNow = vi.fn();
    render(<Harness bridge={bridge} onReadNow={onReadNow} />);

    fireEvent.click(screen.getByRole("button", { name: /Run pipeline…/ }));
    const dialog = screen.getByRole("dialog", { name: "Run pipeline" });
    const select = (await within(dialog).findByLabelText("Pipeline")) as HTMLSelectElement;
    const branch = within(dialog).getByLabelText("Branch") as HTMLInputElement;
    expect(branch.value).toBe("main");

    fireEvent.change(select, { target: { value: "example-labs/atlas/atlas/9" } });
    expect(branch.value).toBe("develop");
    fireEvent.change(branch, { target: { value: "release/2" } });

    fireEvent.click(within(dialog).getByRole("button", { name: "Add input" }));
    fireEvent.change(within(dialog).getByLabelText("Input name"), { target: { value: "env" } });
    fireEvent.change(within(dialog).getByLabelText("Input value"), { target: { value: "staging" } });

    fireEvent.click(within(dialog).getByRole("button", { name: /Run pipeline/ }));
    await waitFor(() =>
      expect(bridge.run).toHaveBeenCalledExactlyOnceWith({
        organization: "example-labs/atlas",
        project: "atlas",
        pipelineId: 9,
        branch: "release/2",
        inputs: { env: "staging" },
      }),
    );
    expect(onReadNow).toHaveBeenCalledOnce();
  });

  it("rebinds pipelines.rerun, pipelines.cancel and pipelines.run shortcuts", async () => {
    if (!FAILED_RUN || !RUNNING_RUN) throw new Error("Expected failed and running fixtures");
    const isMac = navigator.userAgent.includes("Macintosh");
    const [rerunKey, runKeyNew] = NEW_KEYS;
    const cancelKey = "^";
    bindKeys({
      "pipelines.rerun": rerunKey,
      "pipelines.cancel": cancelKey,
      "pipelines.run": runKeyNew,
    });
    const bridge = bridgeOf();
    const { rerender } = render(<Harness bridge={bridge} initial={FAILED_RUN} />);

    expect(screen.getByRole("button", { name: /Re-run failed/ }).textContent).toContain(keyText(rerunKey, isMac));
    expect(screen.getByRole("button", { name: /Run pipeline…/ }).textContent).toContain(keyText(runKeyNew, isMac));

    pressKey(rerunKey, document.body, { mac: isMac });
    expect(screen.getByRole("dialog", { name: "Re-run failed" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    pressKey(runKeyNew, document.body, { mac: isMac });
    expect(await screen.findByRole("dialog", { name: "Run pipeline" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    rerender(<Harness key="running" bridge={bridge} initial={RUNNING_RUN} />);
    expect(screen.getByRole("button", { name: /Cancel run/ }).textContent).toContain(keyText(cancelKey, isMac));
    pressKey(cancelKey, document.body, { mac: isMac });
    expect(screen.getByRole("dialog", { name: "Cancel run" })).toBeTruthy();
  });
});
