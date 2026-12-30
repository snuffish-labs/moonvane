import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { landingBranchOf } from "../../src/review/diff.js";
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

/** Has each git that MoonVane starts from here on noted, and says how many there were. */
function countStarts(): () => number {
  const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = mkdtempSync(join(root, "bin-"));
  const starts = join(bin, "starts");
  writeFileSync(join(bin, "git"), `#!/bin/sh\necho >> "${starts}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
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
