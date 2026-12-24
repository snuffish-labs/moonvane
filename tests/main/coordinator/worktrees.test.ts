import { execFileSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Worktrees, worktreeRepository } from "../../../src/main/coordinator/worktrees.js";

let top: string;
let root: string;
let web: string;
let worktrees: Worktrees;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

function repo(path: string): string {
  mkdirSync(path, { recursive: true });
  git(path, "init", "-q", "-b", "main");
  writeFileSync(join(path, "README.md"), "# Shop\n");
  git(path, "add", ".");
  git(path, "commit", "-q", "-m", "First");
  return path;
}

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-worktrees-")));
  root = join(top, "profile", "worktrees");
  web = repo(join(top, "code", "shop-web"));
  worktrees = new Worktrees(root);
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

const wanted = (name: string, branch: string, folder = web) => ({ name, branch, folder });
/** What a start leaves: the branches but main, and the worktrees but the main checkout. */
const left = () => ({
  branches: git(web, "branch", "--format=%(refname:short)")
    .split("\n")
    .filter((b) => b !== "main"),
  worktrees:
    git(web, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree ")).length - 1,
});
const make = (list: ReturnType<typeof wanted>[]) => worktrees.make(list, () => undefined);
const NOTHING = { branches: [], worktrees: 0 };

describe("making worktrees", () => {
  it("makes one each on a new branch at the folder's HEAD, in the profile, by repository and branch", async () => {
    git(web, "config", "branch.autoSetupMerge", "always");
    const made = await make([
      wanted("Date filter", "lanes/4211-date-filter"),
      wanted("Timeouts", "lanes/4215-timeouts"),
    ]);
    expect(made.map((m) => basename(m.folder))).toEqual(["lanes-4211-date-filter", "lanes-4215-timeouts"]);
    for (const { folder, branch } of made) {
      expect(dirname(dirname(folder))).toBe(root);
      expect(basename(dirname(folder))).toMatch(/^shop-web-[0-9a-f]{8}$/);
      expect(git(folder, "branch", "--show-current")).toBe(branch);
      expect(git(folder, "rev-parse", "HEAD")).toBe(git(web, "rev-parse", "HEAD"));
      // Nothing to follow, or a plain push from it could go to the branch it started from.
      expect(git(folder, "for-each-ref", "--format=%(upstream)", `refs/heads/${branch}`)).toBe("");
    }
    // A repository of the same name elsewhere keeps its own.
    const [other] = await make([wanted("Date filter", "lanes/4211-date-filter", repo(join(top, "old", "shop-web")))]);
    expect(other?.folder).not.toBe(made[0]?.folder);
  });

  it("branches from the HEAD of the folder it is given, not the main checkout's", async () => {
    const tree = join(top, "code", "shop-web-next");
    git(web, "worktree", "add", "-q", "-b", "next", tree);
    git(tree, "commit", "-q", "--allow-empty", "-m", "Second");
    const [made] = await make([wanted("Date filter", "lanes/4211", tree)]);
    expect(git(made?.folder ?? "", "rev-parse", "HEAD")).toBe(git(tree, "rev-parse", "HEAD"));
  });

  it("makes none when one can't be made, and says which and why", async () => {
    git(web, "branch", "taken");
    git(web, "branch", "lanes-old");
    git(web, "switch", "-q", "-c", "before");
    git(web, "switch", "-q", "main");
    const plain = join(top, "plain");
    mkdirSync(plain);
    const empty = join(top, "empty");
    mkdirSync(empty);
    git(empty, "init", "-q");
    const kept = left();
    const cases: [ReturnType<typeof wanted>, RegExp][] = [
      [wanted("Timeouts", "taken"), /^Timeouts: There is already a branch taken\.$/],
      [wanted("Timeouts", "Taken"), /beside taken/],
      [wanted("Timeouts", "taken/4215"), /beside taken/],
      [wanted("Timeouts", "bad name"), /^Timeouts: "bad name" can't be a branch's name\.$/],
      [wanted("Timeouts", "--force"), /can't be a branch's name/],
      [wanted("Timeouts", "../../out"), /can't be a branch's name/],
      // The branch checked out before this one: a name git would take, and turn into another.
      [wanted("Timeouts", "@{-1}"), /can't be a branch's name/],
      [wanted("Timeouts", "lanes/4211"), /clashes with lanes\/4211, the branch of Date filter/],
      [wanted("Timeouts", "lanes/4211/b"), /clashes with lanes\/4211, the branch of Date filter/],
      [wanted("Timeouts", "lanes-4211"), /The folder for its branch, .*lanes-4211, is taken/],
      [wanted("Timeouts", "lanes/4215", plain), /^Timeouts: .*plain isn't a git checkout/],
      [wanted("Timeouts", "lanes/4215", join(top, "gone")), /isn't a git checkout/],
      [wanted("Timeouts", "lanes/4215", empty), /empty has no commit to branch from yet/],
    ];
    for (const [second, why] of cases) {
      await expect(make([wanted("Date filter", "lanes/4211"), second])).rejects.toThrow(why);
      expect(left()).toEqual(kept);
    }
    expect(existsSync(root)).toBe(false);
  }, 30_000);

  /** The second checkout can't write its files, as when a large file's server goes away; `then` runs as it fails. */
  function failSecond(then = "true"): void {
    const count = join(top, "count");
    const filter = join(top, "filter.sh");
    const run = `echo x >> "${count}"\nif [ $(wc -l < "${count}") -eq 2 ]; then ${then}; exit 1; fi\ncat`;
    writeFileSync(filter, `#!/bin/sh\n${run}\n`);
    chmodSync(filter, 0o755);
    writeFileSync(join(web, ".gitattributes"), "*.big filter=big\n");
    writeFileSync(join(web, "a.big"), "big\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Big");
    git(web, "config", "filter.big.smudge", filter);
    git(web, "config", "filter.big.required", "true");
  }
  const three = () => [wanted("One", "lanes/1"), wanted("Two", "lanes/2"), wanted("Three", "lanes/3")];

  it("takes back what it made when git fails on a later one, so the same start works afterwards", async () => {
    failSecond();
    await expect(make(three())).rejects.toThrow(/^Two: git read-tree failed in .*a\.big/s);
    expect(left()).toEqual(NOTHING);
    expect(readdirSync(join(root, readdirSync(root)[0] ?? ""))).toEqual([]);
    expect(await make(three())).toHaveLength(3);
  });

  it("says what it couldn't take back", async () => {
    failSecond(`git -C "${web}" worktree lock "$(echo "${root}"/*/lanes-1)"`);
    await expect(make(three())).rejects.toThrow(/^Two: .*couldn't take back .*locked/s);
    expect(left()).toEqual({ branches: ["lanes/1"], worktrees: 1 });
  });

  it("takes back what it made when they are no longer wanted, and when MoonVane quits meanwhile", async () => {
    const gone = () => {
      throw new Error("Archived");
    };
    await expect(worktrees.make(three(), gone)).rejects.toThrow("Archived");
    expect(left()).toEqual(NOTHING);
    // It quits while the second one's files are written, which would never end.
    const waits = join(top, "waits");
    failSecond(`touch "${waits}"; exec sleep 60`);
    const making = expect(make(three())).rejects.toThrow("Two: MoonVane is quitting, so nothing started.");
    await vi.waitFor(() => expect(existsSync(waits)).toBe(true), { timeout: 10_000 });
    await worktrees.stop();
    await making;
    expect(left()).toEqual(NOTHING);
    expect(readdirSync(join(root, readdirSync(root)[0] ?? ""))).toEqual([]);
  });

  it("leaves nothing however early in a start MoonVane quits", async () => {
    for (let ms = 0; ms < 40; ms += 2) {
      const quits = new Worktrees(root);
      const making = quits.make([wanted("One", "lanes/1")], () => undefined).catch((err: Error) => err.message);
      await new Promise((r) => setTimeout(r, ms));
      await quits.stop();
      const made = await making;
      // On a fast machine it can be there before the quit; anything else is a start that left nothing.
      if (Array.isArray(made)) break;
      expect(made).toBe("One: MoonVane is quitting, so nothing started.");
      expect(left()).toEqual(NOTHING);
    }
  }, 30_000);

  it("writes the files without the branch's lock, which a git stopped as it takes it would leave behind", async () => {
    // Someone else holds the lock while the files are written, so a git that wants it fails.
    const filter = join(top, "lock.sh");
    writeFileSync(filter, `#!/bin/sh\ntouch "${join(web, ".git", "refs", "heads", "lanes", "1.lock")}"\ncat\n`);
    chmodSync(filter, 0o755);
    writeFileSync(join(web, ".gitattributes"), "*.big filter=big\n");
    writeFileSync(join(web, "a.big"), "big\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Big");
    git(web, "config", "filter.big.smudge", filter);
    const [made] = await make([wanted("One", "lanes/1")]);
    expect(readFileSync(join(made?.folder ?? "", "a.big"), "utf8")).toBe("big\n");
    expect(existsSync(join(web, ".git", "refs", "heads", "lanes", "1.lock"))).toBe(true);
    expect(git(made?.folder ?? "", "status", "--porcelain")).toBe("");
  });

  it("makes one of a repository with a submodule, also when git goes into those by itself", async () => {
    git(web, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo(join(top, "code", "kit")), "kit");
    git(web, "commit", "-q", "-m", "Kit");
    git(web, "config", "submodule.recurse", "true");
    const [made] = await make([wanted("Date filter", "lanes/4211")]);
    expect(readdirSync(made?.folder ?? "").sort()).toEqual([".git", ".gitmodules", "README.md", "kit"]);
    expect(git(made?.folder ?? "", "status", "--porcelain")).toBe("");
  });

  it("refuses a submodule, whose worktrees couldn't be told to be its own", async () => {
    git(web, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo(join(top, "code", "kit")), "kit");
    await expect(make([wanted("Date filter", "lanes/4211", join(web, "kit"))])).rejects.toThrow(
      /kit keeps its git folder elsewhere, as a submodule does/,
    );
  });

  it("runs neither the repository's hooks nor its file monitor", async () => {
    const ran = join(top, "ran");
    const hook = join(web, ".git", "hooks", "post-checkout");
    writeFileSync(hook, `#!/bin/sh\ntouch "${ran}"\n`);
    chmodSync(hook, 0o755);
    git(web, "config", "core.fsmonitor", hook);
    await make([wanted("Date filter", "lanes/4211")]);
    expect(existsSync(ran)).toBe(false);
  });

  it("makes one start's at a time, so a second for the same branch is refused and the first one's stay", async () => {
    const [first, second] = await Promise.allSettled([
      make([wanted("Date filter", "lanes/4211"), wanted("Timeouts", "lanes/4215")]),
      make([wanted("Again", "lanes/4215")]),
    ]);
    expect(first.status).toBe("fulfilled");
    expect(second).toMatchObject({ reason: { message: "Again: There is already a branch lanes/4215." } });
    expect(left()).toEqual({ branches: ["lanes/4211", "lanes/4215"], worktrees: 2 });
    // One that failed doesn't hold up the next.
    expect(await make([wanted("Again", "lanes/4220")])).toHaveLength(1);
  });
});

describe("whose worktree a folder is", () => {
  async function made() {
    const [one] = await make([wanted("Date filter", "lanes/4211")]);
    return one?.folder ?? "";
  }

  it("is its repository for one MoonVane made, also through a link to the profile", async () => {
    const tree = await made();
    expect(worktreeRepository(root, tree)).toBe(web);
    symlinkSync(join(top, "profile"), join(top, "link"));
    expect(worktreeRepository(join(top, "link", "worktrees"), join(top, "link", tree.slice(root.length - 9)))).toBe(
      web,
    );
  });

  it("is none for a folder MoonVane didn't make", async () => {
    const tree = await made();
    const lanes = dirname(tree);
    const yours = join(top, "code", "yours");
    git(web, "worktree", "add", "-q", "-b", "yours", yours);
    // One of another repository, put where this one's go.
    const api = repo(join(top, "code", "shop-api"));
    const stray = join(lanes, "stray");
    git(api, "worktree", "add", "-q", "-b", "stray", stray);
    const plain = join(lanes, "plain");
    mkdirSync(plain);
    // It has this repository's `.git` file, but git lists only the folder it was copied from.
    const copy = join(lanes, "copy");
    cpSync(tree, copy, { recursive: true });
    const link = join(lanes, "link");
    symlinkSync(yours, link);
    const inside = join(tree, "src");
    mkdirSync(inside);
    const clone = join(lanes, "clone");
    git(top, "clone", "-q", web, clone);
    for (const folder of [web, yours, stray, plain, copy, link, inside, clone, join(lanes, "gone"), root, "/"])
      expect([folder, worktreeRepository(root, folder)]).toEqual([folder, null]);
    expect(worktreeRepository(root, tree)).toBe(web);
  });

  it("is none once its .git file names another repository, or its own is gone", async () => {
    const tree = await made();
    const api = repo(join(top, "code", "shop-api"));
    const apiTree = join(top, "api-tree");
    git(api, "worktree", "add", "-q", "-b", "lane", apiTree);
    const before = readFileSync(join(tree, ".git"));
    writeFileSync(join(tree, ".git"), readFileSync(join(apiTree, ".git")));
    expect(worktreeRepository(root, tree)).toBeNull();
    writeFileSync(join(tree, ".git"), before);
    expect(worktreeRepository(root, tree)).toBe(web);
    renameSync(web, `${web}-moved`);
    expect(worktreeRepository(root, tree)).toBeNull();
  });
});
