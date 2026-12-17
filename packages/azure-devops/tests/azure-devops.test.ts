import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Crypt, signInFile } from "../src/account.js";
import { AzureDevOps } from "../src/azure-devops.js";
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

function devOps() {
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
    fetch: devOpsFetch,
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
