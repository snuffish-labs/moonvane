import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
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
  const { cwd, file } = repo();
  expect(await pathsIn(cwd)).toEqual([]);
  writeFileSync(file, "two\n");
  expect(await pathsIn(cwd)).toEqual(["a.txt"]);
  git(cwd, "commit", "-qam", "second");
  expect(await pathsIn(cwd)).toEqual([]);
  git(cwd, "rm", "-q", "--cached", "a.txt");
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

it("goes by the index of a worktree, not by that of its repository", async () => {
  const { cwd } = repo();
  const tree = join(mkdtempSync(join(tmpdir(), "core-kept-index-")), "tree");
  git(cwd, "worktree", "add", "-q", "-b", "other", tree);
  utimesSync(join(cwd, ".git", "worktrees", "tree", "index"), THEN, THEN);
  git(cwd, "rm", "-q", "--cached", "a.txt");
  expect(await gitStatus(tree)).toMatchObject({ branch: "other", changed: 0 });
});

it("keeps a copy while someone reads by it, and removes it once a newer one took its place", async () => {
  const { cwd, file, index } = repo();
  let end = () => {};
  const reading = new Promise<void>((resolve) => {
    end = resolve;
  });
  let first = "";
  const slow = withKeptIndex(cwd, async (env) => {
    first = env.GIT_INDEX_FILE ?? "";
    await reading;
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
  const { cwd, index } = repo();
  const good = readFileSync(index);
  writeFileSync(index, "no index");
  utimesSync(index, THEN, THEN);
  await expect(gitStatus(cwd)).rejects.toThrow();
  rmSync(index);
  writeFileSync(index, good);
  utimesSync(index, THEN, THEN);
  expect(await pathsIn(cwd)).toEqual([]);
});
