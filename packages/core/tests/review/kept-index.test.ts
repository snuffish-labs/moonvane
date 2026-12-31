import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { withKeptIndex } from "../../src/review/kept-index.js";
import { gitStatus } from "../../src/surfaces/git-feeds.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
  });

/** When the files and the index of `repo` were written: one second, some time ago. */
const THEN = 1_700_000_000;

/** A repository whose committed file and index are as old as each other, as a checkout leaves them. */
function repo(): { cwd: string; file: string; index: string } {
  const cwd = mkdtempSync(join(tmpdir(), "core-kept-index-"));
  const file = join(cwd, "a.txt");
  const index = join(cwd, ".git", "index");
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(file, "one\n");
  utimesSync(file, THEN, THEN);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-qm", "first");
  utimesSync(index, THEN, THEN);
  return { cwd, file, index };
}

/** The index a reader's git goes by; undefined when that is the folder's own. */
const indexFor = (cwd: string) => withKeptIndex(cwd, async (env) => env.GIT_INDEX_FILE);
const pathsIn = async (cwd: string) => (await gitStatus(cwd)).files.map((f) => f.path);

it("reads files as new as the index once, not at every status, and leaves the index alone", async () => {
  const { cwd, index } = repo();
  // Git passes a file through this each time it reads it to see whether it changed.
  const log = join(cwd, ".git", "read");
  writeFileSync(log, "");
  git(cwd, "config", "filter.noted.clean", `echo read >> "${log}"; cat`);
  writeFileSync(join(cwd, ".git", "info", "attributes"), "*.txt filter=noted\n");
  const before = { bytes: readFileSync(index), at: statSync(index).mtimeMs };

  for (let at = 0; at < 3; at++) expect(await pathsIn(cwd)).toEqual([]);

  expect(readFileSync(log, "utf8")).toBe("read\n");
  expect({ bytes: readFileSync(index), at: statSync(index).mtimeMs }).toEqual(before);
});

it("sees an edit of the same size made in the second the index was written", async () => {
  const { cwd, file } = repo();
  writeFileSync(file, "two\n");
  utimesSync(file, THEN, THEN);
  expect(await pathsIn(cwd)).toEqual(["a.txt"]);
});

it("sees each edit, and what was staged or committed, after the copy was made", async () => {
  const { cwd, file, index } = repo();
  expect(await pathsIn(cwd)).toEqual([]);
  writeFileSync(file, "two\n");
  expect(await pathsIn(cwd)).toEqual(["a.txt"]);
  git(cwd, "commit", "-qam", "second");
  // Some time ago, or the index itself would be read.
  utimesSync(index, THEN + 1, THEN + 1);
  expect(await pathsIn(cwd)).toEqual([]);
  git(cwd, "rm", "-q", "--cached", "a.txt");
  utimesSync(index, THEN + 2, THEN + 2);
  expect((await gitStatus(cwd)).files.map((f) => f.state).sort()).toEqual(["deleted", "untracked"]);
});

it("goes by the repository the folder is in now, when it becomes one of its own", async () => {
  const { cwd } = repo();
  const inside = mkdtempSync(join(cwd, "inside-"));
  await gitStatus(inside);
  git(inside, "init", "-q", "-b", "own");
  writeFileSync(join(inside, "new.txt"), "new\n");
  expect(await gitStatus(inside)).toMatchObject({ branch: "own", files: [{ path: "new.txt", state: "untracked" }] });
});

it("goes by the index of a worktree, not by that of its repository, also through a link", async () => {
  const { cwd, index } = repo();
  const tree = join(mkdtempSync(join(tmpdir(), "core-kept-index-")), "tree");
  git(cwd, "worktree", "add", "-q", "-b", "other", tree);
  utimesSync(join(cwd, ".git", "worktrees", "tree", "index"), THEN, THEN);
  mkdirSync(join(tree, "sub"));
  symlinkSync(join(tree, "sub"), join(cwd, "link"));
  git(cwd, "rm", "-q", "--cached", "a.txt");
  utimesSync(index, THEN, THEN);
  for (const folder of [tree, join(cwd, "link")]) {
    expect(await indexFor(folder)).toBeDefined();
    expect(await gitStatus(folder)).toMatchObject({ branch: "other", changed: 0 });
  }
});

it("goes by the index itself in the second it was written, when a copy would be no better", async () => {
  const { cwd, index } = repo();
  const soon = Date.now() / 1000 + 60;
  utimesSync(index, soon, soon);
  expect(await indexFor(cwd)).toBeUndefined();
});

it("runs none of the repository's hooks", async () => {
  const { cwd } = repo();
  const ran = join(cwd, ".git", "ran");
  writeFileSync(join(cwd, ".git", "hooks", "post-index-change"), `#!/bin/sh\ntouch "${ran}"\n`, { mode: 0o755 });
  expect(await indexFor(cwd)).toBeDefined();
  expect(existsSync(ran)).toBe(false);
});

it("keeps a copy while someone reads by it, and removes it once a newer one took its place", async () => {
  const { cwd, file, index } = repo();
  let end = () => {};
  const reading = new Promise<void>((resolve) => {
    end = resolve;
  });
  let slow = Promise.resolve();
  // Its copy is there once the reading starts, so not before that.
  const first = await new Promise<string>((started) => {
    slow = withKeptIndex(cwd, async (env) => {
      started(env.GIT_INDEX_FILE ?? "");
      await reading;
    });
  });
  writeFileSync(file, "two\n");
  git(cwd, "add", "a.txt");
  utimesSync(index, THEN + 1, THEN + 1);

  const second = await indexFor(cwd);
  expect(second).not.toBe(first);
  expect(existsSync(first)).toBe(true);
  end();
  await slow;
  expect(existsSync(first)).toBe(false);
  expect(existsSync(second ?? "")).toBe(true);
});

it("makes a copy again once the system has cleaned its temporary files", async () => {
  const { cwd } = repo();
  const copy = (await indexFor(cwd)) ?? "";
  rmSync(dirname(copy), { recursive: true });
  expect(await pathsIn(cwd)).toEqual([]);
  expect(await indexFor(cwd)).not.toBe(copy);
});

it("makes a copy again after one that couldn't be made", async () => {
  const { cwd } = repo();
  writeFileSync(join(cwd, ".git", "info", "attributes"), "*.txt filter=broken\n");
  git(cwd, "config", "filter.broken.required", "true");
  git(cwd, "config", "filter.broken.clean", "false");
  await expect(gitStatus(cwd)).rejects.toThrow();
  git(cwd, "config", "filter.broken.clean", "cat");
  expect(await pathsIn(cwd)).toEqual([]);
});
