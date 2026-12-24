// What becomes of a worktree when its session is archived (decision 0085), on real repositories and processes.

import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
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
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Worktrees, worktreeRepository } from "../../../src/main/coordinator/worktrees.js";

const BRANCH = "lanes/4211-date-filter";
let top: string;
let root: string;
let web: string;
let tree: string;
let worktrees: Worktrees;
let running: ChildProcess[] = [];

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
const commit = (cwd: string, name: string, text = name) => {
  writeFileSync(join(cwd, name), text);
  git(cwd, "add", name);
  git(cwd, "commit", "-qm", name);
};
const make = async (branch: string) =>
  (await worktrees.make([{ name: "Date filter", branch, folder: web }], () => undefined))[0]?.folder ?? "";
const archive = (cwd = tree, open: string[] = []) => worktrees.remove(cwd, () => open);
const REMOVED = { branch: BRANCH };

beforeEach(async () => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-worktree-end-")));
  root = join(top, "profile", "worktrees");
  web = join(top, "code", "shop-web");
  mkdirSync(web, { recursive: true });
  git(web, "init", "-q", "-b", "main");
  commit(web, ".gitignore", "node_modules\n.env*\n*.log\n");
  execFileSync("git", ["init", "-q", "--bare", join(top, "remote.git")]);
  git(web, "remote", "add", "origin", join(top, "remote.git"));
  git(web, "push", "-q", "origin", "main");
  worktrees = new Worktrees(root);
  tree = await make(BRANCH);
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const child of running) {
    const gone = once(child, "exit");
    child.kill("SIGKILL");
    await gone;
  }
  running = [];
  rmSync(top, { recursive: true, force: true });
});

/** A program that goes on in `cwd`, as a dev server a session started does. */
async function run(cwd: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", "console.log(1); setInterval(() => {}, 1000)"], { cwd });
  running.push(child);
  await once(child.stdout, "data");
  return child;
}

describe("removing an archived session's worktree", () => {
  it("removes one with everything committed and pushed, and leaves its branch", async () => {
    commit(tree, "dates.ts");
    git(tree, "push", "-q", "origin", BRANCH);
    const head = git(tree, "rev-parse", "HEAD");
    expect(await archive()).toEqual(REMOVED);
    expect(existsSync(tree)).toBe(false);
    expect(git(web, "rev-parse", BRANCH)).toBe(head);
    expect(git(web, "worktree", "list", "--porcelain").match(/^worktree /gm)).toHaveLength(1);
  });

  it("leaves one with uncommitted files, also when your git settings hide new ones", async () => {
    git(web, "config", "status.showUntrackedFiles", "no");
    writeFileSync(join(tree, "notes.md"), "half done");
    expect(await archive()).toEqual({ stays: "1 file not committed" });
    expect(readFileSync(join(tree, "notes.md"), "utf8")).toBe("half done");
  });

  it("leaves one with commits that aren't pushed, and says both", async () => {
    commit(tree, "dates.ts");
    commit(tree, "zones.ts");
    expect(await archive()).toEqual({ stays: "2 commits not pushed" });
    writeFileSync(join(tree, "dates.ts"), "changed");
    expect(await archive()).toEqual({ stays: "1 file not committed, 2 commits not pushed" });
    expect(existsSync(tree)).toBe(true);
  });

  it("leaves one on no branch, whose commits nothing would keep", async () => {
    git(web, "remote", "remove", "origin");
    git(tree, "checkout", "-q", "--detach");
    commit(tree, "dates.ts");
    expect(await archive()).toEqual({ stays: "it is on no branch, so its commits could be lost" });
  });

  it("leaves one with an ignored file that is only there, not for what is built again or a copy", async () => {
    mkdirSync(join(tree, "node_modules"));
    writeFileSync(join(tree, "node_modules", "react.js"), "");
    writeFileSync(join(tree, "dev.log"), "");
    symlinkSync(join(web, "node_modules"), join(tree, ".env.link"));
    writeFileSync(join(tree, ".env"), "PORT=3000\n");
    writeFileSync(join(web, ".env"), "PORT=8080\n");
    expect(await archive()).toEqual({
      stays: "git ignores .env, and the repository's folder has no such copy",
    });
    writeFileSync(join(tree, ".env.test"), "PORT=3001\n");
    expect(await archive()).toEqual({
      stays: "git ignores .env and 1 more, and the repository's folder has no such copy",
    });
    rmSync(join(tree, ".env.test"));
    writeFileSync(join(web, ".env"), "PORT=3000\n");
    expect(await archive()).toEqual(REMOVED);
  });

  it("leaves one another session is in, whether it runs or not, and removes it with the last", async () => {
    mkdirSync(join(tree, "src"));
    expect(await archive(tree, [web, join(tree, "src")])).toEqual({ stays: "another session is in it" });
    expect(await archive(tree, [web, `${tree}-2`])).toEqual(REMOVED);
  });

  it("leaves one a session comes to while git is asked", async () => {
    const open = vi
      .fn((): string[] => [])
      .mockReturnValueOnce([])
      .mockReturnValue([tree]);
    expect(await worktrees.remove(tree, open)).toEqual({ stays: "another session is in it" });
    expect(existsSync(tree)).toBe(true);
  });

  it("leaves one a program still runs in, and waits for one that is ending", async () => {
    mkdirSync(join(tree, "src"));
    const server = await run(join(tree, "src"));
    expect(await archive()).toEqual({
      stays: expect.stringMatching(new RegExp(`\\(${server.pid}\\) still runs in it$`)),
    });
    setTimeout(() => server.kill("SIGKILL"), 300);
    expect(await archive()).toEqual(REMOVED);
    running = [];
  }, 15_000);

  it.skipIf(!existsSync("/usr/bin/lsof") && !existsSync("/usr/sbin/lsof"))(
    "asks lsof what runs there where there is no /proc, as on a Mac",
    async () => {
      const server = await run(tree);
      vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
      expect(await archive()).toEqual({ stays: expect.stringContaining(`(${server.pid}) still runs in it`) });
    },
    30_000,
  );

  it("touches no folder MoonVane didn't make: yours, a worktree of yours, one that only looks like its own", async () => {
    const yours = join(top, "code", "shop-web-next");
    git(web, "worktree", "add", "-q", "-b", "next", yours);
    const moved = join(root, "shop-web-00000000", "next");
    mkdirSync(dirname(moved));
    git(web, "worktree", "add", "-q", "-b", "next-2", moved);
    mkdirSync(join(tree, "src"));
    for (const folder of [web, yours, moved, dirname(tree), root, join(tree, "src"), join(top, "gone")])
      expect(await archive(folder)).toBeNull();
    for (const folder of [web, yours, moved, tree]) expect(existsSync(folder)).toBe(true);
  });

  it("says why when git won't, as for a worktree you locked, and has nothing to bring back then", async () => {
    git(web, "worktree", "lock", tree);
    expect(await archive()).toEqual({ stays: expect.stringContaining("locked") });
    expect(existsSync(tree)).toBe(true);
    rmSync(tree, { recursive: true });
    await worktrees.bringBack(tree);
    expect(existsSync(tree)).toBe(false);
  });
});

describe("bringing a worktree back", () => {
  it("puts it back where it was on its branch as that is now, once more trusted as MoonVane's", async () => {
    expect(await archive()).toEqual(REMOVED);
    git(web, "checkout", "-q", BRANCH);
    commit(web, "review.ts");
    git(web, "checkout", "-q", "main");
    await worktrees.bringBack(tree);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
    expect(git(tree, "status", "--porcelain")).toBe("");
    expect(existsSync(join(tree, "review.ts"))).toBe(true);
    expect(worktreeRepository(root, tree)).toBe(web);
    // It can go and come back again, and what is in it is left alone when it is there.
    git(tree, "push", "-q", "origin", BRANCH);
    expect(await archive()).toEqual(REMOVED);
    await worktrees.bringBack(tree);
    writeFileSync(join(tree, "review.ts"), "changed");
    await worktrees.bringBack(tree);
    expect(readFileSync(join(tree, "review.ts"), "utf8")).toBe("changed");
  });

  it("says whose it was while it is away", async () => {
    expect(await worktrees.removedOf(tree)).toBeNull();
    await archive();
    expect(await worktrees.removedOf(tree)).toBe(web);
    expect(await worktrees.removedOf(join(top, "code", "shop-api"))).toBeNull();
    await worktrees.bringBack(tree);
    expect(await worktrees.removedOf(tree)).toBeNull();
  });

  it("waits for a removal under way", async () => {
    const removed = archive();
    await worktrees.bringBack(tree);
    expect(await removed).toEqual(REMOVED);
    expect(git(tree, "branch", "--show-current")).toBe(BRANCH);
  });

  it("says why it can't: a branch that is gone or checked out elsewhere, a repository that is gone", async () => {
    await archive();
    git(web, "checkout", "-q", BRANCH);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(
      /removed when it was archived, and can't come back: .*shop-web/s,
    );
    expect(existsSync(tree)).toBe(false);
    git(web, "checkout", "-q", "main");
    git(web, "branch", "-q", "-D", BRANCH);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(`its branch ${BRANCH} is gone since`);
    renameSync(web, `${web}-old`);
    await expect(worktrees.bringBack(tree)).rejects.toThrow(`its repository ${web} is gone since`);
  });

  it("does nothing for any other folder that is gone", async () => {
    await worktrees.bringBack(join(top, "code", "shop-api"));
    await worktrees.bringBack(join(dirname(tree), "lanes-4215"));
    expect(existsSync(join(top, "code", "shop-api"))).toBe(false);
  });

  it("keeps its place from a branch that would get the same folder, until its own is gone", async () => {
    await archive();
    await expect(make("lanes-4211/date-filter")).rejects.toThrow(/is taken/);
    git(web, "branch", "-q", "-D", BRANCH);
    expect(await make("lanes-4211/date-filter")).toBe(tree);
    // The one before can't come back over it.
    rmSync(tree, { recursive: true });
    await worktrees.bringBack(tree);
    expect(existsSync(tree)).toBe(false);
  });
});
