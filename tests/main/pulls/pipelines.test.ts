import { SignInRefused, Unreachable } from "@moonvane/azure-devops";
import { Offline } from "@moonvane/github";
import type { RunsRead } from "@moonvane/pulls/protocol";
import { expect, it, vi } from "vitest";
import { servePipelines } from "../../../src/main/pulls/pipelines.js";
import { pipelineRuns } from "../../../src/renderer/example/pipelines-data.js";
import type { BothRuns } from "../../../src/shared/ipc.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const { azure } = pipelineRuns(NOW);
const readOf = (its: typeof azure, missing: string[] = []): RunsRead => ({
  at: "2026-12-20T11:59:54Z",
  runs: its.state === "synced" ? its.items : [],
  missing,
});

function served(
  onAzure: () => Promise<RunsRead | null>,
  onGitHub: () => Promise<RunsRead | null>,
  seen = () => Promise.resolve(),
) {
  const answers = new Map<string, (...args: unknown[]) => unknown>();
  const host = (runs: () => Promise<RunsRead | null>, last: RunsRead | null) => ({
    ...{ runs, lastRuns: () => last },
    jobs: vi.fn(async () => ({ jobs: [], claudeReads: true })),
    runLog: vi.fn(async () => ({ name: "Test", log: "", cut: false })),
    explainRun: vi.fn(async () => ({ title: "a test failed", why: "It did." })),
    rerunRun: vi.fn(async () => undefined),
    cancelRun: vi.fn(async () => undefined),
    runnablePipelines: vi.fn(async () => []),
    triggerRun: vi.fn(async () => ({ id: 42, url: "https://example.test/run/42" })),
  });
  const devOps = host(onAzure, readOf(azure));
  const hub = host(onGitHub, null);
  servePipelines({ handle: (channel, fn) => void answers.set(channel, fn), devOps, gitHub: hub, seen });
  const ask = async (channel: string, ...args: unknown[]) => answers.get(channel)?.(...args);
  return { devOps, hub, ask, runs: () => ask("pipelines:runs") as Promise<BothRuns> };
}

it("gives each place's runs, and says what was left out", async () => {
  const { runs } = served(
    async () => readOf(azure, ["You may not see the builds in Secret."]),
    async () => null,
  );
  const both = await runs();
  expect(both.gitHub).toEqual({ state: "signed-out" });
  expect(both.azure).toMatchObject({ state: "synced", at: "2026-12-20T11:59:54Z", error: null });
  expect(both.azure.state === "synced" && both.azure.failures).toEqual([
    { organization: "Azure DevOps", error: "You may not see the builds in Secret.", partial: true },
  ]);
});

it("keeps what was read last when a place can't be read, and says why", async () => {
  const no = (err: Error) => () => Promise.reject(err);
  const refused = await served(no(new SignInRefused()), no(new Offline())).runs();
  expect(refused.azure).toMatchObject({ state: "synced", signInRefused: true, offline: false });
  expect(refused.azure.state === "synced" && refused.azure.items).toHaveLength(4);
  expect(refused.gitHub).toMatchObject({ state: "failed", offline: true, signInRefused: false });
  const away = await served(no(new Unreachable()), async () => null).runs();
  expect(away.azure).toMatchObject({ state: "synced", offline: true });
});

it("asks the place a run is in, and only for what looks like a run", async () => {
  const { ask, devOps, hub } = served(
    async () => null,
    async () => null,
  );
  const onGitHub = { organization: "example-labs/atlas", project: "atlas", id: 812 };
  const inAzure = { organization: "shop", project: "Payments", id: 3127 };
  await ask("pipelines:jobs", { ...onGitHub, more: "than a key" });
  await ask("pipelines:log", inAzure, "0f-1a", null);
  await ask("pipelines:explain", onGitHub, "61", "2");
  expect(hub.jobs).toHaveBeenCalledExactlyOnceWith(onGitHub);
  expect(devOps.runLog).toHaveBeenCalledExactlyOnceWith(inAzure, "0f-1a", null);
  expect(hub.explainRun).toHaveBeenCalledExactlyOnceWith(onGitHub, "61", "2");
  expect(devOps.jobs).not.toHaveBeenCalled();
  await expect(ask("pipelines:jobs", { ...inAzure, id: "3127" })).rejects.toThrow("its number");
  await expect(ask("pipelines:log", onGitHub, "61/../../secrets", null)).rejects.toThrow("by their ids");
  await expect(ask("pipelines:explain", onGitHub, "61", "../2")).rejects.toThrow("by their ids");
});

it("routes rerun, cancel, definitions and manual run to the right place and validates inputs", async () => {
  const { ask, devOps, hub } = served(
    async () => null,
    async () => null,
  );
  const onGitHub = { organization: "example-labs/atlas", project: "atlas", id: 812 };
  const inAzure = { organization: "shop", project: "Payments", id: 3127 };
  await ask("pipelines:rerun", onGitHub);
  await ask("pipelines:cancel", inAzure);
  expect(hub.rerunRun).toHaveBeenCalledExactlyOnceWith(onGitHub);
  expect(devOps.cancelRun).toHaveBeenCalledExactlyOnceWith(inAzure);
  expect(devOps.rerunRun).not.toHaveBeenCalled();
  expect(hub.cancelRun).not.toHaveBeenCalled();

  await ask("pipelines:run", {
    organization: "shop",
    project: "Payments",
    pipelineId: 12,
    branch: "main",
    inputs: { env: "staging" },
  });
  expect(devOps.triggerRun).toHaveBeenCalledExactlyOnceWith({
    organization: "shop",
    project: "Payments",
    pipelineId: 12,
    branch: "main",
    inputs: { env: "staging" },
  });

  await ask("pipelines:run", {
    organization: "example-labs/atlas",
    project: "atlas",
    pipelineId: 9,
    branch: "release/1",
  });
  expect(hub.triggerRun).toHaveBeenCalledExactlyOnceWith({
    organization: "example-labs/atlas",
    project: "atlas",
    pipelineId: 9,
    branch: "release/1",
  });

  await expect(
    ask("pipelines:run", { organization: "shop", project: "Payments", pipelineId: 12, branch: " " }),
  ).rejects.toThrow("branch name");
  await expect(
    ask("pipelines:run", { organization: "shop", project: "Payments", pipelineId: 12, branch: "a..b" }),
  ).rejects.toThrow("branch name");
  await expect(
    ask("pipelines:run", {
      organization: "shop",
      project: "Payments",
      pipelineId: 12,
      branch: "main",
      inputs: { a: 1 },
    }),
  ).rejects.toThrow("text values");
});

it("registers the pipeline read and action channels", () => {
  const channels: string[] = [];
  const never = served(
    async () => null,
    async () => null,
  );
  servePipelines({
    handle: (channel) => channels.push(channel),
    devOps: never.devOps,
    gitHub: never.hub,
    seen: async () => {},
  });
  expect(channels.sort()).toEqual([
    "pipelines:cancel",
    "pipelines:definitions",
    "pipelines:explain",
    "pipelines:jobs",
    "pipelines:log",
    "pipelines:rerun",
    "pipelines:run",
    "pipelines:runs",
  ]);
});

it("asks no place while the window can't be seen, and both once it can", async () => {
  const onAzure = vi.fn(async () => readOf(azure));
  let show = () => {};
  const seen = () => new Promise<void>((resolve) => (show = resolve));
  const { runs } = served(onAzure, async () => null, seen);
  const both = runs();
  await new Promise((resolve) => setTimeout(resolve));
  expect(onAzure).not.toHaveBeenCalled();
  show();
  expect((await both).azure.state).toBe("synced");
  expect(onAzure).toHaveBeenCalledOnce();
});
