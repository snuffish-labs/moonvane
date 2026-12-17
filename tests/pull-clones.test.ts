import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkoutFix, checkoutPull, type PullCheckout, pruneCheckouts, remoteOf } from "../src/pull-clones.js";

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

describe("Klådler's clones of teammates' pull requests", () => {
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

  it("takes the branch's tip when Azure DevOps sent no commit, and keeps no sign-in in the clone", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull(null), "Bearer secret", origin.dir);
    expect(git(tree, "rev-parse", "HEAD")).toBe(git(origin.dir, "rev-parse", "HEAD"));
    expect(readFileSync(join(root, "shop", "r1", ".git", "config"), "utf8")).not.toContain("secret");
  });

  it("removes the worktrees of pull requests that left the inbox", async () => {
    const origin = teammate();
    const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
    const tree = await checkoutPull(root, pull(null), "Bearer t", origin.dir);
    writeFileSync(join(root, ".DS_Store"), "");
    writeFileSync(join(root, "shop", ".DS_Store"), "");
    await pruneCheckouts(root, [pull(null)]);
    expect(existsSync(tree)).toBe(true);
    await pruneCheckouts(root, []);
    expect(existsSync(tree)).toBe(false);
    expect(existsSync(join(root, "shop", "r1", ".git"))).toBe(true);
  });
});

it("fetches from the repository's Azure DevOps address", () => {
  expect(remoteOf(pull(null))).toBe("https://dev.azure.com/shop/Payments/_git/web%20shop");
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
