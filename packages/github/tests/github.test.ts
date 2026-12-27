import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ViewedFiles } from "@moonvane/pulls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GitHub } from "../src/github.js";
import type { GitHubState } from "../src/protocol.js";
import { SYNC_EVERY, type SyncChild, type SyncRequest } from "../src/sync-child.js";
import { origin } from "./origin.js";

/** Stands in for the utilityProcess: records what main sends, and lets a test answer or end it. */
class FakeChild extends EventEmitter {
  sent: SyncRequest[] = [];
  killed = false;
  postMessage(msg: SyncRequest) {
    this.sent.push(msg);
  }
  kill() {
    this.killed = true;
    return true;
  }
}

const account = { id: 7, login: "sam-l", name: "Sam Lind" };
const read = (...repositories: string[]) => ({
  type: "read",
  account,
  tracked: ["501"],
  pulls: repositories.map((repositoryId) => ({ repositoryId })),
  missing: [],
});

function made(
  settings: { gitHub: boolean; tracked: Record<string, string> },
  token = async () => "made-up",
  profile = "/nowhere",
) {
  const children: FakeChild[] = [];
  const told: GitHubState[] = [];
  const asked = vi.fn(token);
  const fetched = vi.fn(async (url: string, _init?: RequestInit) =>
    Response.json(url.endsWith("/user") ? account : []),
  );
  const gitHub = new GitHub({
    profile,
    settings: () => settings,
    token: asked,
    forkSync: () => {
      const child = new FakeChild();
      children.push(child);
      return child as unknown as SyncChild;
    },
    fetch: fetched as unknown as typeof fetch,
    onChange: (state) => told.push(state),
    log: { info: () => undefined, warn: () => undefined, error: (_, err) => String(err) },
  });
  const child = () => children.at(-1) as FakeChild;
  const say = async (data: unknown) => {
    child().emit("message", data);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { gitHub, settings, children, child, say, told, asked, fetched };
}

const web = { "501": "harbor/web" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("asks GitHub nothing, and gh for no token, until you say it may use the sign-in", () => {
  const { gitHub, children, asked } = made({ gitHub: false, tracked: web });
  gitHub.follow();
  expect(gitHub.state()).toEqual({ state: "off" });
  expect(children).toEqual([]);
  expect(asked).not.toHaveBeenCalled();
});

it("reads the repositories you track, then again every few minutes with a token of its own", async () => {
  const { gitHub, child, say, asked, told } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  expect(told).toEqual([{ state: "on", read: null, error: null }]);
  await say({ type: "ready" });
  expect(child().sent).toEqual([{ token: "made-up", tracked: web }]);
  await say(read("501", "501"));
  expect(gitHub.state()).toMatchObject({ read: { account, pulls: { "501": 2 } }, error: null });
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
  expect(asked).toHaveBeenCalledTimes(2);
});

it("drops a repository you stop tracking at once, and reads one you add after the read on its way", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  settings.tracked = { ...web, "502": "harbor/api" };
  gitHub.follow();
  expect(child().sent).toHaveLength(1);
  await say(read("501"));
  expect(child().sent[1]?.tracked).toEqual({ ...web, "502": "harbor/api" });
  // What the read didn't cover has no count, so it isn't taken for nothing.
  expect(gitHub.state()).toMatchObject({ read: { pulls: { "501": 1 } } });
  settings.tracked = { "502": "harbor/api" };
  expect(gitHub.state()).toMatchObject({ read: { pulls: {} } });
});

it("forgets what it read when you stop using it, also what was still on its way", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  settings.gitHub = false;
  gitHub.follow();
  expect(child().killed).toBe(true);
  await say(read("501"));
  expect(gitHub.state()).toEqual({ state: "off" });
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(1);
});

it("keeps what it read when the next read fails, and says why", async () => {
  let signedIn = true;
  const { gitHub, child, say } = made({ gitHub: true, tracked: web }, async () => {
    if (signedIn) return "made-up";
    throw new Error("The GitHub CLI isn't signed in.");
  });
  gitHub.follow();
  await say({ type: "ready" });
  await say(read("501"));
  signedIn = false;
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(gitHub.state()).toMatchObject({
    read: { pulls: { "501": 1 } },
    error: "The GitHub CLI isn't signed in.",
  });
  signedIn = true;
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
});

it("waits as long as GitHub asks for, also when you tick another repository", async () => {
  const { gitHub, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say({ type: "failed", error: "Wait", until: Date.now() + 2 * SYNC_EVERY });
  gitHub.follow();
  await vi.advanceTimersByTimeAsync(2 * SYNC_EVERY - 1000);
  expect(child().sent).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(child().sent).toHaveLength(2);
});

it("asks GitHub nothing else while it waits, and waits when the answer to that says so", async () => {
  const { gitHub, say, child, asked, fetched } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say(read("501"));
  fetched.mockResolvedValueOnce(Response.json({}, { status: 429, headers: { "retry-after": "600" } }));
  await expect(gitHub.repositories()).rejects.toThrow("asks MoonVane to wait");
  const before = [asked.mock.calls.length, fetched.mock.calls.length];
  await expect(gitHub.account()).rejects.toThrow("asks MoonVane to wait");
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect([asked.mock.calls.length, fetched.mock.calls.length, child().sent.length]).toEqual([...before, 1]);
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(child().sent).toHaveLength(2);
  expect(await gitHub.account()).toEqual(account);
});

it("starts the process again when it dies or sends what can't be read", async () => {
  const { gitHub, children, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "news" });
  expect(child().killed).toBe(true);
  child().emit("exit", 1);
  expect(gitHub.state()).toMatchObject({ error: expect.stringContaining("exit code 1") });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(children).toHaveLength(2);
  await say({ type: "ready" });
  expect(child().sent).toHaveLength(1);
});

it("forgets how long to wait when you start to use GitHub anew, perhaps as someone else", async () => {
  const { gitHub, settings, child, say } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  await say({ type: "ready" });
  await say({ type: "failed", error: "Wait", until: Date.now() + 10 * SYNC_EVERY });
  settings.gitHub = false;
  gitHub.follow();
  settings.gitHub = true;
  gitHub.follow();
  await say({ type: "ready" });
  expect(child().sent).toHaveLength(1);
});

it("tries to start the process again when you do, after it couldn't", () => {
  const forkSync = vi.fn<() => SyncChild>(() => {
    throw new Error("The GitHub sync is not built");
  });
  const settings = { gitHub: true, tracked: web };
  const gitHub = new GitHub({
    ...{ profile: "/nowhere", log: { info: () => undefined, warn: () => undefined, error: String } },
    ...{ settings: () => settings, token: async () => "made-up", fetch, onChange: () => undefined },
    forkSync,
  });
  gitHub.follow();
  expect(gitHub.state()).toMatchObject({ error: "The GitHub sync is not built" });
  forkSync.mockReturnValue(new FakeChild() as unknown as SyncChild);
  gitHub.follow();
  expect(forkSync).toHaveBeenCalledTimes(2);
});

it("stops for good at quit", async () => {
  const { gitHub, children, child } = made({ gitHub: true, tracked: web });
  gitHub.follow();
  gitHub.stop();
  child().emit("exit", 0);
  await vi.advanceTimersByTimeAsync(SYNC_EVERY);
  expect(children).toHaveLength(1);
});

it("says who the CLI is signed in as and which repositories there are, each with a token of its own", async () => {
  const { gitHub, asked } = made({ gitHub: false, tracked: {} });
  expect(await gitHub.account()).toEqual(account);
  expect(await gitHub.repositories()).toEqual({ repositories: [], hidden: false });
  expect(asked).toHaveBeenCalledTimes(2);
});

describe("a pull request in the list", () => {
  const key = { organization: "harbor", repositoryId: "501", id: 7 };

  /** MoonVane with pull request 7 read, whose commits a repository standing in for GitHub's has. */
  async function reviewing() {
    vi.useRealTimers();
    const { base, push } = origin();
    const head = push(base, "Pay by card", { "pay.ts": "two\n" });
    const profile = mkdtempSync(join(tmpdir(), "gh-profile-"));
    const made7 = made({ gitHub: true, tracked: web }, undefined, profile);
    const { gitHub, child, fetched } = made7;
    await gitHub.load();
    fetched.mockImplementation(async (_url, init?: RequestInit) => {
      const list = String(init?.body).includes("reviewThreads(")
        ? [
            {
              path: "pay.ts",
              line: 1,
              comments: {
                nodes: [{ databaseId: 41, body: "Why?", createdAt: "", originalCommit: { oid: head } }],
              },
            },
          ]
        : [];
      return Response.json({
        data: {
          repository: {
            pullRequest: {
              headRefOid: head,
              baseRefOid: base,
              timelineItems: { nodes: [] },
              list: { nodes: list },
            },
          },
        },
      });
    });
    gitHub.follow();
    child().emit("message", { type: "ready" });
    const pull = { ...key, project: "harbor", repository: "web", source: "pay", head, me: "sam-l", group: "waiting" };
    child().emit("message", { type: "read", account, tracked: ["501"], pulls: [pull], missing: [] });
    const viewed = () => {
      const state = gitHub.state();
      return state.state === "on" ? state.read?.open[0]?.viewed : undefined;
    };
    return { ...made7, profile, head, viewed };
  }

  it("is only one it read", async () => {
    const { gitHub } = await reviewing();
    expect(gitHub.has(key)).toBe(true);
    expect(gitHub.has({ ...key, id: 8 })).toBe(false);
    await expect(gitHub.diff({ ...key, id: 8 }, null)).rejects.toThrow("isn't in the list any more");
  });

  it("has its files, their lines and its threads, on the push each was written on", async () => {
    const { gitHub, head } = await reviewing();
    const [file] = await gitHub.diff(key, null);
    expect(file).toMatchObject({ path: "pay.ts", added: 1, removed: 1 });
    const blob = file?.blob ?? "";
    expect(gitHub.hasBlob(blob)).toBe(true);
    expect(gitHub.hasBlob("made-up")).toBe(false);
    expect(await gitHub.lines(blob)).toEqual(["two"]);
    expect(await gitHub.iterations(key)).toMatchObject([{ id: 1, head }]);
    expect(await gitHub.threads(key)).toMatchObject([{ id: 41, path: "pay.ts", line: 1, iteration: 1 }]);
  });

  it("counts the files you viewed, also after the next launch", async () => {
    const { gitHub, viewed, profile } = await reviewing();
    const [file] = await gitHub.diff(key, null);
    await gitHub.markViewed(key, [{ path: "pay.ts", blob: file?.blob ?? null }], true);
    expect(viewed()).toEqual({ seen: 1, files: 1 });
    const kept = new ViewedFiles(join(profile, "github", "pull-viewed.json"));
    await kept.load();
    expect(kept.of(key)).toEqual(gitHub.viewedFiles(key));
  });
});
