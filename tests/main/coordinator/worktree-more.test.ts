import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultBranchOf, Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { Plans } from "../../../src/main/plans/plans.js";

vi.setConfig({ testTimeout: 30_000 });

let top: string;
let root: string;
let web: string;
let worktrees: Worktrees;

const none = () => [];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

function repo(path: string, branch = "main"): string {
  mkdirSync(path, { recursive: true });
  git(path, "init", "-q", "-b", branch);
  writeFileSync(join(path, "README.md"), "# Shop\n");
  git(path, "add", ".");
  git(path, "commit", "-q", "-m", "First");
  return path;
}

beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-wm2-")));
  root = join(top, "profile", "worktrees");
  web = repo(join(top, "code", "shop-web"));
  worktrees = new Worktrees(root);
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

describe("defaultBranchOf and worktrees from the default branch (plan WM2)", () => {
  it("reads default branch from origin/HEAD or falls back to main/master", async () => {
    expect(await defaultBranchOf(web)).toBe("main");
    const offer = await worktrees.offer(web);
    expect("cant" in offer ? null : offer.defaultBranch).toBe("main");

    const custom = repo(join(top, "code", "custom"), "trunk");
    expect(await defaultBranchOf(custom)).toBeNull();
  });

  it("branches from latest origin default branch when base is 'default', leaving local feature branch untouched", async () => {
    const bare = join(top, "origin.git");
    git(top, "init", "--bare", "-q", "-b", "main", bare);
    git(web, "remote", "add", "origin", bare);
    git(web, "push", "-q", "-u", "origin", "main");
    git(web, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");

    // Advance origin/main from another clone while local web sits on a feature branch.
    const peer = join(top, "peer");
    git(top, "clone", "-q", bare, peer);
    writeFileSync(join(peer, "from-origin.txt"), "latest main\n");
    git(peer, "add", ".");
    git(peer, "commit", "-q", "-m", "Advance main");
    git(peer, "push", "-q", "origin", "main");

    git(web, "checkout", "-q", "-b", "feature/wip");
    writeFileSync(join(web, "wip.txt"), "local wip\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Local wip");

    const fromDefault = await worktrees.makeFor(web, "Start fresh from main", none, "default");
    expect(existsSync(join(fromDefault, "from-origin.txt"))).toBe(true);
    expect(existsSync(join(fromDefault, "wip.txt"))).toBe(false);
    expect(git(web, "branch", "--show-current")).toBe("feature/wip");

    // Default ("head") still branches from the folder's current HEAD.
    const fromHead = await worktrees.makeFor(web, "Keep local branch", none, "head");
    expect(existsSync(join(fromHead, "wip.txt"))).toBe(true);
    expect(existsSync(join(fromHead, "from-origin.txt"))).toBe(false);
  });

  it("falls back to local default branch when there is no remote", async () => {
    git(web, "checkout", "-q", "-b", "feature/local");
    writeFileSync(join(web, "only-feature.txt"), "hi\n");
    git(web, "add", ".");
    git(web, "commit", "-q", "-m", "Feature");

    const dir = await worktrees.makeFor(web, "Clean task", none, "default");
    expect(existsSync(join(dir, "only-feature.txt"))).toBe(false);
  });
});

describe("checkoutBranch (plan WM2)", () => {
  it("switches the main checkout to an archived worktree's branch and refuses unsafe states", async () => {
    const bare = join(top, "origin.git");
    git(top, "init", "--bare", "-q", bare);
    git(web, "remote", "add", "origin", bare);
    git(web, "push", "-q", "-u", "origin", "main");

    const tree = await worktrees.makeFor(web, "Fix checkout flow", none);
    const branch = git(tree, "branch", "--show-current");
    writeFileSync(join(tree, "fix.txt"), "done\n");
    git(tree, "add", ".");
    git(tree, "commit", "-q", "-m", "Fix");
    git(tree, "push", "-q", "-u", "origin", branch);

    // While the worktree is still active, switching the main checkout to its branch is refused.
    await expect(worktrees.checkoutBranch(tree, branch)).rejects.toThrow(/already checked out/i);

    // Archive removes the worktree folder and keeps the branch.
    const ended = await worktrees.remove(tree, () => []);
    expect(ended).toEqual({ branch });
    expect(existsSync(tree)).toBe(false);

    // Dirty working tree in the main checkout is refused cleanly.
    writeFileSync(join(web, "README.md"), "# Uncommitted\n");
    await expect(worktrees.checkoutBranch(tree, branch)).rejects.toThrow(/uncommitted changes/i);
    git(web, "checkout", "--", "README.md");

    // Clean checkout switches to the archived worktree's branch.
    const switched = await worktrees.checkoutBranch(tree, branch);
    expect(switched).toEqual({ folder: web, branch });
    expect(git(web, "branch", "--show-current")).toBe(branch);
    expect(existsSync(join(web, "fix.txt"))).toBe(true);

    // Calling again when already on that branch succeeds idempotently.
    await expect(worktrees.checkoutBranch(tree, branch)).resolves.toEqual({ folder: web, branch });

    // Deleted branch is refused cleanly.
    git(web, "checkout", "-q", "main");
    git(web, "branch", "-D", branch);
    await expect(worktrees.checkoutBranch(tree, branch)).rejects.toThrow(/no longer exists/i);
  });
});

describe("Plans.run in a new worktree (plan WM2)", () => {
  it("creates a worktree, copies an untracked plan file into it, and starts phase 1 there", async () => {
    const planDir = join(web, "docs", "plans");
    mkdirSync(planDir, { recursive: true });
    const planFile = join(planDir, "checkout-refresh.md");
    writeFileSync(planFile, "# Checkout refresh\n\n## Phase 1: Wire backend\n- [ ] Do the work\n");

    const started: string[] = [];
    const plans = new Plans({
      file: join(top, "plans.json"),
      sessions: () => ({
        list: () => [],
        claudeSession: () => null,
        start: async (cwd) => {
          started.push(cwd);
          return "s1";
        },
        archive: async () => undefined,
        send: () => true,
      }),
      ask: async () => {
        throw new Error("unused");
      },
      pickPlan: async () => null,
      folder: (cwd) => cwd,
      yourPulls: () => null,
      phaseEnd: () => "ask",
      onPlanChanged: () => undefined,
      onPhaseLinked: () => undefined,
      onPhaseDone: () => undefined,
      onPhaseNext: () => undefined,
      onRunError: () => undefined,
      log: { path: join(top, "test.log"), info: () => undefined, warn: () => undefined, error: () => "err1" },
    });
    await plans.load();

    const result = await plans.run({ cwd: web, file: planFile, worktree: true }, null, [], (folder, words) =>
      worktrees.makeFor(folder, words, none),
    );
    expect(result?.id).toBe("s1");
    expect(started).toHaveLength(1);
    const tree = started[0] ?? "";
    expect(tree).not.toBe(web);
    expect(worktrees.isOne(tree)).toBe(true);
    const copiedPlan = join(tree, "docs", "plans", "checkout-refresh.md");
    expect(existsSync(copiedPlan)).toBe(true);
    expect(readFileSync(copiedPlan, "utf8")).toContain("Checkout refresh");

    await expect(
      plans.run({ cwd: web, file: planFile, session: "s1", worktree: true }, null, [], (folder, words) =>
        worktrees.makeFor(folder, words, none),
      ),
    ).rejects.toThrow(/open session/i);
  });
});
