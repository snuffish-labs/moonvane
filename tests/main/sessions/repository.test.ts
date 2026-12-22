import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { repositoryOf } from "../../../src/main/sessions/repository.js";

let root: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-repository-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("repositoryOf", () => {
  it("is the repository's root for its folders and its worktrees, also once a worktree inside it is gone", () => {
    const repo = join(root, "shop");
    mkdirSync(join(repo, "packages", "api"), { recursive: true });
    git(repo, "init", "-q");
    git(repo, "commit", "-q", "--allow-empty", "-m", "Start");
    const outside = join(root, "trees", "limiter");
    const inside = join(repo, ".claude", "worktrees", "fix");
    git(repo, "worktree", "add", "-q", "--detach", outside);
    git(repo, "worktree", "add", "-q", "--detach", inside);
    mkdirSync(join(outside, "src"));
    for (const folder of [repo, join(repo, "packages", "api"), outside, join(outside, "src"), inside]) {
      expect(repositoryOf(folder)).toBe(repo);
    }
    rmSync(inside, { recursive: true });
    expect(repositoryOf(inside)).toBe(repo);
  });

  it("counts a bare repository's worktrees as one, and a folder in no repository as itself", () => {
    const bare = join(root, "shop.git");
    git(root, "init", "-q", "--bare", bare);
    const tree = git(bare, "hash-object", "-t", "tree", "-w", "/dev/null").toString().trim();
    const commit = git(bare, "commit-tree", tree, "-m", "Start").toString().trim();
    const checkout = join(root, "main");
    git(bare, "worktree", "add", "-q", "--detach", checkout, commit);
    expect(repositoryOf(checkout)).toBe(bare);
    expect(repositoryOf(join(root, "notes"))).toBe(join(root, "notes"));
  });
});
