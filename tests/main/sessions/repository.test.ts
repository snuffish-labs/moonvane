import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { placeOfFolder, placeOfPast, repositoryOf, whereIs } from "../../../src/main/sessions/repository.js";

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

describe("placeOfFolder", () => {
  it("is where the repository is pushed, else the repository itself", () => {
    const repo = join(root, "my-copy");
    mkdirSync(join(repo, "src"), { recursive: true });
    git(repo, "init", "-q");
    expect(placeOfFolder(join(repo, "src"))).toEqual({ id: repo, name: "my-copy" });
    git(repo, "remote", "add", "fork", "git@github.com:sam-l/web-fork.git");
    git(repo, "remote", "add", "origin", "https://github.com/Harbor/web.git");
    expect(placeOfFolder(join(repo, "src"))).toEqual({ id: "github.com/harbor/web", name: "web" });
    const at = (url: string) => {
      git(repo, "remote", "set-url", "origin", url);
      return placeOfFolder(repo);
    };
    const map = { id: "dev.azure.com/harbor/map app", name: "Map app" };
    expect(at("https://harbor@dev.azure.com/harbor/Map%20app/_git/tiles")).toEqual(map);
    expect(at("git@ssh.dev.azure.com:v3/harbor/Map%20app/tiles")).toEqual(map);
    expect(at("https://harbor.visualstudio.com/DefaultCollection/Map%20app/_git/tiles")).toEqual(map);
    expect(at("https://harbor.visualstudio.com/_git/Map%20app")).toEqual(map);
    expect(at("https://dev.azure.com/harbor/_git/Map%20app")).toEqual(map);
    expect(at("https://dev.azure.com/harbor/100%/_git/tiles").name).toBe("100%");
    git(repo, "remote", "remove", "fork");
    expect(at("https://git.example.com/harbor/web.git")).toEqual({ id: repo, name: "my-copy" });
  });

  it("is where a bare repository or a submodule is pushed too", () => {
    const bare = join(root, "copy.git");
    git(root, "init", "-q", "--bare", bare);
    git(bare, "remote", "add", "origin", "https://github.com/harbor/web.git");
    expect(placeOfFolder(bare).id).toBe("github.com/harbor/web");
    const inner = join(root, "outer", "tiles");
    mkdirSync(join(root, "outer", ".git", "modules"), { recursive: true });
    git(root, "init", "-q", "--separate-git-dir", join(root, "outer", ".git", "modules", "tiles"), inner);
    git(inner, "remote", "add", "origin", "https://github.com/harbor/tiles.git");
    expect(placeOfFolder(inner).id).toBe("github.com/harbor/tiles");
  });
});

describe("whereIs", () => {
  it("tells the repositories of one Azure DevOps project apart, however their address is written", () => {
    const repo = join(root, "my-copy");
    git(root, "init", "-q", repo);
    git(repo, "remote", "add", "origin", "https://harbor@dev.azure.com/harbor/Map%20app/_git/Tiles");
    const tiles = { id: "dev.azure.com/harbor/map app/tiles", name: "Tiles" };
    expect(whereIs(repo)).toEqual({
      place: { id: "dev.azure.com/harbor/map app", name: "Map app" },
      repository: tiles,
    });
    git(repo, "remote", "set-url", "origin", "git@ssh.dev.azure.com:v3/harbor/Map%20app/Tiles");
    expect(whereIs(repo).repository).toEqual(tiles);
    git(repo, "remote", "set-url", "origin", "https://harbor.visualstudio.com/_git/Map%20app");
    expect(whereIs(repo).repository).toEqual({ id: "dev.azure.com/harbor/map app/map app", name: "Map app" });
  });

  it("is the place itself on GitHub, and the folder outside git", () => {
    const repo = join(root, "my-copy");
    git(root, "init", "-q", repo);
    git(repo, "remote", "add", "origin", "https://github.com/Harbor/web.git");
    expect(whereIs(repo).repository).toEqual({ id: "github.com/harbor/web", name: "web" });
    const notes = join(root, "notes");
    mkdirSync(notes);
    expect(whereIs(notes).repository).toEqual({ id: notes, name: "notes" });
  });
});

describe("placeOfPast", () => {
  it("is the folder's, or for a pull request's clone the pull request's while a list has it", () => {
    const pull = { organization: "harbor", project: "Map", repository: "tiles" };
    expect(placeOfPast(root, null)).toEqual(placeOfFolder(root));
    expect(placeOfPast(root, { pull })?.id).toBe("dev.azure.com/harbor/map");
    expect(placeOfPast(root, { pull: null })).toBeNull();
  });
});
