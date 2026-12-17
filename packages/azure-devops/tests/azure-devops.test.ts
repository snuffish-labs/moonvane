import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Crypt, signInFile } from "../src/account.js";
import { AzureDevOps } from "../src/azure-devops.js";
import type { PullKey } from "../src/inbox.js";
import type { Inbox, Pull, SyncRequest } from "../src/protocol.js";
import type { SyncChild } from "../src/sync-child.js";

/** Stands in for the sync's utilityProcess: records what is asked, and lets a test answer or end it. */
class FakeChild extends EventEmitter {
  sent: SyncRequest[] = [];
  postMessage(msg: SyncRequest) {
    this.sent.push(msg);
  }
  kill() {
    return true;
  }
  reply(data: unknown) {
    this.emit("message", data);
  }
}

// Stands in for safeStorage: reversible, and never the plain text.
const crypt: Crypt = {
  isEncryptionAvailable: () => true,
  encryptString: (s) => Buffer.from([...s].reverse().join("")),
  decryptString: (b) => [...b.toString()].reverse().join(""),
};

const basic = (token: string) => `Basic ${Buffer.from(`:${token}`).toString("base64")}`;

/** Azure DevOps' profile and accounts, for the token "good" only; any other sign-in is refused. */
const devOpsFetch = (async (url: string | URL | Request, init?: RequestInit) => {
  if (new Headers(init?.headers).get("Authorization") !== basic("good")) return new Response("", { status: 401 });
  if (String(url).includes("/profiles/me")) {
    return Response.json({ id: "me", displayName: "Sam", emailAddress: "sam@shop.example", publicAlias: "sam" });
  }
  return Response.json({ value: [{ accountName: "shop" }] });
}) as typeof fetch;

const pull = (id: number): Pull => ({
  organization: "shop",
  me: "me",
  askedAs: "me",
  project: "Payments",
  projectId: "p1",
  repository: "web",
  repositoryId: "r1",
  id,
  title: `PR ${id}`,
  author: { id: "ana", name: "Ana" },
  created: "2026-12-16T09:00:00Z",
  draft: false,
  source: "feature",
  target: "main",
  head: "c1",
  reviewers: [{ id: "me", name: "Sam", vote: 0, required: true }],
  stats: { files: 1, added: 1, removed: 0 },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  url: `https://dev.azure.com/shop/Payments/_git/web/pullrequest/${id}`,
});

const running: AzureDevOps[] = [];
afterEach(() => {
  for (const d of running.splice(0)) d.stop();
});

function devOps(fetcher: typeof fetch = devOpsFetch) {
  const profile = mkdtempSync(join(tmpdir(), "kd-devops-"));
  const signIns = signInFile(join(profile, "devops.json"), crypt);
  const children: FakeChild[] = [];
  /** Each change: the inbox's state, and whether a sync's answer was just grouped into it. */
  const states: [Inbox["state"], boolean][] = [];
  const d = new AzureDevOps({
    profile,
    signIns,
    forkSync: () => {
      const c = new FakeChild();
      children.push(c);
      return c as unknown as SyncChild;
    },
    fetch: fetcher,
    log: { info: () => undefined, warn: () => undefined, error: (_context, err) => `${String(err)} (error id 1)` },
    firstRead: () => null,
  });
  d.onChange((inbox, wasSynced) => states.push([inbox.state, wasSynced]));
  running.push(d);
  /** The latest sync process, once it has been asked for a sync. */
  const asked = async () => {
    const child = children.at(-1) as FakeChild;
    child.reply({ type: "ready" });
    await vi.waitFor(() => expect(child.sent).toHaveLength(1));
    return child;
  };
  return { d, profile, signIns, states, asked };
}

const synced = (pulls: Pull[]) => ({ type: "synced", pulls, failures: [], trace: [] });

/** Your own pull request: you are its author, and Ana reviews it. */
const yourPull = (id: number): Pull => ({
  ...pull(id),
  author: { id: "me", name: "Sam" },
  askedAs: null,
  reviewers: [{ id: "ana", name: "Ana", vote: 0, required: true }],
});

const keyOf = (id: number): PullKey => ({ organization: "shop", repositoryId: "r1", id });

/** Signed in, with a sync's answer of `pulls` in the inbox. */
async function syncedWith(pulls: Pull[], fetcher?: typeof fetch) {
  const t = devOps(fetcher);
  await t.d.signIn({ kind: "token", token: "good" });
  const child = await t.asked();
  child.reply(synced(pulls));
  await vi.waitFor(() => expect(t.d.state().state).toBe("synced"));
  return { ...t, child };
}

/** The operations only your own pull request takes. */
const yoursOnly = (d: AzureDevOps, key: PullKey) => ({
  reply: () => d.reply(key, { thread: 1, text: "Done", resolve: false }),
  reReview: () => d.reReview(key, "Another look?"),
  fix: () => d.fix(key),
  fixState: () => d.fixState(key),
  push: () => d.push(key),
  bringIn: () => d.bringIn(key),
});

/** Every operation on one pull request, by its key. */
const operations = (d: AzureDevOps, key: PullKey) => ({
  diff: () => d.diff(key, null),
  threads: () => d.threads(key),
  iterations: () => d.iterations(key),
  post: () => d.post(key, { comments: [], settles: [], vote: "approve" }),
  ...yoursOnly(d, key),
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

describe("the Azure DevOps feature", () => {
  it("goes from signed out to syncing to synced", async () => {
    const { d, states, asked } = devOps();
    expect(d.state()).toEqual({ state: "signed-out" });
    await d.signIn({ kind: "token", token: "good" });
    const child = await asked();
    expect(child.sent[0]).toEqual({ type: "sync", auth: basic("good"), organizations: ["shop"] });
    child.reply(synced([pull(1)]));
    await vi.waitFor(() => expect(d.state().state).toBe("synced"));
    expect(states).toEqual([
      ["syncing", false],
      ["synced", true],
    ]);
    const inbox = d.state();
    expect(inbox.state === "synced" && inbox.pulls.map((p) => [p.id, p.group, p.firstRead])).toEqual([
      [1, "waiting", null],
    ]);
    expect(await d.account()).toMatchObject({ state: "signed-in", via: "token", sync: { pulls: 1, failures: [] } });
  });

  it("starts syncing at launch only with a kept sign-in", async () => {
    const none = devOps();
    await none.d.start();
    expect(none.d.state()).toEqual({ state: "signed-out" });
    const kept = devOps();
    await kept.signIns.write({ kind: "token", token: "good" });
    await kept.d.start();
    expect(kept.d.state()).toEqual({ state: "syncing" });
  });

  it("keeps the pull requests when a sync fails after a good one, and adds why", async () => {
    const { d, states, asked } = devOps();
    await d.signIn({ kind: "token", token: "good" });
    const child = await asked();
    child.reply(synced([pull(1)]));
    await vi.waitFor(() => expect(d.state().state).toBe("synced"));
    child.emit("exit", 1);
    const inbox = d.state();
    expect(inbox.state === "synced" && inbox.pulls.map((p) => p.id)).toEqual([1]);
    expect(inbox.state === "synced" && inbox.error).toMatch(/sync stopped \(exit code 1\)/);
    // A failure is no sync's answer: what follows a sync doesn't run for it.
    expect(states.at(-1)).toEqual(["synced", false]);
    expect(await d.account()).toMatchObject({ sync: { error: expect.stringMatching(/exit code 1/) } });
  });

  it("shows why a sync couldn't be grouped, with its error id", async () => {
    const { d, profile, states, asked } = devOps();
    writeFileSync(join(profile, "pull-reviews.json"), '"not votes"');
    await d.signIn({ kind: "token", token: "good" });
    const child = await asked();
    child.reply(synced([pull(1)]));
    await vi.waitFor(() => expect(d.state().state).toBe("failed"));
    expect(d.state()).toEqual({ state: "failed", error: expect.stringMatching(/is not an object \(error id 1\)$/) });
    expect(states.at(-1)).toEqual(["failed", true]);
  });

  it("stays signed out after a sign-out while a sync is being grouped", async () => {
    const { d, profile, states, asked } = devOps();
    await d.signIn({ kind: "token", token: "good" });
    const child = await asked();
    child.reply(synced([pull(1)]));
    await d.signOut();
    // The grouping ends once it has written what you voted on.
    await vi.waitFor(() => expect(existsSync(join(profile, "pull-reviews.json"))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(d.state()).toEqual({ state: "signed-out" });
    expect(states).toEqual([
      ["syncing", false],
      ["signed-out", false],
    ]);
    expect(await d.account()).toEqual({ state: "signed-out" });
  });

  it("doesn't keep a sign-in Azure DevOps refuses", async () => {
    const { d, signIns, states } = devOps();
    await signIns.write({ kind: "token", token: "good" });
    await expect(d.signIn({ kind: "token", token: "revoked" })).rejects.toThrow(/refused the sign-in/);
    expect(await signIns.read()).toEqual({ kind: "token", token: "good" });
    expect(states).toEqual([]);
  });
});

describe("operations on one pull request", () => {
  it("refuses a pull request that isn't in the inbox", async () => {
    const { d } = await syncedWith([yourPull(1)]);
    for (const [name, op] of Object.entries(operations(d, keyOf(2))))
      await expect(op(), name).rejects.toThrow("That pull request isn't in the inbox any more");
  });

  it("works only on your own pull request where only yours may be", async () => {
    const { d } = await syncedWith([pull(1)]);
    for (const [name, op] of Object.entries(yoursOnly(d, keyOf(1))))
      await expect(op(), name).rejects.toThrow("!1 isn't yours: only your own pull requests are worked on here");
  });

  it("refuses each one without a sign-in", async () => {
    const { d, signIns } = await syncedWith([yourPull(1)]);
    await signIns.clear();
    for (const [name, op] of Object.entries(operations(d, keyOf(1))))
      await expect(op(), name).rejects.toThrow("Klådler is not signed in to Azure DevOps");
  });

  it("says how much of a post went out when a later write fails, and syncs after it", async () => {
    let threads = 0;
    const failsSecond = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method !== "POST") return devOpsFetch(url, init);
      threads++;
      return threads === 1 ? Response.json({}) : new Response("", { status: 500, statusText: "Server Error" });
    }) as typeof fetch;
    const { d, child } = await syncedWith([pull(1)], failsSecond);
    const comment = { path: "a.ts", line: 1, removed: false, text: "Why?" };
    const outcome = await d.post(keyOf(1), { comments: [comment, comment], settles: [], vote: "approve" });
    expect(outcome).toEqual({
      posted: 1,
      settled: 0,
      error: expect.stringMatching(/1 of 2 comments and the vote weren't posted\. \(error id 1\)$/),
      unsure: false,
    });
    await vi.waitFor(() => expect(child.sent).toHaveLength(2));
  });

  it("replies and asks for re-review on your own pull request, and a failed reply has its error id", async () => {
    const sent: [string, unknown][] = [];
    const writes = (async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method !== "POST") return devOpsFetch(url, init);
      sent.push([new URL(String(url)).pathname, JSON.parse(String(init.body))]);
      return String(url).includes("/threads/9/")
        ? new Response("", { status: 403, statusText: "Forbidden" })
        : Response.json({});
    }) as typeof fetch;
    const { d } = await syncedWith([yourPull(1)], writes);
    await d.reply(keyOf(1), { thread: 7, text: "Done", resolve: false });
    await d.reReview(keyOf(1), "Another look?");
    const threads = "/shop/p1/_apis/git/repositories/r1/pullRequests/1/threads";
    expect(sent).toEqual([
      [`${threads}/7/comments`, { parentCommentId: 0, content: "Done", commentType: 1 }],
      [threads, { comments: [{ parentCommentId: 0, content: "@<ana> Another look?", commentType: 1 }], status: 1 }],
    ]);
    await expect(d.reply(keyOf(1), { thread: 9, text: "Done", resolve: false })).rejects.toThrow(
      /the reply wasn't posted\. \(error id 1\)$/,
    );
  });

  it("pushes a fix and syncs after it", async () => {
    const origin = mkdtempSync(join(tmpdir(), "kd-origin-"));
    git(origin, "init", "--quiet", "-b", "main");
    writeFileSync(join(origin, "a.txt"), "one\n");
    git(origin, "add", ".");
    git(origin, "commit", "--quiet", "-m", "first");
    git(origin, "branch", "feature");
    // The pull request's repository in Azure DevOps is the folder above.
    const config = join(mkdtempSync(join(tmpdir(), "kd-gitconfig-")), "config");
    writeFileSync(config, `[url "${origin}"]\n\tinsteadOf = https://dev.azure.com/shop/Payments/_git/web\n`);
    vi.stubEnv("GIT_CONFIG_GLOBAL", config);
    try {
      const { d, child } = await syncedWith([yourPull(1)]);
      const tree = await d.fix(keyOf(1));
      writeFileSync(join(tree, "a.txt"), "two\n");
      git(tree, "commit", "--quiet", "-am", "fix");
      await d.push(keyOf(1));
      expect(git(origin, "log", "-1", "--format=%s", "feature")).toBe("fix");
      await vi.waitFor(() => expect(child.sent).toHaveLength(2));
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
