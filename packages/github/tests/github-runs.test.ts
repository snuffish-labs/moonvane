import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostProcess } from "@moonvane/core/host-ask";
import { expect, it, vi } from "vitest";
import { GitHub } from "../src/github.js";
import type { SyncChild } from "../src/sync-child.js";

const KEY = { organization: "harbor/web", project: "web", id: 7 };

/** Stands in for Claude's read-only host, which a test answers for. */
class FakeHost extends EventEmitter {
  sent: unknown[] = [];
  postMessage(msg: unknown) {
    this.sent.push(msg);
  }
  kill() {
    return true;
  }
}

function started(get: typeof fetch, onChange: () => void = () => undefined) {
  const hosts: FakeHost[] = [];
  const reading = { readCode: true, readDiscussions: true, neverRead: {} as Record<string, string> };
  const settings = { gitHub: true, tracked: { "501": "harbor/web" } as Record<string, string> };
  const hub = new GitHub({
    ...{ profile: mkdtempSync(join(tmpdir(), "kd-runs-")), settings: () => settings, token: async () => "made-up" },
    forkSync: () =>
      Object.assign(new EventEmitter(), { postMessage: () => undefined, kill: () => true }) as unknown as SyncChild,
    forkHost: () => {
      const host = new FakeHost();
      hosts.push(host);
      return host as unknown as HostProcess;
    },
    ...{ readSettings: () => reading, reviewFolders: () => [] },
    ...{ onComments: () => undefined, onMergeFailed: () => undefined, onChange },
    ...{ fetch: get, log: { info: () => undefined, warn: () => undefined, error: () => "" } },
  });
  hub.follow();
  return { hub, settings, hosts, reading };
}

it("reads the runs only while MoonVane uses GitHub", async () => {
  const asked: string[] = [];
  const { hub, settings } = started((async (url: string) => {
    asked.push(url);
    return Response.json(url.includes("/actions/") ? { workflow_runs: [] } : { default_branch: "main" });
  }) as unknown as typeof fetch);
  expect(await hub.runs()).toMatchObject({ runs: [], missing: [] });
  expect(hub.lastRuns()).toMatchObject({ runs: [] });
  settings.gitHub = false;
  hub.follow();
  // Before anything asks for the runs again: the next sign-in may be someone else's.
  expect(hub.lastRuns()).toBeNull();
  asked.length = 0;
  expect(await hub.runs()).toBeNull();
  expect(asked).toEqual([]);
  expect(hub.lastRuns()).toBeNull();
});

it("opens no run of a repository you don't track, whatever the window asks for", async () => {
  const asked: string[] = [];
  const { hub } = started((async (url: string) => {
    asked.push(url);
    return Response.json({ jobs: [] });
  }) as unknown as typeof fetch);
  expect(await hub.jobs(KEY)).toEqual({ jobs: [], claudeReads: true });
  asked.length = 0;
  const other = { ...KEY, organization: "harbor/secret" };
  await expect(hub.jobs(other)).rejects.toThrow("doesn't follow that repository");
  await expect(hub.runLog(other, "61", null)).rejects.toThrow("doesn't follow that repository");
  expect(asked).toEqual([]);
});

it("has Claude say why a step failed once, only when you ask, and never where it may not read", async () => {
  const step = { number: 1, name: "test", status: "completed", conclusion: "failure" };
  const times = { started_at: "2026-12-20T09:00:00Z", completed_at: "2026-12-20T09:04:30Z" };
  const job = { id: 61, name: "test", status: "completed", conclusion: "failure", ...times };
  const { hub, hosts, reading } = started((async (url: string) =>
    url.endsWith("/logs")
      ? new Response("2026-12-20T09:01:00.1Z ##[error]1 of 212 tests failed")
      : Response.json({ ...job, steps: [{ ...step, ...times }], jobs: [] })) as unknown as typeof fetch);
  await hub.runLog(KEY, "61", "1");
  expect(hosts).toHaveLength(0);
  const cause = { title: "a test failed", why: "One of 212 tests failed." };
  const asked = [hub.explainRun(KEY, "61", "1"), hub.explainRun(KEY, "61", "1")];
  await vi.waitFor(() => expect(hosts).toHaveLength(1));
  expect(JSON.stringify(hosts[0]?.sent)).toContain("1 of 212 tests failed");
  hosts[0]?.emit("message", { type: "done", result: "", structuredOutput: cause });
  expect(await Promise.all(asked)).toEqual([cause, cause]);
  expect(await hub.explainRun(KEY, "61", "1")).toEqual(cause);
  expect(hosts).toHaveLength(1);
  reading.neverRead = { "harbor/501": "web" };
  expect(await hub.jobs(KEY).then((d) => d.claudeReads)).toBe(false);
  await expect(hub.explainRun(KEY, "61", null)).rejects.toThrow();
  expect(hosts).toHaveLength(1);
});

it("puts no run in Needs you, though somebody else's failed on main", async () => {
  const failed = {
    ...{ id: 7, name: "CI", display_title: "Turn the map", run_number: 7, workflow_id: 1, run_attempt: 1 },
    ...{ status: "completed", conclusion: "failure", event: "push", head_branch: "main", head_sha: "c".repeat(40) },
    ...{ created_at: "2026-12-20T09:00:00Z", run_started_at: "2026-12-20T09:00:00Z" },
    ...{ updated_at: "2026-12-20T09:04:00Z", html_url: "https://github.com/harbor/web/actions/runs/7" },
    ...{ pull_requests: [], actor: { login: "tom-n" }, triggering_actor: { login: "tom-n" } },
    head_repository: { id: 501 },
  };
  const onChange = vi.fn();
  const { hub } = started(
    (async (url: string) => {
      if (url.includes("/actions/runs/7/")) return Response.json({ jobs: [], total_count: 0 });
      return Response.json(url.includes("/actions/") ? { workflow_runs: [failed] } : { default_branch: "main" });
    }) as unknown as typeof fetch,
    onChange,
  );
  const before = hub.state();
  onChange.mockClear();
  expect(await hub.runs()).toMatchObject({ runs: [{ state: "failed", by: "tom-n", onDefault: true }], missing: [] });
  expect(onChange).not.toHaveBeenCalled();
  // Settings can keep Claude out of a repository that only its runs are read of.
  const host = { host: "github", repository: "web" };
  expect(hub.runRepositories()).toEqual([{ ...host, organization: "harbor", project: "web", repositoryId: "501" }]);
  expect(hub.state()).toEqual(before);
});

it("re-runs, cancels, lists workflows and dispatches manual runs for tracked repositories", async () => {
  const calls: string[] = [];
  const { hub, settings } = started((async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url.replace("https://api.github.com", "")}`);
    if (url.endsWith("/repos/harbor/web")) return Response.json({ default_branch: "main" });
    if (url.includes("/actions/workflows?"))
      return Response.json({ workflows: [{ id: 9, name: "CI", path: ".github/workflows/ci.yml", state: "active" }] });
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch);
  await hub.rerunRun(KEY);
  await hub.cancelRun(KEY);
  expect(await hub.runnablePipelines()).toEqual([
    {
      organization: "harbor/web",
      project: "web",
      repository: "web",
      id: 9,
      name: "CI",
      path: ".github/workflows/ci.yml",
      defaultBranch: "main",
    },
  ]);
  expect(await hub.triggerRun({ organization: "harbor/web", project: "web", pipelineId: 9, branch: "main" })).toEqual({
    id: null,
    url: null,
  });
  expect(calls).toContain("POST /repos/harbor/web/actions/runs/7/rerun-failed-jobs");
  expect(calls).toContain("POST /repos/harbor/web/actions/runs/7/cancel");
  expect(calls).toContain("POST /repos/harbor/web/actions/workflows/9/dispatches");
  settings.gitHub = false;
  hub.follow();
  expect(await hub.runnablePipelines()).toEqual([]);
});
