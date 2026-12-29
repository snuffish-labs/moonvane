import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { allowedIn } from "../../../src/main/settings/allowed-in.js";

let root: string;
let shop: string;
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-allowed-")));
  shop = join(root, "shop");
  mkdirSync(join(shop, "packages", "api"), { recursive: true });
  git(shop, "init", "-q");
  git(shop, "commit", "-q", "--allow-empty", "-m", "Start");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("where an Always counts", () => {
  it("is the folder in the repository, the same in each of its worktrees", () => {
    const tree = join(root, "trees", "limiter");
    git(shop, "worktree", "add", "-q", "--detach", tree);
    mkdirSync(join(tree, "packages", "api"), { recursive: true });
    const api = join("packages", "api");
    expect(allowedIn(shop, null)).toEqual({ place: shop, inFolder: false });
    expect(allowedIn(tree, null)).toEqual({ place: shop, inFolder: false });
    expect(allowedIn(join(shop, api), null)).toEqual({ place: join(shop, api), inFolder: true });
    expect(allowedIn(join(tree, api), null)).toEqual({ place: join(shop, api), inFolder: true });
    expect(allowedIn(root, null)).toEqual({ place: root, inFolder: true });
  });

  it("isn't the repository that a folder only claims to be a worktree of", () => {
    git(shop, "worktree", "add", "-q", "--detach", join(root, "tree"));
    const scratch = join(root, "scratch");
    mkdirSync(scratch);
    // Where git keeps the folder's path, a session can also leave something that can't be read.
    mkdirSync(join(shop, ".git", "worktrees", "odd", "gitdir"), { recursive: true });
    for (const name of ["tree", "none", "odd"]) {
      writeFileSync(join(scratch, ".git"), `gitdir: ${join(shop, ".git", "worktrees", name)}\n`);
      expect(allowedIn(scratch, null).place).toBe(scratch);
    }
  });

  it("is one for all your own pull requests in a repository, whose clones have an id for a name", () => {
    const own = { organization: "harbor", repositoryId: "6f1c", repository: "web" };
    expect(allowedIn(shop, own)).toEqual({ place: "pull-requests/harbor/6f1c/web", inFolder: false });
  });
});
