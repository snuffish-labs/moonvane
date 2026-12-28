import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { GroupedPull } from "../../src/inbox/inbox.js";
import type { FirstRead, Pull } from "../../src/protocol.js";
import type { Parts } from "../../src/reads/big-read.js";
import type { Progress } from "../../src/reads/code-reads.js";
import { FirstReads } from "../../src/reads/first-reads.js";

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
  conflicts: false,
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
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
  walk: null,
});

/** A sync that lists the pull requests while Azure DevOps hasn't sent where !3 is. */
const noHead = (reads: FirstReads) => reads.want([pull(1), pull(2), pull(3, { head: null })], []);

/**
 * A read that ends when the test says so, and the pull requests it was asked for, in order. Pass `changed` to
 * `FirstReads`, so `end` can wait until the read it ends is kept on disk (or failed) and the next one has started.
 */
function reader() {
  const asked: Pull[] = [];
  const ends: Array<(fail?: string) => void> = [];
  let handled: (() => void) | undefined;
  const read = (p: Pull) =>
    new Promise<FirstRead>((resolve, reject) => {
      asked.push(p);
      ends.push((fail) => (fail ? reject(new Error(fail)) : resolve(readOf(p))));
    });
  return {
    asked,
    read,
    // The first change after a read ends is FirstReads saying it has kept it, or failed it.
    changed: () => {
      const done = handled;
      handled = undefined;
      done?.();
    },
    end: (fail?: string) =>
      new Promise<void>((resolve) => {
        const end = ends.shift();
        if (!end) throw new Error("No read is running");
        handled = resolve;
        end(fail);
      }),
  };
}

const file = () => join(mkdtempSync(join(tmpdir(), "first-reads-")), "first-reads.json");

describe("Claude's first reads", () => {
  it("reads only what waits on you, one at a time, and says where each one is", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const updated = pull(1, { group: "updated" });
    const waiting = pull(2);
    reads.want(
      [waiting, pull(3, { group: "reviewed" }), pull(4, { group: "yours" }), pull(5, { head: null }), updated],
      [],
    );
    expect(r.asked.map((p) => p.id)).toEqual([1]);
    expect(reads.stateOf(updated)).toEqual({ state: "reading" });
    expect(reads.stateOf(waiting)).toEqual({ state: "queued" });
    expect(reads.stateOf(pull(3, { group: "reviewed" }))).toBeNull();

    await r.end();
    expect(reads.stateOf(updated)).toEqual({ state: "read", read: readOf(updated) });
    expect(r.asked.map((p) => p.id)).toEqual([1, 2]);
  });

  it("reads in the order of the list: a push since your review, the oldest, your team's, drafts and then updates", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const on = (day: number) => ({ created: `2026-12-${day}T09:00:00Z` });
    // As Azure DevOps sends them: the newest first.
    reads.want(
      [
        pull(9, { ...on(19), group: "updated" }),
        pull(8, on(18)),
        pull(7, on(17)),
        pull(6, on(16)),
        pull(5, on(16)),
        pull(4, { ...on(14), group: "updated", askedAs: "team" }),
        pull(3, { ...on(13), askedAs: "team" }),
        pull(2, { ...on(12), draft: true }),
        pull(1, { ...on(11), source: "renovate/react" }),
      ],
      [],
    );
    for (let i = 0; i < 8; i++) await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([9, 5, 6, 7, 8, 3, 4, 2, 1]);
  });

  it("reads a teammate's pull request you open next, also when a sync comes first, and only for that push", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const all = [pull(1), pull(2), pull(3), pull(4)];
    reads.want(all, []);
    reads.opened(pull(3));
    reads.opened(pull(4));
    reads.want(all, []);
    await r.end();
    await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 3]);
    await r.end();
    await r.end();

    const pushed = [pull(1, { head: "c2" }), pull(2, { head: "c2" }), pull(4, { head: "c2" })];
    reads.want(pushed, []);
    await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 3, 2, 1, 2]);
  });

  it("starts no read for a teammate's pull request you open that no sync would read", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const reviewed = pull(2, { group: "reviewed" });
    reads.want([pull(1), reviewed], []);
    reads.opened(reviewed);
    expect(reads.stateOf(reviewed)).toBeNull();
    await r.end();
    reads.want([pull(1), pull(2, { group: "reviewed", head: "c2" })], []);
    expect(r.asked.map((p) => p.id)).toEqual([1]);
  });

  it("keeps the place of one you opened when your own review asks again at a push", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const yours = pull(4, { group: "yours" });
    reads.want([yours], []);
    reads.ask(yours);
    await r.end();
    reads.want([pull(1), pull(2), pull(3), yours], []);
    reads.opened(pull(3));
    const pushed = pull(4, { group: "yours", head: "c2" });
    reads.want([pull(1), pull(2), pull(3), pushed], []);
    reads.ask(pushed);
    await r.end();
    await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([4, 1, 3, 4]);
  });

  it("keeps the place of one you opened through a sync that can't tell where it is", async () => {
    for (const missed of [(reads: FirstReads) => reads.want([], ["shop"]), noHead]) {
      const r = reader();
      const reads = new FirstReads(file(), r.read, r.changed);
      const all = [pull(1), pull(2), pull(3)];
      reads.want(all, []);
      reads.opened(pull(3));
      missed(reads);
      reads.want(all, []);
      await r.end();
      expect(r.asked.map((p) => p.id)).toEqual([1, 3]);
    }
  });

  it("keeps a read per push across restarts, and reads again after a new push", async () => {
    const at = file();
    const r = reader();
    const first = new FirstReads(at, r.read, r.changed);
    first.want([pull(1)], []);
    await r.end();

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
    const reads = new FirstReads(file(), r.read, r.changed);
    reads.want([pull(1)], []);
    await r.end("Claude is not signed in");
    expect(reads.stateOf(pull(1))).toEqual({ state: "failed", error: "Claude is not signed in" });
    reads.want([pull(1)], []);
    expect(r.asked).toHaveLength(1);
  });

  it("forgets reads of closed pull requests, except in organizations that failed to sync", async () => {
    const at = file();
    const r = reader();
    const reads = new FirstReads(at, r.read, r.changed);
    reads.want([pull(1), pull(2, { organization: "ops" })], []);
    await r.end();
    await r.end();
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
    const reads = new FirstReads(at, r.read, () => {
      changes++;
      r.changed();
    });
    reads.want([pull(1), pull(2)], []);
    const before = changes;
    reads.stop();
    // The inbox hears that pull request 2 is no longer queued.
    expect(changes).toBe(before + 1);
    expect(reads.stateOf(pull(2))).toBeNull();
    await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([1]);
    expect(Object.keys(JSON.parse(readFileSync(at, "utf8")))).toEqual(["shop/r1/1"]);
  });

  it("reads your own pull request once you open its review, next, and again at each push until sign-out (issue 584)", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    const yours = pull(4, { group: "yours" });
    reads.want([pull(1), pull(2), yours], []);
    expect(reads.stateOf(yours)).toBeNull();
    reads.ask(yours);
    expect(reads.stateOf(yours)).toEqual({ state: "queued" });
    await r.end();
    // Ahead of pull request 2, which waited before you asked.
    expect(r.asked.map((p) => p.id)).toEqual([1, 4]);
    await r.end();
    expect(reads.stateOf(yours)).toEqual({ state: "read", read: readOf(yours) });
    // Asking again for a head already read reads nothing more.
    reads.ask(yours);
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2]);
    await r.end();

    const pushed = pull(4, { group: "yours", head: "c2" });
    reads.want([pushed], []);
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2, 4]);
    await r.end();
    reads.stop();
    reads.want([pull(4, { group: "yours", head: "c3" })], []);
    expect(r.asked.map((p) => p.id)).toEqual([1, 4, 2, 4]);
  });

  it("reads a pull request again only when its read failed, also after a sync", async () => {
    const r = reader();
    const reads = new FirstReads(file(), r.read, r.changed);
    // Reviewed by now, so no sync would read it on its own.
    const failed = pull(1, { group: "reviewed" });
    reads.want([pull(1), pull(2)], []);
    await r.end("It took too long");
    await r.end();
    reads.again(pull(2));
    expect(r.asked.map((p) => p.id)).toEqual([1, 2]);
    reads.want([failed, pull(2), pull(3)], []);
    reads.again(failed);
    expect(reads.stateOf(failed)).toEqual({ state: "queued" });
    reads.want([failed, pull(2), pull(3)], []);
    await r.end();
    expect(r.asked.map((p) => p.id)).toEqual([1, 2, 3, 1]);
  });

  it("doesn't keep a read that ends after its pull request may no longer be read", async () => {
    const at = file();
    const r = reader();
    const reads = new FirstReads(at, r.read, r.changed);
    reads.want([pull(1), pull(2)], []);
    // Pull request 1's repo is opted out while Claude reads it.
    reads.want([pull(2)], []);
    await r.end();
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

  it("reads kept before suggested comments, tags, chapters and the walkthrough as reads with none, keeps those of newer ones, and drops an older one's picture", async () => {
    const at = file();
    const signals = { minutes: 25, likelyBugs: 1, testsAdded: true };
    const chapters = [{ title: "The client", story: "Adds it.", note: "", paths: ["a.ts"], minutes: 5 }];
    const step = { title: "One", text: "It pays.", path: "a.ts", from: 1, to: 2, notes: [], remark: null };
    const walk = { lead: "Shops take cards.", steps: [step] };
    writeFileSync(
      at,
      JSON.stringify({
        "shop/r1/1": { head: "c1", read: { summary: "Old", order: [] } },
        "shop/r1/2": {
          head: "c1",
          read: { summary: "New", order: [], comments: [], signals, chapters, walk },
        },
        "shop/r1/3": { head: "c1", read: { summary: "Drawn", order: [], scene: "scope", props: [] } },
      }),
    );
    const reads = new FirstReads(at, reader().read, () => undefined);
    await reads.load();
    const none = { comments: [], signals: null, chapters: null, walk: null };
    expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: { summary: "Old", order: [], ...none } });
    expect(reads.stateOf({ ...pull(2), head: "c1" })).toEqual({
      state: "read",
      read: { summary: "New", order: [], comments: [], signals, chapters, walk },
    });
    expect(reads.stateOf(pull(3))).toEqual({ state: "read", read: { summary: "Drawn", order: [], ...none } });
  });

  it("says how far a big read has come, and where it is with the chapters a kept one missed", async () => {
    const chapter = (title: string) => ({ title, story: "", note: "", paths: [title], minutes: 1 });
    const comments = [{ path: "Api", line: 1, text: "Why?" }];
    const parts: Parts = {
      ...{ order: [], chapters: [chapter("Api"), chapter("Form")] },
      reads: [{ found: "", across: "", comments, seen: {} }, { error: "Late" }],
    };
    let end = (_: FirstRead) => undefined as void;
    let fail = (_: Error) => undefined as void;
    let progress: Progress | undefined;
    const read = (_: Pull, p: Progress) => {
      progress = p;
      return new Promise<FirstRead>((resolve, reject) => {
        end = resolve;
        fail = reject;
      });
    };
    const reads = new FirstReads(file(), read, () => undefined);
    reads.want([pull(1)], []);
    expect(reads.stateOf(pull(1))).toEqual({ state: "reading" });
    progress?.keep(parts, ["read", "reading"]);
    const so = { order: [], chapters: parts.chapters, comments, seen: {} };
    expect(reads.stateOf(pull(1))).toEqual({ state: "reading", so: { ...so, at: ["read", "reading"] } });
    // One that failed is named, with why, while the others are read.
    const missed = [{ chapter: 1, why: "Late" }];
    progress?.keep(parts, ["read", "missed"]);
    expect(reads.stateOf(pull(1))).toEqual({ state: "reading", so: { ...so, missed, at: ["read", "missed"] } });
    // What it has stays when the last ask fails, and when it is read again.
    fail(new Error("No network"));
    const failed = { state: "failed", error: "No network", so: { ...so, missed, at: ["read", "missed"] } };
    await vi.waitFor(() => expect(reads.stateOf(pull(1))).toEqual(failed));
    reads.again(pull(1));
    expect(reads.stateOf(pull(1))).toEqual({ state: "reading", so: { ...so, at: ["read", "in line"] } });
    const kept = { ...readOf(pull(1)), chapters: parts.chapters, comments, seen: {}, missed };
    end(kept);
    await vi.waitFor(() => expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: kept }));
    reads.again(pull(1));
    const { missed: _, ...whole } = kept;
    expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: whole, rest: ["read", "in line"] });
    progress?.keep(parts, ["read", "reading"]);
    expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: whole, rest: ["read", "reading"] });
    // A chapter read just now has its comments and what Claude saw at once.
    const more = [{ path: "Form", line: 2, text: "And here?" }];
    const seen = { Form: { changes: "all", file: "whole" } } as const;
    const done = {
      ...parts,
      reads: [parts.reads[0] ?? { error: "" }, { found: "", across: "", comments: more, seen }],
    };
    progress?.keep(done, ["read", "read"]);
    const now = { ...whole, comments: [...comments, ...more], seen };
    expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: now, rest: ["read", "read"] });
    // It keeps them when the last ask fails, and says that it was read alone.
    fail(new Error("No network"));
    const alone = [{ chapter: 1, why: "No network", alone: true }];
    await vi.waitFor(() => expect(reads.stateOf(pull(1))).toEqual({ state: "read", read: { ...now, missed: alone } }));
  });

  it("shows the new chapters when a kept read is split anew, as for another target branch", async () => {
    const chapter = (title: string) => ({ title, story: "", note: "", paths: [title], minutes: 1 });
    const parts = (...titles: string[]): Parts => ({
      ...{ order: [], chapters: titles.map(chapter) },
      reads: titles.map(() => ({ error: "Late" })),
    });
    let goes = 0;
    const read = async (p: Pull, progress: Progress) => {
      if (goes++ > 0) {
        progress.keep(parts("Form"), ["reading"]);
        return new Promise<FirstRead>(() => undefined);
      }
      progress.keep(parts("Api", "Form"), ["read", "missed"]);
      return { ...readOf(p), chapters: parts("Api", "Form").chapters, missed: [{ chapter: 1, why: "Late" }] };
    };
    const reads = new FirstReads(file(), read, () => undefined);
    reads.want([pull(1)], []);
    await vi.waitFor(() => expect(reads.stateOf(pull(1))?.state).toBe("read"));
    reads.again(pull(1));
    const { chapters } = parts("Form");
    const so = { order: [], chapters, comments: [], seen: {}, at: ["reading"] };
    await vi.waitFor(() => expect(reads.stateOf(pull(1))).toEqual({ state: "reading", so }));
  });

  it("keeps a big read that missed a chapter, and Read again asks for the rest, also after a restart", async () => {
    const at = file();
    const chapter = { title: "Api", story: "", note: "", paths: ["api.ts"], minutes: 1 };
    const parts: Parts = { order: [], chapters: [chapter], reads: [{ error: "Late" }] };
    const got: Parts = { ...parts, reads: [{ found: "It pays.", across: "", comments: [], seen: {} }] };
    const missed = [{ chapter: 0, why: "Late" }];
    const from: (Parts | null)[] = [];
    let fails = false;
    const read = async (p: Pull, progress: Progress) => {
      from.push(progress.from);
      if (fails) {
        progress.keep(got, ["read"]);
        throw new Error("No network");
      }
      progress.keep(parts, ["missed"]);
      return { ...readOf(p), chapters: [chapter], ...(from.length < 3 && { missed }) };
    };
    const settled = (reads: FirstReads, why: string | undefined) =>
      vi.waitFor(() => {
        const now = reads.stateOf(pull(1));
        expect(now?.state === "read" && [now.read.missed?.[0]?.why]).toEqual([why]);
      });
    const first = new FirstReads(at, read, () => undefined);
    first.want([pull(1)], []);
    await settled(first, "Late");
    // Another sync leaves it as it is.
    first.want([pull(1)], []);
    expect(from).toEqual([null]);

    const reads = new FirstReads(at, read, () => undefined);
    await vi.waitFor(async () => {
      await reads.load();
      expect(reads.stateOf(pull(1))?.state).toBe("read");
    });
    reads.want([pull(1)], []);
    fails = true;
    reads.again(pull(1));
    await settled(reads, "No network");
    fails = false;
    // What was read the second time is kept across another restart.
    const last = new FirstReads(at, read, () => undefined);
    await vi.waitFor(async () => {
      await last.load();
      await settled(last, "No network");
    });
    last.want([pull(1)], []);
    last.again(pull(1));
    await settled(last, undefined);
    expect(from).toEqual([null, parts, got]);
  });
});
