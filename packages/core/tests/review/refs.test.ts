import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasLanded, landingBranchOf, pointNow, snapshot } from "../../src/review/diff.js";
import { refsOf } from "../../src/review/refs.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "core-refs-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const git = (...args: string[]) =>
  execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();
const commit = (name: string) => {
  git("commit", "-q", "--allow-empty", "-m", name);
  return git("rev-parse", "HEAD");
};

/** Puts a git first on the PATH that runs `first`, a line of shell with the real one as `$real`, before it is git. */
function gitThat(first: (bin: string) => string): string {
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = mkdtempSync(join(root, "bin-"));
  writeFileSync(join(bin, "git"), `#!/bin/sh\nreal="${real}"\n${first(bin)}\nexec "$real" "$@"\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  return bin;
}

/** Has each git that MoonVane starts from here on noted, and says how many there were. */
function countStarts(): () => number {
  const starts = join(
    gitThat((bin) => `echo >> "${bin}/starts"`),
    "starts",
  );
  return () => (existsSync(starts) ? readFileSync(starts, "utf8").length : 0);
}

describe("refsOf", () => {
  it("starts one git for those who ask at the same moment, and a new one after a commit", async () => {
    git("init", "-q", "-b", "main");
    const first = commit("first");
    const starts = countStarts();
    const both = await Promise.all([refsOf(root), refsOf(root)]);
    expect(both.map((refs) => refs.head)).toEqual([first, first]);
    expect(starts()).toBe(1);
    const second = commit("second");
    const before = starts();
    expect((await refsOf(root)).head).toBe(second);
    expect(starts()).toBe(before + 1);
  });

  it("doesn't answer with a read that was under way when a commit was made", async () => {
    git("init", "-q", "-b", "main");
    commit("first");
    const early = refsOf(root);
    // Past the moment it waits for others who ask, so its git has started.
    await new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
    const second = commit("second");
    const late = await Promise.all([refsOf(root), refsOf(root)]);
    expect(late.map((refs) => refs.head)).toEqual([second, second]);
    await early;
  });

  it("knows the branch and commit checked out, also with no commit yet and on no branch", async () => {
    git("init", "-q", "-b", "main");
    expect(await refsOf(root)).toMatchObject({ branch: "main", head: undefined });
    const first = commit("first");
    expect(await refsOf(root)).toMatchObject({ branch: "main", head: first });
    git("checkout", "-q", "--detach");
    const detached = await refsOf(root);
    expect(detached).toMatchObject({ branch: null, head: first });
    const second = commit("second");
    const moved = await refsOf(root);
    expect(moved).toMatchObject({ branch: null, head: second });
    // On no branch only HEAD moved, and the text has to say so.
    expect(moved.text).not.toBe(detached.text);
  });
});

describe("landingBranchOf", () => {
  it("goes by origin/HEAD, then origin's main line, then a local one", async () => {
    git("init", "-q", "-b", "main");
    const first = commit("first");
    const lands = async () => landingBranchOf(await refsOf(root));
    expect(await lands()).toEqual({ branch: "main", commit: first });
    const second = commit("second");
    git("update-ref", "refs/remotes/origin/master", first);
    expect(await lands()).toEqual({ branch: "master", commit: first });
    git("update-ref", "refs/remotes/origin/release/2", second);
    git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/release/2");
    expect(await lands()).toEqual({ branch: "release/2", commit: second });
    // The branch it names is gone, as after a prune.
    git("update-ref", "-d", "refs/remotes/origin/release/2");
    expect(await lands()).toEqual({ branch: "master", commit: first });
  });
});

describe("snapshot", () => {
  it("is taken once for those who ask at the same moment, and anew after a change", async () => {
    git("init", "-q", "-b", "main");
    writeFileSync(join(root, "a.txt"), "one");
    // Where the index is gets asked once per folder.
    await snapshot(root);
    const starts = countStarts();
    writeFileSync(join(root, "a.txt"), "two");
    const [one, other] = await Promise.all([snapshot(root), snapshot(root)]);
    expect(other).toBe(one);
    // The files are added to a copy of the index, and that is written as a tree.
    expect(starts()).toBe(2);
    expect(git("show", `${one}:a.txt`)).toBe("two");
    writeFileSync(join(root, "a.txt"), "three");
    expect(git("show", `${await snapshot(root)}:a.txt`)).toBe("three");
  });

  it("has a change made while another one was being taken", async () => {
    git("init", "-q", "-b", "main");
    writeFileSync(join(root, "a.txt"), "one");
    const early = snapshot(root);
    await new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
    writeFileSync(join(root, "a.txt"), "two");
    expect(git("show", `${await snapshot(root)}:a.txt`)).toBe("two");
    await early;
  });
});

describe("pointNow", () => {
  it("never keeps a tree that is older than its commit", async () => {
    git("init", "-q", "-b", "main");
    const first = commit("first");
    // Someone commits once the tree is written, and reading the refs takes longer than that.
    const pull = `"$real" -C "${root}" -c user.name=t -c user.email=t@t commit -q --allow-empty -m pulled`;
    gitThat(() => `case "$*" in *for-each-ref*) sleep 0.5;; *write-tree*) "$real" "$@"; ${pull}; exit;; esac`);
    expect((await pointNow(root)).head).toBe(first);
  });
});

describe("hasLanded", () => {
  it("counts a commit made after the refs were read as not landed", async () => {
    git("init", "-q", "-b", "main");
    git("update-ref", "refs/remotes/origin/main", commit("first"));
    const refs = await refsOf(root);
    expect(await hasLanded(root, refs)).toBe(true);
    writeFileSync(join(root, "new.txt"), "new");
    git("add", "new.txt");
    commit("second");
    expect(await hasLanded(root, refs)).toBe(false);
  });
});
