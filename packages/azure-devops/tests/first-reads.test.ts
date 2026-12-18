import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FirstReads } from "../src/first-reads.js";
import type { GroupedPull } from "../src/inbox.js";
import type { FirstRead, Pull } from "../src/protocol.js";

const pull = (id: number, extra: Partial<GroupedPull> = {}): GroupedPull => ({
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
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  url: "https://dev.azure.com/shop/Payments/_git/web/pullrequest/1",
  group: "waiting",
  ...extra,
});
const readOf = (p: Pull): FirstRead => ({
  summary: `Read ${p.id} at ${p.head}`,
  order: [],
  comments: [],
  signals: null,
  chapters: null,
  scene: null,
  props: [],
});

/** A read that ends when the test says so, and the pull requests it was asked for, in order. */
function reader() {
  const asked: Pull[] = [];
  const ends: Array<(fail?: string) => void> = [];
  const read = (p: Pull) =>
    new Promise<FirstRead>((resolve, reject) => {
      asked.push(p);
      ends.push((fail) => (fail ? reject(new Error(fail)) : resolve(readOf(p))));
    });
  return { asked, read, end: (fail?: string) => ends.shift()?.(fail) };
}

const settle = () => new Promise((r) => setTimeout(r, 20));
const file = () => join(mkdtempSync(join(tmpdir(), "first-reads-")), "first-reads.json");

describe("Claude's first reads", () => {
  it("reads only what waits on you, one at a time, and says where each one is", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, () => undefined);
    const waiting = pull(1);
    const updated = pull(2, { group: "updated" });
    reads.want(
      [waiting, pull(3, { group: "reviewed" }), pull(4, { group: "yours" }), pull(5, { head: null }), updated],
      [],
    );
    expect(r.asked.map((p) => p.id)).toEqual([1]);
    expect(reads.stateOf(waiting)).toEqual({ state: "reading" });
    expect(reads.stateOf(updated)).toEqual({ state: "queued" });
    expect(reads.stateOf(pull(3, { group: "reviewed" }))).toBeNull();

    r.end();
    await settle();
    expect(reads.stateOf(waiting)).toEqual({ state: "read", read: readOf(waiting) });
    expect(r.asked.map((p) => p.id)).toEqual([1, 2]);
  });

  it("keeps a read per push across restarts, and reads again after a new push", async () => {
    const at = file();
    const r = reader();
    const first = new FirstReads(at, r.read, () => undefined);
    first.want([pull(1)], []);
    r.end();
    await settle();

    const again = reader();
    const later = new FirstReads(at, again.read, () => undefined);
    await later.load();
    later.want([pull(1)], []);
    expect(again.asked).toEqual([]);
    expect(later.stateOf(pull(1))).toEqual({ state: "read", read: readOf(pull(1)) });

    later.want([pull(1, { head: "c2" })], []);
    expect(again.asked.map((p) => p.head)).toEqual(["c2"]);
  });

  it("shows why a read failed and doesn't try that push again", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, () => undefined);
    reads.want([pull(1)], []);
    r.end("Claude is not signed in");
    await settle();
    expect(reads.stateOf(pull(1))).toEqual({ state: "failed", error: "Claude is not signed in" });
    reads.want([pull(1)], []);
    expect(r.asked).toHaveLength(1);
  });

  it("forgets reads of closed pull requests, except in organizations that failed to sync", async () => {
    const at = file();
    const r = reader();
    const reads = new FirstReads(at, r.read, () => undefined);
    reads.want([pull(1), pull(2, { organization: "ops" })], []);
    r.end();
    await settle();
    r.end();
    await settle();
    reads.want([], ["ops"]);
    expect(reads.stateOf(pull(1))).toBeNull();
    expect(reads.stateOf(pull(2, { organization: "ops" }))).toEqual({
      state: "read",
      read: readOf(pull(2, { organization: "ops" })),
    });
  });

  it("starts nothing new after sign-out, but keeps the read that was running", async () => {
    const at = file();
    const r = reader();
    let changes = 0;
    const reads = new FirstReads(at, r.read, () => changes++);
    reads.want([pull(1), pull(2)], []);
    const before = changes;
    reads.stop();
    // The inbox hears that pull request 2 is no longer queued.
    expect(changes).toBe(before + 1);
    expect(reads.stateOf(pull(2))).toBeNull();
    r.end();
    await settle();
    expect(r.asked.map((p) => p.id)).toEqual([1]);
    expect(Object.keys(JSON.parse(readFileSync(at, "utf8")))).toEqual(["shop/r1/1"]);
  });

  it("reads your own pull request once you open its review, next, and again at each push until sign-out (issue 584)", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, () => undefined);
    const yours = pull(4, { group: "yours" });
    reads.want([pull(1), pull(2), yours], []);
    expect(reads.stateOf(yours)).toBeNull();
    reads.ask(yours);
    expect(reads.stateOf(yours)).toEqual({ state: "queued" });
    // Each read starts once the one before is kept on disk, which can take a slow runner longer than `settle`.
    r.end();
    // Ahead of pull request 2, which waited before you asked.
    await vi.waitFor(() => expect(r.asked.map((p) => p.id)).toEqual([1, 4]));
    r.end();
    await vi.waitFor(() => expect(reads.stateOf(yours)).toEqual({ state: "read", read: readOf(yours) }));
    // Asking again for a head already read reads nothing more.
    reads.ask(yours);
    await vi.waitFor(() => expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2]));
    r.end();
    await settle();

    const pushed = pull(4, { group: "yours", head: "c2" });
    reads.want([pushed], []);
    await vi.waitFor(() => expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2, 4]));
    r.end();
    await settle();
    reads.stop();
    reads.want([pull(4, { group: "yours", head: "c3" })], []);
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2, 4]);
  });

  it("doesn't keep a read that ends after its pull request may no longer be read", async () => {
    const at = file();
    const r = reader();
    const reads = new FirstReads(at, r.read, () => undefined);
    reads.want([pull(1), pull(2)], []);
    // Pull request 1's repo is opted out while Claude reads it.
    reads.want([pull(2)], []);
    r.end();
    await settle();
    expect(reads.stateOf(pull(1))).toBeNull();
    expect(r.asked.map((p) => p.id)).toEqual([1, 2]);
  });

  it("quarantines truncated or wrong-shape JSON when loading first-reads.json and recovers cleanly", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const badShapes = [
        { summary: "s", order: [{ path: 1 }] },
        { summary: "s", order: [], comments: [{ path: "a", line: "3", text: "" }] },
        { summary: "s", order: [], chapters: [{ title: "One", paths: ["a"] }] },
      ].map((bad) => JSON.stringify({ "shop/r1/1": { head: "c1", read: bad } }));

      for (const raw of ['{"shop/r1/1":', "[]", ...badShapes]) {
        const at = file();
        writeFileSync(at, raw);
        const r = reader();
        const reads = new FirstReads(at, r.read, () => undefined);
        await reads.load();
        expect(existsSync(at)).toBe(false);
        expect(readFileSync(`${at}.corrupt`, "utf8")).toBe(raw);
        expect(reads.stateOf(pull(1))).toBeNull();
        reads.want([pull(1)], []);
        expect(r.asked.map((p) => p.id)).toEqual([1]);
      }
      expect(warn).toHaveBeenCalledTimes(5);
    } finally {
      warn.mockRestore();
    }
  });

  it("reads kept before suggested comments, tags, chapters and the picture as reads with none, and keeps those of newer ones", async () => {
    const at = file();
    const signals = { minutes: 25, likelyBugs: 1, testsAdded: true };
    const chapters = [{ title: "The client", story: "Adds it.", note: "", paths: ["a.ts"], minutes: 5 }];
    const props = [{ prop: "people", spot: "centre" }];
    writeFileSync(
      at,
      JSON.stringify({
        "shop/r1/1": { head: "c1", read: { summary: "Old", order: [] } },
        "shop/r1/2": {
          head: "c1",
          read: { summary: "New", order: [], comments: [], signals, chapters, scene: "scope", props },
        },
        "shop/r1/3": { head: "c1", read: { summary: "Odd", order: [], scene: "rewrite", props } },
      }),
    );
    const reads = new FirstReads(at, reader().read, () => undefined);
    await reads.load();
    const none = { comments: [], signals: null, chapters: null, scene: null, props: [] };
    expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: { summary: "Old", order: [], ...none } });
    expect(reads.stateOf({ ...pull(2), head: "c1" })).toEqual({
      state: "read",
      read: { summary: "New", order: [], comments: [], signals, chapters, scene: "scope", props },
    });
    expect(reads.stateOf(pull(3))).toEqual({ state: "read", read: { summary: "Odd", order: [], ...none } });
  });
});
