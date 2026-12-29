import { expect, it } from "vitest";
import { placeOnGitHub } from "../../src/pulls/place.js";
import { git, origin } from "../origin.js";

const head = (commit: string) => ({ commit, by: { id: "jonas", name: "Jonas Berg" }, at: null });
const on = (path: string, line: number, at: string, extra: object = {}) => ({
  ...{ path, line, removed: false, text: `Said on ${path}`, head: at },
  ...extra,
});

/** Pull request 7 with a push that `more` follows, or replaces where it is `rewritten`. */
function pushedOn({ rewritten = false } = {}) {
  const { dir, base, push } = origin();
  const first = push(base, "Pay by card", { "pay.ts": "one\ntwo\nthree\n", "ship.ts": "one\ntwo\n" });
  const next = push(rewritten ? base : first, "Pay twice", {
    "pay.ts": "zero\none\nTWO\nthree\n",
    "ship.ts": "one\ntwo\n",
  });
  return { base, first, next, now: { repo: dir, base, heads: [head(first), head(next)] } };
}

it("puts a review on the commit you read, with its comments on their lines", async () => {
  const { base, first, now } = pushedOn();
  const at = await placeOnGitHub({ ...now, heads: [head(first)] }, { read: first, comments: [on("pay.ts", 2, first)] });
  expect(at).toMatchObject({ commit: first, placed: [{ path: "pay.ts", line: 2 }], quoted: [], newer: null });
  expect(base).not.toBe(first);
});

it("tells what was pushed while you reviewed, and keeps the review on the commit you read", async () => {
  const { first, next, now } = pushedOn();
  const comments = [on("pay.ts", 2, first), on("pay.ts", 3, first)];
  const at = await placeOnGitHub(now, { read: first, comments });
  expect(at).toMatchObject({ commit: first, placed: [{ line: 2 }, { line: 3 }], quoted: [] });
  expect(at.newer).toEqual({
    ...{ head: next, by: "Jonas Berg", commits: ["Pay twice"], range: { from: 1, to: 2 } },
    landings: [null, { path: "pay.ts", line: 4 }],
    quoted: [false, false],
  });
});

it("puts a review on the latest commit after a force push, and quotes what has no line there", async () => {
  const { first, next, now } = pushedOn({ rewritten: true });
  const comments = [on("pay.ts", 2, first), on("pay.ts", 3, first)];
  const at = await placeOnGitHub(now, { read: first, comments });
  expect(at).toMatchObject({
    commit: next,
    placed: [{ line: 4 }],
    quoted: [{ line: 2 }],
    newer: { quoted: [true, false] },
  });
});

it("moves a comment written on an earlier push to where its line is on the one you read", async () => {
  const { first, next, now } = pushedOn();
  const at = await placeOnGitHub(now, { read: next, comments: [on("pay.ts", 3, first), on("pay.ts", 2, first)] });
  expect(at).toMatchObject({ commit: next, placed: [{ line: 4 }], quoted: [{ line: 2 }] });
});

it("quotes the part of a line a comment is on, since GitHub marks only whole lines", async () => {
  const { first, now } = pushedOn();
  const part = { from: 1, to: 4 };
  const at = await placeOnGitHub({ ...now, heads: [head(first)] }, { comments: [on("pay.ts", 3, first, { part })] });
  expect(at.placed[0]?.text).toBe("> ```\n> hre\n> ```\n\nSaid on pay.ts");
});

it("quotes where a part of several lines starts and ends, in a fence its code can't end", async () => {
  const { push, base, dir } = origin();
  const now = push(base, "Add", { "say.md": "Run this:\n```sh\nnpm ci\nnpm test now\n" });
  const comment = on("say.md", 2, now, { end: 4, part: { from: 0, to: 8 } });
  const at = await placeOnGitHub({ repo: dir, base, heads: [head(now)] }, { read: now, comments: [comment] });
  expect(at.placed[0]).toMatchObject({ line: 2, end: 4 });
  expect(at.placed[0]?.text).toBe("> ````\n> ```sh\n> … npm test\n> ````\n\nSaid on say.md");
});

it("refuses a push GitHub doesn't list", async () => {
  const { now } = pushedOn();
  await expect(placeOnGitHub(now, { read: "d".repeat(40), comments: [] })).rejects.toThrow("doesn't list the push");
  expect(git(now.repo, "rev-parse", "--is-bare-repository")).toBe("false");
});

it("quotes a comment on a line GitHub doesn't show among the changes, so it doesn't refuse the rest", async () => {
  const { push, base, dir } = origin();
  const long = (at: number, text: string) => Array.from({ length: 40 }, (_, i) => (i + 1 === at ? text : `${i + 1}`));
  const was = push(base, "Long", { "pay.ts": long(0, "").join("\n") });
  const now = push(was, "Change line 20", { "pay.ts": long(20, "twenty").join("\n") });
  const listed = { repo: dir, base: was, heads: [head(now)] };
  const comments = [
    on("pay.ts", 20, now),
    on("pay.ts", 23, now),
    on("pay.ts", 24, now),
    on("pay.ts", 22, now, { end: 24 }),
  ];
  const at = await placeOnGitHub(listed, { read: now, comments });
  expect(at.placed.map((c) => c.line)).toEqual([20, 23]);
  expect(at.quoted.map((c) => c.line)).toEqual([24, 22]);
  expect(at.newer).toBeNull();
});

it("finds a removed line in a file with a new name", async () => {
  const { push, base, dir } = origin();
  const lines = ["one", "two", "three", "four", "five"].join("\n");
  const was = push(base, "Five lines", { "pay.ts": lines });
  git(dir, "mv", "pay.ts", "card.ts");
  const now = push(was, "Rename", {});
  git(dir, "checkout", "--quiet", "--detach", was);
  git(dir, "mv", "pay.ts", "card.ts");
  const renamed = push("HEAD", "Rename", { "card.ts": lines.replace("two\n", "") });
  expect(now).not.toBe(renamed);
  const comment = on("card.ts", 2, renamed, { removed: true, part: { from: 1, to: 3 } });
  const at = await placeOnGitHub(
    { repo: dir, base: was, heads: [head(renamed)] },
    { read: renamed, comments: [comment] },
  );
  expect(at.placed).toMatchObject([{ path: "card.ts", line: 2, text: "> ```\n> wo\n> ```\n\nSaid on card.ts" }]);
});

it("moves a comment on a removed line with a rebase, and quotes it when the new target changed the line", async () => {
  const { push, land, dir } = origin();
  const was = land({ "pay.ts": "one\ntwo\nthree\n" });
  const first = push(was, "Drop two", { "pay.ts": "one\nthree\n" });
  const moved = land({ "pay.ts": "zero\nzero\none\ntwo\nthree\n" });
  const next = push(moved, "Drop two", { "pay.ts": "zero\nzero\none\nthree\n" });
  const comments = [on("pay.ts", 2, first, { removed: true })];
  const heads = [head(first), head(next)];
  const at = await placeOnGitHub({ repo: dir, base: moved, heads }, { read: first, comments });
  expect(at).toMatchObject({ commit: next, placed: [{ line: 4, removed: true }], newer: { landings: [{ line: 4 }] } });
  const other = land({ "pay.ts": "zero\nzero\none\nTWO\nthree\n" });
  const last = push(other, "Drop two", { "pay.ts": "zero\nzero\none\nthree\n" });
  const gone = await placeOnGitHub(
    { repo: dir, base: other, heads: [head(first), head(last)] },
    { read: first, comments },
  );
  expect(gone).toMatchObject({ placed: [], quoted: [{ line: 2 }], newer: { landings: [null], quoted: [true] } });
});
