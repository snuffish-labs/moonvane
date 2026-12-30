import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bringInFix,
  checkoutFix,
  checkoutPull,
  fetchTarget,
  fixState,
  inPullWorktree,
  keepHeads,
  type PullCheckout,
  pruneCheckouts,
  pullOfWorktree,
  pushFix,
  readyToSolve,
  repairCheckouts,
  signedIn,
  unpushed,
} from "../../src/clones/pull-clones.js";

/** A disk that can't remove MoonVane's temporary repositories, as when a program still writes in one. */
const stuck = vi.hoisted(() => ({ now: false }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  const rm: typeof fs.rm = async (path, options) => {
    if (stuck.now) throw new Error("ENOTEMPTY: directory not empty");
    await fs.rm(path, options);
  };
  return { ...fs, rm };
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

/** A teammate's repository with a feature branch, standing in for Azure DevOps. */
function teammate() {
  const dir = mkdtempSync(join(tmpdir(), "kd-origin-"));
  git(dir, "init", "--quiet", "-b", "main");
  writeFileSync(join(dir, "a.txt"), "one\n");
  git(dir, "add", ".");
  git(dir, "commit", "--quiet", "-m", "first");
  git(dir, "checkout", "--quiet", "-b", "feature/pay");
  writeFileSync(join(dir, "a.txt"), "two\n");
  git(dir, "commit", "--quiet", "-am", "pay");
  return {
    dir,
    commit: (text: string) => {
      writeFileSync(join(dir, "a.txt"), text);
      git(dir, "commit", "--quiet", "-am", text.trim());
      return git(dir, "rev-parse", "HEAD");
    },
  };
}

const pull = (head: string | null): PullCheckout => ({
  organization: "shop",
  project: "Payments",
  repository: "web shop",
  repositoryId: "r1",
  id: 7,
  source: "feature/pay",
  head,
});

const headIn = (tree: string) => git(tree, "rev-parse", "HEAD");

describe("MoonVane's clones of teammates' pull requests", () => {
  it("checks a pull request's commit out in a worktree, and follows the branch when it moves", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull(git(origin.dir, "rev-parse", "HEAD")), "Bearer t", origin.dir);
    expect(tree).toBe(join(root, "shop", "r1-pr-7"));
    expect(readFileSync(join(tree, "a.txt"), "utf8")).toBe("two\n");
    const next = origin.commit("three\n");
    await checkoutPull(root, pull(next), "Bearer t", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(next);
    expect(readFileSync(join(tree, "a.txt"), "utf8")).toBe("three\n");
  });

  it("takes the branch's tip when the inbox's commit is gone after a force-push", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull("0".repeat(40)), "Bearer t", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(git(origin.dir, "rev-parse", "HEAD"));
  });

  it("fetches the target branch as the host has it now, and has none once it is deleted", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const into = { ...pull(null), target: "main" };
    git(origin.dir, "checkout", "--quiet", "main");
    const tree = await checkoutPull(root, into, "Bearer t", origin.dir);
    const next = origin.commit("on main\n");
    expect(await fetchTarget(root, into, "Bearer t", origin.dir)).toBe(next);
    expect(git(tree, "show", `${next}:a.txt`)).toBe("on main");
    expect(await fetchTarget(root, { ...into, target: "gone" }, "Bearer t", origin.dir)).toBeNull();
    await expect(fetchTarget(root, into, "Bearer t", `${origin.dir}-moved`)).rejects.toThrow("fetch");
  });

  it("takes the branch's tip when Azure DevOps sent no commit, and keeps no sign-in in the clone", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull(null), "Bearer secret", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(git(origin.dir, "rev-parse", "HEAD"));
    expect(readFileSync(join(root, "shop", "r1", ".git", "config"), "utf8")).not.toContain("secret");
  });

  it("knows a teammate's worktree from any other folder, also through a link and once it is gone", () => {
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = join(root, "shop", "r1-pr-7");
    mkdirSync(join(tree, "src"), { recursive: true });
    mkdirSync(join(root, "shop", "r1-fix-7"));
    const link = join(mkdtempSync(join(tmpdir(), "kd-link-")), "mine");
    symlinkSync(tree, link);
    for (const path of [tree, join(tree, "src"), link, join(root, "shop", "r1-pr-8")])
      expect(inPullWorktree(root, path), path).toBe(true);
    for (const path of [root, join(root, "shop", "r1"), join(root, "shop", "r1-fix-7"), join(root, "..", "x-pr-7")])
      expect(inPullWorktree(root, path), path).toBe(false);
  });

  it("tells which pull request a worktree is of, also once it is gone, and none for any other folder", () => {
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const link = join(mkdtempSync(join(tmpdir(), "kd-link-")), "clones");
    symlinkSync(root, link);
    const of7 = { organization: "shop", repositoryId: "r-pr-1", id: 7 };
    expect(pullOfWorktree(root, join(root, "shop", "r-pr-1-pr-7"))).toEqual(of7);
    expect(pullOfWorktree(link, join(link, "shop", "r-pr-1-pr-7"))).toEqual(of7);
    for (const path of [root, join(root, "shop", "r1"), join(root, "shop", "r1-fix-7"), join(root, "..", "x-pr-7")])
      expect(pullOfWorktree(root, path), path).toBeNull();
    expect(pullOfWorktree(root, join(root, "shop", "r1-pr-7", "src"))).toBeNull();
  });

  it("removes the worktrees of pull requests that left the inbox", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull(null), "Bearer t", origin.dir);
    writeFileSync(join(root, ".DS_Store"), "");
    writeFileSync(join(root, "shop", ".DS_Store"), "");
    await pruneCheckouts(root, [pull(null)]);
    expect(existsSync(tree)).toBe(true);
    // One taken into use after the removing began stays too.
    const inUse: string[] = [];
    const pruning = pruneCheckouts(root, [], () => inUse);
    inUse.push(tree);
    await pruning;
    expect(existsSync(tree)).toBe(true);
    await pruneCheckouts(root, []);
    expect(existsSync(tree)).toBe(false);
    expect(existsSync(join(root, "shop", "r1", ".git"))).toBe(true);
  });
});

describe("clones whose profile folder moved (decision 0038)", () => {
  it("links the worktrees again, with a fix session's commits and uncommitted changes", async () => {
    const origin = teammate();
    const old = mkdtempSync(join(tmpdir(), "kd-clones-"));
    await checkoutPull(old, pull(null), "Bearer t", origin.dir);
    const oldFix = await checkoutFix(old, pull(null), "Bearer t", origin.dir);
    writeFileSync(join(oldFix, "a.txt"), "fixed\n");
    git(oldFix, "commit", "--quiet", "-am", "fix");
    const fixed = git(oldFix, "rev-parse", "HEAD");
    writeFileSync(join(oldFix, "a.txt"), "half done\n");
    const root = `${old}-moved`;
    renameSync(old, root);

    await repairCheckouts(root);

    const tree = join(root, "shop", "r1-pr-7");
    const fix = join(root, "shop", "r1-fix-7");
    expect(git(tree, "rev-parse", "--show-toplevel")).toBe(realpathSync(tree));
    expect(git(fix, "rev-parse", "HEAD")).toBe(fixed);
    expect(git(fix, "status", "--porcelain")).toBe("M a.txt");
    await pruneCheckouts(root, []);
    expect(existsSync(tree)).toBe(false);
  });

  it("repairs the other repositories when one can't be, and says which failed", async () => {
    const origin = teammate();
    const old = mkdtempSync(join(tmpdir(), "kd-clones-"));
    await checkoutPull(old, { ...pull(null), repositoryId: "r0" }, "Bearer t", origin.dir);
    await checkoutPull(old, pull(null), "Bearer t", origin.dir);
    const root = `${old}-moved`;
    renameSync(old, root);
    rmSync(join(root, "shop", "r0", ".git", "worktrees"), { recursive: true });

    await expect(repairCheckouts(root)).rejects.toThrow(/git worktree failed in .*r0: error: /);

    const tree = join(root, "shop", "r1-pr-7");
    expect(git(tree, "rev-parse", "--show-toplevel")).toBe(realpathSync(tree));
  });

  it("has nothing to do before the first clone", async () => {
    await expect(repairCheckouts(join(tmpdir(), "kd-no-clones"))).resolves.toBeUndefined();
  });
});

describe("the worktree a fix session runs in (plan M6, YP3)", () => {
  it("is on a local branch named for the pull request's source branch, at its head, with no remote", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const head = git(origin.dir, "rev-parse", "HEAD");
    const tree = await checkoutFix(root, pull(head), "Bearer secret", origin.dir);
    expect(tree).toBe(join(root, "shop", "r1-fix-7"));
    expect(git(tree, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feature/pay");
    expect(git(tree, "rev-parse", "HEAD")).toBe(head);
    expect(git(tree, "remote")).toBe("");
    expect(git(tree, "config", "--list")).not.toContain("secret");
  });

  it("keeps a fix session's commits when the next fix opens it again, even after the branch moved", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(git(origin.dir, "rev-parse", "HEAD")), "Bearer t", origin.dir);
    writeFileSync(join(tree, "a.txt"), "fixed\n");
    git(tree, "commit", "--quiet", "-am", "fix");
    const fixed = git(tree, "rev-parse", "HEAD");
    const moved = origin.commit("three\n");
    expect(await checkoutFix(root, pull(moved), "Bearer t", origin.dir)).toBe(tree);
    expect(git(tree, "rev-parse", "HEAD")).toBe(fixed);
  });

  it("moves on to what was pushed since when it holds nothing of its own, and leaves changes alone", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", origin.dir);
    const pushed = origin.commit("three\n");
    await checkoutFix(root, pull(pushed), "Bearer t", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(pushed);
    writeFileSync(join(tree, "a.txt"), "half done\n");
    await checkoutFix(root, pull(origin.commit("four\n")), "Bearer t", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(pushed);
    expect(git(tree, "status", "--porcelain")).toBe("M a.txt");
  });

  it("gives two pull requests from one branch a worktree each, and pushes both to it", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    await checkoutFix(root, pull(null), "Bearer t", origin.dir);
    const second = { ...pull(null), id: 8 };
    const tree = await checkoutFix(root, second, "Bearer t", origin.dir);
    expect(tree).toBe(join(root, "shop", "r1-fix-8"));
    expect(git(tree, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feature/pay-8");
    writeFileSync(join(tree, "a.txt"), "fixed\n");
    git(tree, "commit", "--quiet", "-am", "fix");
    git(origin.dir, "checkout", "--quiet", "--detach");
    await pushFix(root, second, "Bearer t", headIn(tree), origin.dir);
    expect(git(origin.dir, "rev-parse", "feature/pay")).toBe(git(tree, "rev-parse", "HEAD"));
  });

  it("brings back the branch with its commits when the worktree was deleted", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", origin.dir);
    writeFileSync(join(tree, "a.txt"), "fixed\n");
    git(tree, "commit", "--quiet", "-am", "fix");
    const fixed = git(tree, "rev-parse", "HEAD");
    execFileSync("rm", ["-rf", tree]);
    await checkoutFix(root, pull(null), "Bearer t", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(fixed);
  });

  it("is left alone when the review worktrees are pruned", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", origin.dir);
    await pruneCheckouts(root, []);
    expect(existsSync(tree)).toBe(true);
  });
});

describe("pushing the fixes (plan M6, YP4)", () => {
  // Bringing commits in makes a merge commit, which needs who made it; CI's git has no one set.
  beforeEach(() => {
    for (const k of ["AUTHOR", "COMMITTER"]) {
      vi.stubEnv(`GIT_${k}_NAME`, "T");
      vi.stubEnv(`GIT_${k}_EMAIL`, "t@t");
    }
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  /** Azure DevOps standing in: a bare repository with the PR's branch, pushed from a teammate's checkout. */
  function azure() {
    const origin = teammate();
    const bare = mkdtempSync(join(tmpdir(), "kd-bare-"));
    execFileSync("git", ["clone", "--quiet", "--bare", origin.dir, bare]);
    const push = (text: string) => {
      writeFileSync(join(origin.dir, "b.txt"), text);
      git(origin.dir, "add", ".");
      git(origin.dir, "commit", "--quiet", "-m", text.trim());
      git(origin.dir, "push", "--quiet", bare, "feature/pay");
    };
    return { bare, push };
  }
  const commitIn = (tree: string, file: string, text: string) => {
    writeFileSync(join(tree, file), text);
    git(tree, "add", ".");
    git(tree, "commit", "--quiet", "-m", text.trim());
  };

  it("has no state before a fix starts", async () => {
    const { bare } = azure();
    expect(await fixState(mkdtempSync(join(tmpdir(), "kd-clones-")), pull(null), "t", bare)).toBeNull();
  });

  it("lists the fix sessions' commits, pushes them without force, and has none left after", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", bare);
    commitIn(tree, "a.txt", "pin amount\n");
    commitIn(tree, "a.txt", "fix typo\n");
    expect(await fixState(root, pull(null), "Bearer t", bare)).toEqual({
      head: headIn(tree),
      ahead: ["pin amount", "fix typo"],
      behind: 0,
    });
    await pushFix(root, pull(null), "Bearer t", headIn(tree), bare);
    expect(git(bare, "rev-parse", "feature/pay")).toBe(git(tree, "rev-parse", "HEAD"));
    expect(await fixState(root, pull(null), "Bearer t", bare)).toEqual({ head: headIn(tree), ahead: [], behind: 0 });
  });

  it("tells what was never pushed without Azure DevOps, whose branch may be gone", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    expect(await unpushed(root, pull(null))).toEqual({ commits: 0, files: 0 });
    const tree = await checkoutFix(root, pull(null), "Bearer t", bare);
    expect(await unpushed(root, pull(null))).toEqual({ commits: 0, files: 0 });
    commitIn(tree, "a.txt", "pin amount\n");
    mkdirSync(join(tree, "new"));
    for (const name of ["a.txt", "b.txt"]) writeFileSync(join(tree, "new", name), "not committed\n");
    expect(await unpushed(root, pull(null))).toEqual({ commits: 1, files: 2 });
    // Nothing fetches between the push and the end.
    await pushFix(root, pull(null), "Bearer t", headIn(tree), bare);
    rmSync(bare, { recursive: true });
    expect(await unpushed(root, pull(null))).toEqual({ commits: 0, files: 2 });
  });

  it("refuses to push when the branch moved on Azure DevOps, and pushes once the new commits are brought in", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", bare);
    commitIn(tree, "a.txt", "pin amount\n");
    push("from the laptop\n");
    const moved = git(bare, "rev-parse", "feature/pay");
    expect(await fixState(root, pull(null), "t", bare)).toEqual({
      head: headIn(tree),
      ahead: ["pin amount"],
      behind: 1,
    });
    await expect(pushFix(root, pull(null), "t", headIn(tree), bare)).rejects.toThrow(
      "since: 1 new commit. Bring them in",
    );
    expect(git(bare, "rev-parse", "feature/pay")).toBe(moved);
    await bringInFix(root, pull(null), "t", bare);
    expect(readFileSync(join(tree, "b.txt"), "utf8")).toBe("from the laptop\n");
    await pushFix(root, pull(null), "t", headIn(tree), bare);
    expect(git(bare, "merge-base", "--is-ancestor", moved, "feature/pay")).toBe("");
  });

  it("names the pull request's branch in the merge that brings commits in, also from a worktree on another", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const second = { ...pull(null), id: 8 };
    const trees = [await checkoutFix(root, pull(null), "t", bare), await checkoutFix(root, second, "t", bare)];
    expect(git(trees[1] ?? "", "rev-parse", "--abbrev-ref", "HEAD")).toBe("feature/pay-8");
    for (const tree of trees) commitIn(tree, "a.txt", "pin amount\n");
    push("from the laptop\n");
    for (const p of [pull(null), second]) await bringInFix(root, p, "t", bare);
    for (const tree of trees)
      expect(git(tree, "log", "-1", "--format=%B")).toBe("Merge branch 'feature/pay' into feature/pay");
  });

  it("pushes only the commits you saw, and leaves what the session committed since for the next Push", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "t", bare);
    commitIn(tree, "a.txt", "pin amount\n");
    const seen = headIn(tree);
    commitIn(tree, "a.txt", "try something\n");
    await pushFix(root, pull(null), "t", seen, bare);
    expect(git(bare, "rev-parse", "feature/pay")).toBe(seen);
    expect(await fixState(root, pull(null), "t", bare)).toMatchObject({ ahead: ["try something"], behind: 0 });
  });

  it("pushes nothing when the commits you saw were amended since", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "t", bare);
    const before = git(bare, "rev-parse", "feature/pay");
    commitIn(tree, "a.txt", "pin amount\n");
    const seen = headIn(tree);
    git(tree, "commit", "--quiet", "--amend", "-m", "pin the amount");
    await expect(pushFix(root, pull(null), "t", seen, bare)).rejects.toThrow("changed since you saw them");
    expect(git(bare, "rev-parse", "feature/pay")).toBe(before);
  });

  it("undoes bringing in commits that conflict with the fixes", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "t", bare);
    commitIn(tree, "b.txt", "mine\n");
    const fixed = git(tree, "rev-parse", "HEAD");
    push("theirs\n");
    await expect(bringInFix(root, pull(null), "t", bare)).rejects.toThrow("conflict with the fixes");
    expect(git(tree, "rev-parse", "HEAD")).toBe(fixed);
    expect(git(tree, "status", "--porcelain")).toBe("");
  });

  it("readies the branch to merge its target, which then counts as one commit, and says when it is merged", async () => {
    const { bare, push } = azure();
    const mate = mkdtempSync(join(tmpdir(), "kd-mate-"));
    execFileSync("git", ["clone", "--quiet", "-b", "main", bare, mate]);
    commitIn(mate, "a.txt", "theirs\n");
    commitIn(mate, "c.txt", "more of theirs\n");
    git(mate, "push", "--quiet", bare, "main");
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const own = { ...pull(null), target: "main" };
    const ref = await readyToSolve(root, own, "t", bare);
    const tree = await checkoutFix(root, own, "t", bare);
    // Pushed from another machine while its session runs: solved without it, the push would be refused.
    push("elsewhere\n");
    expect(await readyToSolve(root, own, "t", bare)).toBe(ref);
    expect(readFileSync(join(tree, "b.txt"), "utf8")).toBe("elsewhere\n");
    expect(() => git(tree, "merge", "--quiet", ref)).toThrow();
    commitIn(tree, "a.txt", "both\n");
    expect(await fixState(root, own, "t", bare)).toEqual({ head: headIn(tree), ahead: ["both"], behind: 0 });
    expect(await unpushed(root, own)).toEqual({ commits: 1, files: 0 });
    await expect(readyToSolve(root, own, "t", bare)).rejects.toThrow("main is already merged into your branch here");
    await pushFix(root, own, "t", headIn(tree), bare);
    expect(git(bare, "merge-base", "--is-ancestor", "main", "feature/pay")).toBe("");
  });

  it("scopes HTTP authorization headers to the remote origin and omits them for file/local remotes", () => {
    expect(signedIn("Bearer secret", "https://dev.azure.com/shop/Payments/_git/web%20shop")).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.https://dev.azure.com/.extraHeader",
      GIT_CONFIG_VALUE_0: "Authorization: Bearer secret",
    });
    expect(signedIn("Bearer secret", "http://127.0.0.1:8080/org/repo.git")).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.http://127.0.0.1:8080/.extraHeader",
      GIT_CONFIG_VALUE_0: "Authorization: Bearer secret",
    });
    expect(signedIn("Bearer secret", "file:///tmp/repo")).toEqual({});
    expect(signedIn("Bearer secret", "/tmp/local-repo")).toEqual({});
  });

  it("disables git hooks in clones so hooks planted by a fix session never execute", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer secret", bare);
    commitIn(tree, "c.txt", "fix before hook\n");
    push("remote update\n");
    const hooksDir = join(root, "shop", "r1", ".git", "hooks");
    const marker = join(root, "hook-ran.txt");
    mkdirSync(hooksDir, { recursive: true });
    for (const hook of ["reference-transaction", "post-checkout", "pre-push", "post-merge"]) {
      const file = join(hooksDir, hook);
      writeFileSync(file, `#!/bin/sh\necho "${hook}" >> "${marker}"\n`);
      chmodSync(file, 0o755);
    }
    await checkoutPull(root, pull(null), "Bearer secret", bare);
    expect(await fixState(root, pull(null), "Bearer secret", bare)).toEqual({
      head: headIn(tree),
      ahead: ["fix before hook"],
      behind: 1,
    });
    await bringInFix(root, pull(null), "Bearer secret", bare);
    await pushFix(root, pull(null), "Bearer secret", headIn(tree), bare);
    expect(existsSync(marker)).toBe(false);
  });

  it("runs nothing that a fix session put in the clone's config, which would get the sign-in", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer secret", bare);
    commitIn(tree, "c.txt", "a fix\n");
    push("remote update\n");
    const marker = join(root, "ran.txt");
    const program = join(root, "planted.sh");
    writeFileSync(program, `#!/bin/sh\necho ran >> "${marker}"\nexit 1\n`);
    chmodSync(program, 0o755);
    git(tree, "config", "protocol.ext.allow", "always");
    git(tree, "config", `url.ext::${program} .insteadOf`, bare);
    git(tree, "config", "core.fsmonitor", program);
    expect(await fixState(root, pull(null), "Bearer secret", bare)).toMatchObject({ ahead: ["a fix"], behind: 1 });
    await bringInFix(root, pull(null), "Bearer secret", bare);
    await pushFix(root, pull(null), "Bearer secret", headIn(tree), bare);
    expect(git(bare, "rev-parse", "feature/pay")).toBe(headIn(tree));
    expect(existsSync(marker)).toBe(false);
  });

  it("says a push went through when its temporary repository can't be removed", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", bare);
    commitIn(tree, "c.txt", "a fix\n");
    stuck.now = true;
    try {
      await pushFix(root, pull(null), "Bearer t", headIn(tree), bare);
    } finally {
      stuck.now = false;
    }
    expect(git(bare, "rev-parse", "feature/pay")).toBe(headIn(tree));
    expect(await unpushed(root, pull(null))).toMatchObject({ commits: 0 });
  });

  it("fetches a branch from before where a session cut the clone's history short", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", bare);
    push("first\n");
    git(bare, "branch", "from-first", "feature/pay");
    push("second\n");
    git(tree, "fetch", "--quiet", "--depth", "1", `file://${bare}`, "+feature/pay:refs/kladler/pulls/7");
    const other = { ...pull(null), id: 8, source: "from-first" };
    expect(readFileSync(join(await checkoutPull(root, other, "Bearer t", bare), "b.txt"), "utf8")).toBe("first\n");
  });

  it("fetches a change to a file that a session left out of the clone", async () => {
    const { bare, push } = azure();
    git(bare, "config", "uploadpack.allowFilter", "true");
    git(bare, "config", "uploadpack.allowAnySHA1InWant", "true");
    const url = `file://${bare}`;
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutFix(root, pull(null), "Bearer t", url);
    const lines = Array.from({ length: 4000 }, (_, i) => `line ${i} ${(i * 7919) % 104729}\n`);
    push(lines.join(""));
    git(tree, "fetch", "--quiet", "--filter=blob:none", url, "+feature/pay:refs/kladler/pulls/7");
    push(`${lines.join("")}one more\n`);
    expect(readFileSync(join(await checkoutPull(root, pull(null), "Bearer t", url), "b.txt"), "utf8")).toContain(
      "one more",
    );
  });

  it("fetches when this machine makes new repositories with another hash", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    await checkoutPull(root, pull(null), "Bearer t", bare);
    vi.stubEnv("GIT_DEFAULT_HASH", "sha256");
    expect(existsSync(await checkoutFix(root, pull(null), "Bearer t", bare))).toBe(true);
  });

  it("fetches when git may not look for bare repositories", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    vi.stubEnv("GIT_CONFIG_COUNT", "1");
    vi.stubEnv("GIT_CONFIG_KEY_0", "safe.bareRepository");
    vi.stubEnv("GIT_CONFIG_VALUE_0", "explicit");
    expect(existsSync(await checkoutPull(root, pull(null), "Bearer t", bare))).toBe(true);
  });

  it("asks nothing of the history it has already", async () => {
    const { bare, push } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    await checkoutPull(root, pull(null), "Bearer t", bare);
    push("remote update\n");
    const trace = join(root, "trace.txt");
    vi.stubEnv("GIT_TRACE_PACKET", trace);
    await checkoutPull(root, pull(null), "Bearer t", bare);
    const had = git(bare, "rev-parse", "feature/pay~1");
    expect(readFileSync(trace, "utf8")).toContain(`have ${had}`);
  });

  it("serializes concurrent git operations on the same repository without racing", async () => {
    const { bare } = azure();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const prA: PullCheckout = { ...pull(null), id: 7 };
    const prB: PullCheckout = { ...pull(null), id: 8 };
    const [treeA, treeB, fixA] = await Promise.all([
      checkoutPull(root, prA, "Bearer t", bare),
      checkoutPull(root, prB, "Bearer t", bare),
      checkoutFix(root, prA, "Bearer t", bare),
    ]);
    expect(existsSync(join(treeA, "a.txt"))).toBe(true);
    expect(existsSync(join(treeB, "a.txt"))).toBe(true);
    expect(existsSync(join(fixA, "a.txt"))).toBe(true);
  });
});

describe("the commits a pull request was at", () => {
  it("stay in the clone after a force push, and one the host threw away is left out", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const first = git(origin.dir, "rev-parse", "HEAD");
    const main = git(origin.dir, "rev-parse", "main");
    const keep = (heads: string[], target = main) => keepHeads(root, pull(null), heads, target, "", origin.dir);
    expect((await keep([first])).kept).toEqual([first]);
    git(origin.dir, "reset", "--quiet", "--hard", "main");
    const second = origin.commit("three\n");
    git(origin.dir, "reflog", "expire", "--expire=now", "--all");
    git(origin.dir, "gc", "--quiet", "--prune=now");
    const gone = "d".repeat(40);
    const { repo, kept } = await keep([second, gone]);
    expect(kept.toSorted()).toEqual([first, second].toSorted());
    expect(git(repo, "show", `${first}:a.txt`)).toBe("two");
    await expect(keep([], gone)).rejects.toThrow(`has no commit ${gone}`);
  });
});
