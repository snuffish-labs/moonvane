import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { GitHub } from "../src/github.js";
import type { SyncChild } from "../src/sync-child.js";

const KEY = { organization: "harbor/web", project: "web", id: 7 };

function started(get: typeof fetch) {
  const settings = { gitHub: true, tracked: { "501": "harbor/web" } as Record<string, string> };
  const hub = new GitHub({
    ...{ profile: mkdtempSync(join(tmpdir(), "kd-runs-")), settings: () => settings, token: async () => "made-up" },
    forkSync: () =>
      Object.assign(new EventEmitter(), { postMessage: () => undefined, kill: () => true }) as unknown as SyncChild,
    forkHost: () => {
      throw new Error("Claude isn't asked here");
    },
    ...{ readSettings: () => ({ readCode: true, readDiscussions: true, neverRead: {} }), reviewFolders: () => [] },
    ...{ onComments: () => undefined, onMergeFailed: () => undefined, onChange: () => undefined },
    ...{ fetch: get, log: { info: () => undefined, warn: () => undefined, error: () => "" } },
  });
  hub.follow();
  return { hub, settings };
}

it("reads the runs only while MoonVane uses GitHub", async () => {
  const asked: string[] = [];
  const { hub, settings } = started((async (url: string) => {
    asked.push(url);
    return Response.json(url.includes("/actions/") ? { workflow_runs: [] } : { default_branch: "main" });
  }) as unknown as typeof fetch);
  expect(await hub.runs()).toEqual({ runs: [], missing: [] });
  settings.gitHub = false;
  hub.follow();
  asked.length = 0;
  expect(await hub.runs()).toBeNull();
  expect(asked).toEqual([]);
});

it("opens no run of a repository you don't track, whatever the window asks for", async () => {
  const asked: string[] = [];
  const { hub } = started((async (url: string) => {
    asked.push(url);
    return Response.json({ jobs: [] });
  }) as unknown as typeof fetch);
  expect(await hub.jobs(KEY)).toEqual([]);
  asked.length = 0;
  const other = { ...KEY, organization: "harbor/secret" };
  await expect(hub.jobs(other)).rejects.toThrow("doesn't follow that repository");
  await expect(hub.runLog(other, "61", null)).rejects.toThrow("doesn't follow that repository");
  expect(asked).toEqual([]);
});
