import { SignInRefused, Unreachable } from "@moonvane/azure-devops";
import { Offline } from "@moonvane/github";
import type { PipelineDefinition, RunsRead } from "@moonvane/pulls/protocol";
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
    rerunRun: vi.fn(async () => {}),
    cancelRun: vi.fn(async () => {}),
    pipelineDefinitions: vi.fn<() => Promise<PipelineDefinition[]>>(async () => []),
    triggerPipeline: vi.fn(async () => {}),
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

it("routes rerun, cancel, definitions, and trigger to the right host and validates inputs", async () => {
  const { ask, devOps, hub } = served(
    async () => null,
    async () => null,
  );
  const onGitHub = { organization: "example-labs/atlas", project: "atlas", id: 812 };
  const inAzure = { organization: "shop", project: "Payments", id: 3127 };
  await ask("pipelines:rerun", onGitHub, true);
  await ask("pipelines:cancel", inAzure);
  expect(hub.rerunRun).toHaveBeenCalledExactlyOnceWith(onGitHub, true);
  expect(devOps.cancelRun).toHaveBeenCalledExactlyOnceWith(inAzure);

  hub.pipelineDefinitions.mockResolvedValueOnce([
    {
      organization: "example-labs/atlas",
      project: "atlas",
      repository: "atlas",
      pipelineId: 9,
      name: "Deploy",
      defaultBranch: "main",
      inputs: [],
    },
  ]);
  devOps.pipelineDefinitions.mockResolvedValueOnce([
    {
      organization: "shop",
      project: "Payments",
      repository: "api",
      pipelineId: 3,
      name: "Build",
      defaultBranch: "main",
      inputs: [],
    },
  ]);
  const defs = await ask("pipelines:definitions");
  expect(defs).toHaveLength(2);

  await ask("pipelines:trigger", {
    organization: "example-labs/atlas",
    project: "atlas",
    pipelineId: 9,
    branch: "main",
    inputs: { env: "staging" },
  });
  expect(hub.triggerPipeline).toHaveBeenCalledExactlyOnceWith({
    organization: "example-labs/atlas",
    project: "atlas",
    pipelineId: 9,
    branch: "main",
    inputs: { env: "staging" },
  });
  await expect(
    ask("pipelines:trigger", { organization: "shop", project: "Payments", pipelineId: 0, branch: "main", inputs: {} }),
  ).rejects.toThrow("pipeline id");
  await expect(
    ask("pipelines:trigger", {
      organization: "shop",
      project: "Payments",
      pipelineId: 3,
      branch: "bad branch",
      inputs: {},
    }),
  ).rejects.toThrow("branch name");
  await expect(
    ask("pipelines:trigger", {
      organization: "shop",
      project: "Payments",
      pipelineId: 3,
      branch: "main",
      inputs: { a: 1 },
    }),
  ).rejects.toThrow("must be a string");
});

it("registers the expected read and action channels", () => {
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
    "pipelines:runs",
    "pipelines:trigger",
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
