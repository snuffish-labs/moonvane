import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { PullPushes } from "../../src/pulls/pushes.js";
import { git, origin } from "../origin.js";

type Event = object;
const forced = (before: string | null, after: string, at: string) => ({
  __typename: "HeadRefForcePushedEvent",
  createdAt: at,
  actor: { login: "jonas", name: "Jonas Berg" },
  beforeCommit: before && { oid: before },
  afterCommit: { oid: after },
});
const reviewed = (by: string, commit: string, state = "COMMENTED") => ({
  __typename: "PullRequestReview",
  state,
  author: { login: by },
  commit: { oid: commit },
});

/** What MoonVane reads of the pull request while GitHub has `head`, its target at `base` and these events. */
function reading() {
  const now = { head: "", base: "", author: "mira", events: [] as Event[] };
  const get = (async () =>
    Response.json({
      data: {
        repository: {
          pullRequest: {
            headRefOid: now.head,
            baseRefOid: now.base,
            author: { login: now.author },
            timelineItems: { pageInfo: { hasNextPage: false }, nodes: now.events },
          },
        },
      },
    })) as unknown as typeof fetch;
  const pushes = new PullPushes(mkdtempSync(join(tmpdir(), "gh-clones-")), get);
  const pull = {
    organization: "harbor",
    project: "harbor",
    repository: "web",
    repositoryId: "501",
    id: 7,
    source: "pay",
    head: null,
    me: "sam-l",
  };
  return {
    now,
    list: () => pushes.list(pull, "made-up"),
    diff: async (range: { from: number; to: number } | null) => (await pushes.diff(pull, range, "made-up")).files,
  };
}

it("shows what a pull request from a fork changes, without what its target got since", async () => {
  const { base, push, land } = origin();
  const { now, diff } = reading();
  now.head = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.base = land({ "ship.ts": "two\n" });
  expect((await diff(null)).map((f) => [f.path, f.added, f.removed])).toEqual([["pay.ts", 1, 1]]);
});

it("says of none of your own pull request's pushes that you reviewed it, though you commented on a line (#2617)", async () => {
  const { base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  now.head = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.events = [reviewed("sam-l", now.head)];
  const marked = async () => (await list()).map((p) => p.reviewed === true);
  expect(await marked()).toEqual([true]);
  now.author = "sam-l";
  expect(await marked()).toEqual([false]);
});

it("reads a file too large for GitHub to give", async () => {
  const { base, push } = origin();
  const { now, diff } = reading();
  now.base = base;
  now.head = push(base, "Add the list", { "list.txt": "a line of the list\n".repeat(80_000) });
  expect((await diff(null)).map((f) => [f.path, f.added])).toEqual([["list.txt", 80_000]]);
});

it("lists the pushes its timeline tells of, each with its commits and files, and the one you reviewed", async () => {
  const { base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  const first = push(base, "Pay by card\n\nWhy.", { "pay.ts": "two\n" });
  const second = push(first, "Ship it", { "ship.ts": "two\n" });
  now.head = push(second, "Say so", { "say.ts": "one\n" });
  now.events = [reviewed("mira", first), reviewed("sam-l", second, "APPROVED"), reviewed("mira", second)];
  expect(
    (await list()).map((p) => [p.id, p.head, p.author, p.commits.map((c) => c.message), p.paths, p.reviewed]),
  ).toEqual([
    [1, first, "Jonas Berg", ["Pay by card"], ["pay.ts"], false],
    [2, second, "Jonas Berg", ["Ship it"], ["ship.ts"], true],
    [3, now.head, "Jonas Berg", ["Say so"], ["say.ts"], false],
  ]);
});

it("puts a push someone reviewed late where it was pushed", async () => {
  const { base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  const first = push(base, "Pay by card", { "pay.ts": "two\n" });
  const second = push(first, "Ship it", { "ship.ts": "two\n" });
  now.head = second;
  now.events = [reviewed("mira", second), reviewed("sam-l", first)];
  expect((await list()).map((p) => p.head)).toEqual([first, second]);
});

it("shows what is new since your review after a force push onto a target that moved", async () => {
  const { base, push, land } = origin();
  const { now, list, diff } = reading();
  const before = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.base = land({ "ship.ts": "two\n" });
  now.head = push(now.base, "Pay by card", { "pay.ts": "three\n" });
  now.events = [reviewed("sam-l", before, "CHANGES_REQUESTED"), forced(before, now.head, "2026-12-20T09:00:00Z")];
  const pushes = await list();
  expect(pushes.map((p) => [p.head, p.reviewed, p.paths])).toEqual([
    [before, true, ["pay.ts"]],
    [now.head, false, ["pay.ts"]],
  ]);
  // Only for a force push does GitHub say whose account pushed.
  expect(pushes.map((p) => p.authorId)).toEqual([undefined, "jonas"]);
  expect(pushes[1]?.created).toBe("2026-12-20T09:00:00Z");
  const since = await diff({ from: 1, to: 2 });
  // Not ship.ts, which came with the target.
  expect(since.map((f) => f.path)).toEqual(["pay.ts"]);
  expect(since[0]?.hunks[0]?.lines.map((l) => [l.kind, l.text])).toEqual([
    ["del", "two"],
    ["add", "three"],
  ]);
});

it("keeps the push your review was on after GitHub threw it away", async () => {
  const { dir, base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  const before = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.head = before;
  now.events = [reviewed("sam-l", before)];
  await list();
  now.head = push(base, "Pay by card", { "pay.ts": "three\n" });
  now.events = [...now.events, forced(null, now.head, "2026-12-20T09:00:00Z")];
  git(dir, "checkout", "--quiet", "main");
  git(dir, "reflog", "expire", "--expire=now", "--all");
  git(dir, "gc", "--quiet", "--prune=now");
  expect((await list()).map((p) => [p.head, p.reviewed])).toEqual([
    [before, true],
    [now.head, false],
  ]);
});

it("has no push you reviewed when neither GitHub nor MoonVane has it, and shows everything", async () => {
  const { base, push } = origin();
  const { now, list, diff } = reading();
  now.base = base;
  now.head = push(base, "Pay by card", { "pay.ts": "three\n" });
  now.events = [reviewed("sam-l", "d".repeat(40)), forced("d".repeat(40), now.head, "2026-12-20T09:00:00Z")];
  expect((await list()).map((p) => [p.head, p.reviewed])).toEqual([[now.head, false]]);
  expect((await diff(null)).map((f) => f.path)).toEqual(["pay.ts"]);
});

it("compares the pushes you were shown, also when another came since", async () => {
  const { base, push } = origin();
  const { now, list, diff } = reading();
  now.base = base;
  const first = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.head = push(first, "Ship it", { "ship.ts": "two\n" });
  now.events = [reviewed("sam-l", first)];
  await list();
  now.head = push(now.head, "Say so", { "say.ts": "one\n" });
  expect((await diff({ from: 1, to: 2 })).map((f) => f.path)).toEqual(["ship.ts"]);
});

it("keeps the number a push was shown with, also when someone then reviews one the timeline didn't tell of", async () => {
  const { base, push } = origin();
  const { now, list, diff } = reading();
  now.base = base;
  const first = push(base, "Pay by card", { "pay.ts": "two\n" });
  const between = push(first, "Ship it", { "ship.ts": "two\n" });
  const third = push(between, "Say so", { "say.ts": "one\n" });
  now.head = third;
  now.events = [reviewed("sam-l", first)];
  await list();
  now.events = [...now.events, reviewed("mira", between)];
  expect((await list()).map((p) => p.head)).toEqual([first, third]);
  now.head = push(third, "Say more", { "say.ts": "two\n" });
  expect((await list()).map((p) => [p.id, p.head])).toEqual([
    [1, first],
    [2, third],
    [3, now.head],
  ]);
  expect((await diff({ from: 1, to: 2 })).map((f) => f.path)).toEqual(["say.ts", "ship.ts"]);
});

it("has nothing new since your review when a force push went back to what you reviewed", async () => {
  const { base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  const first = push(base, "Pay by card", { "pay.ts": "two\n" });
  const other = push(base, "Pay by card", { "pay.ts": "three\n" });
  now.head = first;
  now.events = [
    reviewed("sam-l", first),
    forced(first, other, "2026-12-20T09:00:00Z"),
    forced(other, first, "2026-12-20T10:00:00Z"),
  ];
  expect((await list()).map((p) => [p.head, p.reviewed])).toEqual([
    [first, false],
    [other, false],
    [first, true],
  ]);
});

it("lists a push it was there for, which GitHub's timeline doesn't tell of", async () => {
  const { base, push } = origin();
  const { now, list } = reading();
  now.base = base;
  const first = push(base, "Pay by card", { "pay.ts": "two\n" });
  now.head = first;
  await list();
  const second = push(first, "Ship it", { "ship.ts": "two\n" });
  now.head = second;
  expect((await list()).map((p) => [p.id, p.head, p.paths])).toEqual([
    [1, first, ["pay.ts"]],
    [2, second, ["ship.ts"]],
  ]);
});
