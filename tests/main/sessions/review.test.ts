import { execFileSync } from "node:child_process";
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
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { hasStart, Reviews } from "../../../src/main/sessions/review.js";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "kladler-review-"));
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const paths = (files: { path: string }[]) => files.map((f) => f.path);

// A test runs up to 130 real git commands, which take longer than the default where other suites run beside it.
describe("Reviews", { timeout: 20_000 }, () => {
  it("keeps the start of your own pull request's session once its branch is checked out, and none of a read-only one or a coordinator", () => {
    const pull = { organization: "o", repositoryId: "r", id: 7, title: "t", repository: "web", source: "s" };
    const s: SessionInfo = { id: "1", cwd: "/p", state: "starting", startedAt: 0 };
    expect(hasStart(s)).toBe(true);
    expect(hasStart({ ...s, own: pull })).toBe(false);
    expect(hasStart({ ...s, own: pull, state: "running" })).toBe(true);
    expect(hasStart({ ...s, readOnly: true, state: "running" })).toBe(false);
    expect(hasStart({ ...s, coordinator: { mode: null, model: null }, state: "running" })).toBe(false);
  });

  it("shows the whole session from how the folder was when it started, not from the last commit", async () => {
    const cwd = repo();
    writeFileSync(join(cwd, "before.txt"), "the user's own work\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "claude.txt"), "Claude's work\n");
    // A restart under the same id must not move the start.
    await reviews.track("1", cwd);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
  });

  it("gives a session's changes as two trees, with new files and without what you had yourself", async () => {
    const cwd = repo();
    writeFileSync(join(cwd, "before.txt"), "the user's own work\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.txt"), "Claude's work\n");
    writeFileSync(join(cwd, "new.txt"), "Claude's own file\n");
    const { from, to } = await reviews.trees("1");
    expect(git(cwd, "diff", "--name-only", from, to)).toBe("a.txt\nnew.txt\n");
    await reviews.track("2", mkdtempSync(join(tmpdir(), "no-repo-")));
    await expect(reviews.trees("2")).rejects.toThrow();
    await expect(reviews.trees("3")).rejects.toThrow("No session 3");
  });

  it("shows This turn from where the latest turn started", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "first-turn.txt"), "1\n");
    await reviews.turnStarted("1");
    writeFileSync(join(cwd, "second-turn.txt"), "2\n");
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["second-turn.txt"]);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["first-turn.txt", "second-turn.txt"]);
    // A session that ran on through a restart says again that a turn runs.
    reviews.heard("1", { type: "turn" }, true);
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["second-turn.txt"]);
  });

  it("opens a changed file from the repository's root, also in a session started below it", async () => {
    const top = realpathSync(repo());
    const cwd = join(top, "packages", "shop");
    mkdirSync(cwd, { recursive: true });
    writeFileSync(join(cwd, "cart.js"), "1\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    const link = `antigravity-ide://file${join(cwd, "cart.js")}:1`;
    expect(await reviews.changeLink("1", "packages/shop/cart.js", 1)).toBe(link);
    const alias = join(realpathSync(mkdtempSync(join(tmpdir(), "kladler-alias-"))), "shop");
    symlinkSync(cwd, alias);
    await reviews.track("3", alias);
    expect(await reviews.changeLink("3", "packages/shop/cart.js", 1)).toBe(link);
    // A file the chat names is from the session's own folder.
    expect(reviews.editorLink("1", "cart.js", 1)).toBe(link);
    await expect(reviews.changeLink("1", "../elsewhere.js", 1)).rejects.toThrow("isn't a file in");
    await expect(reviews.changeLink("2", "a.txt", 1)).rejects.toThrow("No session 2");
  });

  it("keeps This turn and Since I looked on the last work when a turn changes nothing, as a question does", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "before.txt"), "0\n");
    await reviews.turnStarted("1");
    await reviews.lookedAway("1");
    writeFileSync(join(cwd, "work.txt"), "1\n");
    await reviews.sinceLooked("1");
    for (const _ of ["one question", "another"]) {
      await reviews.lookedAway("1");
      await reviews.turnStarted("1");
      await reviews.sinceLooked("1");
      expect(paths(await reviews.diff("1", "turn"))).toEqual(["work.txt"]);
      expect(paths(await reviews.diff("1", "looked"))).toEqual(["work.txt"]);
    }
    // Asked to change something after all, that is the turn to show.
    writeFileSync(join(cwd, "after.txt"), "2\n");
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["after.txt"]);
  });

  it("says who edited each file where others work in the folder, by its old name too, and asks from the scope's start", async () => {
    const cwd = repo();
    const since: (number | null)[] = [];
    let committed: ReadonlyMap<string, number> | undefined;
    const by: Record<string, { self: boolean; others: string[] }> = { "a.txt": { self: false, others: ["Refund"] } };
    const reviews = new Reviews(async (_id, at, files) => {
      since.push(at);
      committed = files;
      return (path) => by[path] ?? { self: false, others: [] };
    });
    const before = Math.floor(Date.now() / 1000) * 1000;
    await reviews.track("1", cwd);
    renameSync(join(cwd, "a.txt"), join(cwd, "b.txt"));
    const [file] = await reviews.diff("1", "session");
    expect(file).toMatchObject({ path: "b.txt", editors: { self: false, others: ["Refund"] } });
    // The session did nothing itself, so its row says nothing of the other's file.
    by["b.txt"] = { self: false, others: ["Refund"] };
    writeFileSync(join(cwd, "b.txt"), "a\nmore\n");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 0 });
    since.pop();
    await reviews.diff("1", "uncommitted");
    expect(since[0]).toBeGreaterThanOrEqual(before);
    expect(since[1]).toBeNull();
    // What was committed isn't in it, nor who edited it until then.
    const time = Number(git(cwd, "log", "-1", "--format=%ct")) * 1000;
    expect(committed?.get("a.txt")).toBe(time);
    await reviews.diff("1", "branch");
    expect(since[2]).toBe(time);
  });

  it("counts those outside the session's folder too, where the scope is the whole repository", async () => {
    const root = repo();
    const cwd = join(root, "app");
    mkdirSync(cwd);
    const parted = git(root, "rev-parse", "HEAD").trim();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(root, "top.txt"), "1\n");
    for (const scope of [{ parted }, "uncommitted"] as const) {
      expect(paths(await reviews.diff("1", scope))).toContain("top.txt");
      expect(await reviews.newer("1")).toBe(0);
      writeFileSync(join(root, "top.txt"), JSON.stringify(scope));
      expect(await reviews.newer("1")).toBe(1);
    }
    await reviews.diff("1", "session");
    expect(await reviews.newer("1")).toBe(0);
  });

  it("counts the files that changed after Review read them, committed or not", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "read.txt"), "1\n");
    expect(await reviews.newer("1")).toBe(0);
    await reviews.diff("1", "session");
    expect(await reviews.newer("1")).toBe(0);
    writeFileSync(join(cwd, "read.txt"), "2\n");
    writeFileSync(join(cwd, "new.txt"), "2\n");
    git(cwd, "add", "--all");
    git(cwd, "commit", "-q", "-m", "more");
    expect(await reviews.newer("1")).toBe(2);
    await reviews.diff("1", "session");
    expect(await reviews.newer("1")).toBe(0);
  });

  it("shows the folder as it was when Review began to read it, and counts an edit that lands meanwhile as newer", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.txt"), "read\n");
    writeFileSync(join(cwd, "z.txt"), "z\n");
    // git reads the files in order, so a filter on the last one can add a file that this read has already passed.
    writeFileSync(join(cwd, ".git", "info", "attributes"), "z.txt filter=late\n");
    git(cwd, "config", "filter.late.clean", "echo later > late.txt; cat");
    const files = await reviews.diff("1", "session");
    expect(existsSync(join(cwd, "late.txt"))).toBe(true);
    expect(paths(files)).toEqual(["a.txt", "z.txt"]);
    expect(await reviews.newer("1")).toBe(1);
  });

  it("shows an edit committed while Review reads the folder as added, not as removed", async () => {
    const cwd = repo();
    git(cwd, "checkout", "-q", "-b", "work");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "z.txt"), "z\n");
    // git reads z.txt last, and the commit lands before the tree is written.
    writeFileSync(join(cwd, ".git", "info", "attributes"), "z.txt filter=late\n");
    const commit = "git -c user.name=t -c user.email=t@t commit -q --allow-empty -m late";
    const late = `echo late > late.txt; unset GIT_INDEX_FILE; git -c filter.late.clean=cat add late.txt; ${commit}`;
    git(cwd, "config", "filter.late.clean", `if [ ! -e late.txt ]; then ${late}; fi; cat`);
    expect(paths(await reviews.diff("1", "uncommitted"))).toEqual(["z.txt"]);
    expect(git(cwd, "log", "-1", "--format=%s").trim()).toBe("late");
  });

  it("shows This turn from the turn that ran when Review began to read, though another starts meanwhile", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    await reviews.turnStarted("1");
    writeFileSync(join(cwd, "a.txt"), "first\n");
    const reading = reviews.diff("1", "turn");
    await reviews.turnStarted("1");
    expect(paths(await reading)).toEqual(["a.txt"]);
  });

  it("counts the lines added and removed since you looked, or since the session started", async () => {
    const cwd = repo();
    writeFileSync(join(cwd, ".gitignore"), "dist/\n");
    writeFileSync(join(cwd, ".gitattributes"), "schema.ts linguist-generated\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 0 });
    writeFileSync(join(cwd, "a.txt"), "b\nc\n");
    // A new file counts though git doesn't track it yet; an ignored one and a generated one don't.
    writeFileSync(join(cwd, "new.txt"), "1\n2\n3\n");
    mkdirSync(join(cwd, "dist"));
    writeFileSync(join(cwd, "dist", "out.js"), "built\n");
    writeFileSync(join(cwd, "schema.ts"), "generated\n".repeat(40));
    expect(await reviews.sinceLooked("1")).toEqual({ added: 5, removed: 1 });
    await reviews.lookedAway("1");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 0 });
    writeFileSync(join(cwd, "new.txt"), "1\n2\n");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 1 });
    // The whole session is still there to review.
    expect(paths(await reviews.diff("1", "session"))).toContain("a.txt");
  });

  it("can't count for a folder outside git, or a session it doesn't know", async () => {
    const reviews = new Reviews();
    await reviews.track("1", mkdtempSync(join(tmpdir(), "kladler-plain-")));
    await reviews.lookedAway("1");
    await expect(reviews.sinceLooked("1")).rejects.toThrow(/not a git repository/i);
    await expect(reviews.sinceLooked("2")).rejects.toThrow("No session 2 to review");
    await expect(reviews.lookedAway("2")).rejects.toThrow("No session 2 to review");
  });

  it("shows This turn from the session's start before its first turn", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.md"), "a\n");
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["a.md"]);
  });

  it("shows Since my review from the last review, and from the start before one", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "reviewed.txt"), "1\n");
    expect(paths(await reviews.diff("1", "review"))).toEqual(["reviewed.txt"]);
    await reviews.reviewed("1");
    writeFileSync(join(cwd, "after.txt"), "2\n");
    expect(paths(await reviews.diff("1", "review"))).toEqual(["after.txt"]);
  });

  it("still shows what Claude changed after Review read the folder, though you sent the review later", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "seen.txt"), "1\n");
    await reviews.diff("1", "review");
    writeFileSync(join(cwd, "unseen.txt"), "2\n");
    // Listing the changed files isn't looking at them.
    await reviews.changed("1");
    await reviews.reviewed("1");
    expect(paths(await reviews.diff("1", "review"))).toEqual(["unseen.txt"]);
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["unseen.txt"]);
  });

  it("fails a review it can't keep the folder for, and leaves the scopes as they were", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    renameSync(join(cwd, ".git"), join(cwd, "git-away"));
    await expect(reviews.reviewed("1")).rejects.toThrow(/not a git repository/i);
    renameSync(join(cwd, "git-away"), join(cwd, ".git"));
    writeFileSync(join(cwd, "new.txt"), "1\n");
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["new.txt"]);
  });

  it("shows Since I looked from your review until the row counts again", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "reviewed.txt"), "1\n");
    await reviews.sinceLooked("1");
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["reviewed.txt"]);
    // A count that was under way as the review went doesn't bring it back either.
    const counting = reviews.sinceLooked("1");
    await reviews.reviewed("1");
    await counting;
    // Committing what was reviewed doesn't bring it back.
    git(cwd, "add", "--all");
    git(cwd, "commit", "-q", "-m", "reviewed");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 0 });
    expect(await reviews.diff("1", "looked")).toEqual([]);
    await reviews.lookedAway("1");
    writeFileSync(join(cwd, "after.txt"), "2\n");
    await reviews.sinceLooked("1");
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["after.txt"]);
  });

  it("shows Since I looked from where the row's last count began, and from the start before one", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "seen.txt"), "1\n");
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["seen.txt"]);
    await reviews.lookedAway("1");
    writeFileSync(join(cwd, "after.txt"), "2\n");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 1, removed: 0 });
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["after.txt"]);
    // Looking away while you read the diff doesn't empty it, and a count of nothing leaves it too.
    await reviews.lookedAway("1");
    expect(await reviews.sinceLooked("1")).toEqual({ added: 0, removed: 0 });
    expect(paths(await reviews.diff("1", "looked"))).toEqual(["after.txt"]);
    // Looking away moves neither This turn nor Since my review.
    expect(paths(await reviews.diff("1", "review"))).toEqual(["after.txt", "seen.txt"]);
  });

  it("shows Branch vs main from where the branch left main", async () => {
    const cwd = repo();
    git(cwd, "switch", "-q", "-c", "feature");
    writeFileSync(join(cwd, "b.txt"), "b\n");
    git(cwd, "add", "b.txt");
    git(cwd, "commit", "-q", "-m", "b");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "c.txt"), "c\n");
    expect(paths(await reviews.diff("1", "branch"))).toEqual(["b.txt", "c.txt"]);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["c.txt"]);
  });

  it("shows Not committed from the last commit, without main or any commit too, and for the whole repository", async () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-review-"));
    git(root, "init", "-q", "-b", "trunk");
    const cwd = join(root, "app");
    mkdirSync(cwd);
    writeFileSync(join(root, "a.txt"), "a\n");
    const link = join(mkdtempSync(join(tmpdir(), "moonvane-link-")), "app");
    symlinkSync(cwd, link);
    const reviews = new Reviews();
    await reviews.track("1", link);
    expect(paths(await reviews.diff("1", "uncommitted"))).toEqual(["a.txt"]);
    git(root, "add", "--all");
    git(root, "commit", "-q", "-m", "a");
    expect(await reviews.diff("1", "uncommitted")).toEqual([]);
    writeFileSync(join(root, "b.txt"), "b\n");
    writeFileSync(join(cwd, "c.txt"), "c\n");
    expect(paths(await reviews.diff("1", "uncommitted"))).toEqual(["app/c.txt", "b.txt"]);
  });

  it("marks the files the folder's .gitattributes call generated, in every scope", async () => {
    const cwd = repo();
    git(cwd, "switch", "-q", "-c", "feature");
    writeFileSync(join(cwd, ".gitattributes"), "*.lock linguist-generated\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "deps.lock"), "x\n");
    const generated = (files: { path: string; generated?: boolean }[]) =>
      files.filter((f) => f.generated).map((f) => f.path);
    expect(generated(await reviews.diff("1", "session"))).toEqual(["deps.lock"]);
    expect(generated(await reviews.diff("1", "branch"))).toEqual(["deps.lock"]);
  });

  describe("when main moves", () => {
    /** A clone the session works in, and a colleague's clone that pushes to the same main. */
    function clones() {
      const origin = mkdtempSync(join(tmpdir(), "kladler-origin-"));
      git(origin, "init", "-q", "--bare", "-b", "main");
      const theirs = repo();
      writeFileSync(join(theirs, "shared.txt"), "1\n2\n3\n4\n5\n6\n7\n8\n9\n");
      commit(theirs, "shared");
      git(theirs, "push", "-q", origin, "main");
      git(theirs, "remote", "add", "origin", origin);
      const cwd = mkdtempSync(join(tmpdir(), "kladler-clone-"));
      git(cwd, "clone", "-q", origin, ".");
      return { cwd, theirs };
    }
    const commit = (cwd: string, message: string) => {
      git(cwd, "add", "--all");
      git(cwd, "commit", "-q", "-m", message);
    };
    const land = (theirs: string, files: Record<string, string>) => {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(theirs, name), text);
      commit(theirs, "someone else's work");
      git(theirs, "push", "-q", "origin", "main");
    };
    /** Merges the session's pushed `feature` branch into main, as a pull request does. */
    const merge = (theirs: string, how: "--squash" | "--no-ff") => {
      git(theirs, "fetch", "-q", "origin");
      git(theirs, "merge", "-q", how, "--no-commit", "origin/feature");
      commit(theirs, "the session's pull request");
      git(theirs, "push", "-q", "origin", "main");
    };

    it("leaves out what a pull brought in, also from a file the session changed, in every scope and the row's count", async () => {
      const { cwd, theirs } = clones();
      writeFileSync(join(cwd, "before.txt"), "the user's own work\n");
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      await reviews.turnStarted("1");
      await reviews.reviewed("1");
      await reviews.lookedAway("1");
      land(theirs, { "theirs.txt": "theirs\n", "shared.txt": "one\n2\n3\n4\n5\n6\n7\n8\n9\n" });
      git(cwd, "pull", "-q", "--ff-only");
      writeFileSync(join(cwd, "shared.txt"), "one\n2\n3\n4\n5\n6\n7\n8\nnine\n");
      expect(await reviews.sinceLooked("1")).toEqual({ added: 1, removed: 1 });
      for (const scope of ["session", "turn", "review", "looked"] as const) {
        const files = await reviews.diff("1", scope);
        expect(files.map((f) => [f.path, f.added, f.removed])).toEqual([["shared.txt", 1, 1]]);
      }
    });

    it("keeps This turn on the last work when main is pulled in around a question", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      await reviews.turnStarted("1");
      writeFileSync(join(cwd, "work.txt"), "1\n");
      const turn = async () => (await reviews.diff("1", "turn")).map((f) => f.path);
      for (const name of ["theirs.txt", "more.txt"]) {
        await reviews.turnStarted("1");
        land(theirs, { [name]: "theirs\n" });
        git(cwd, "pull", "-q", "--ff-only");
        expect(await turn()).toEqual(["work.txt"]);
      }
    });

    it("leaves out main merged into the session's branch, and keeps what the session committed there", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      git(cwd, "switch", "-q", "-c", "feature");
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "work");
      land(theirs, { "theirs.txt": "theirs\n" });
      git(cwd, "fetch", "-q");
      git(cwd, "merge", "-q", "--no-edit", "origin/main");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it.each(["--squash", "--no-ff"] as const)(
      "keeps the session's own work once its pull request is merged with %s and pulled back",
      async (how) => {
        const { cwd, theirs } = clones();
        const reviews = new Reviews();
        await reviews.track("1", cwd);
        git(cwd, "switch", "-q", "-c", "feature");
        writeFileSync(join(cwd, "reviewed.txt"), "1\n");
        commit(cwd, "first");
        await reviews.reviewed("1");
        writeFileSync(join(cwd, "after.txt"), "2\n");
        commit(cwd, "second");
        git(cwd, "push", "-q", "origin", "feature");
        land(theirs, { "earlier.txt": "theirs\n" });
        merge(theirs, how);
        land(theirs, { "later.txt": "theirs\n" });
        git(cwd, "switch", "-q", "main");
        git(cwd, "pull", "-q", "--ff-only");
        expect(paths(await reviews.diff("1", "session"))).toEqual(["after.txt", "reviewed.txt"]);
        expect(paths(await reviews.diff("1", "review"))).toEqual(["after.txt"]);
      },
    );

    it("keeps what the session committed on main itself and pushed", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      land(theirs, { "theirs.txt": "theirs\n" });
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "work");
      git(cwd, "pull", "-q", "--rebase");
      git(cwd, "push", "-q", "origin", "main");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it("leaves out main merged on main itself, once the merge is pushed too", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "work");
      land(theirs, { "theirs.txt": "theirs\n" });
      git(cwd, "pull", "-q", "--no-rebase", "--no-edit");
      git(cwd, "push", "-q", "origin", "main");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it("leaves out main merged into a branch whose pull request was squashed", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      git(cwd, "switch", "-q", "-c", "feature");
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "work");
      git(cwd, "push", "-q", "origin", "feature");
      merge(theirs, "--squash");
      land(theirs, { "first.txt": "theirs\n" });
      land(theirs, { "second.txt": "theirs\n" });
      git(cwd, "fetch", "-q");
      git(cwd, "merge", "-q", "--no-edit", "origin/main");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it("keeps a squashed branch whose last commit undid a file, whatever the user's log settings", async () => {
      const { cwd, theirs } = clones();
      git(cwd, "config", "log.showSignature", "true");
      git(cwd, "config", "log.diffMerges", "off");
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      git(cwd, "switch", "-q", "-c", "feature");
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      writeFileSync(join(cwd, "scratch.txt"), "1\n");
      commit(cwd, "work");
      git(cwd, "rm", "-q", "scratch.txt");
      commit(cwd, "tidy");
      git(cwd, "push", "-q", "origin", "feature");
      merge(theirs, "--squash");
      git(cwd, "switch", "-q", "main");
      git(cwd, "pull", "-q", "--ff-only");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it.each(["--squash", "--no-ff"] as const)(
      "keeps the session's work when someone else committed to its pull request too, merged with %s",
      async (how) => {
        const { cwd, theirs } = clones();
        const reviews = new Reviews();
        await reviews.track("1", cwd);
        git(cwd, "switch", "-q", "-c", "feature");
        writeFileSync(join(cwd, "claude.txt"), "1\n");
        commit(cwd, "work");
        git(cwd, "push", "-q", "origin", "feature");
        git(theirs, "fetch", "-q", "origin");
        git(theirs, "switch", "-q", "feature");
        writeFileSync(join(theirs, "bot.txt"), "formatted\n");
        commit(theirs, "format");
        git(theirs, "push", "-q", "origin", "feature");
        git(theirs, "switch", "-q", "main");
        merge(theirs, how);
        git(cwd, "switch", "-q", "main");
        git(cwd, "pull", "-q", "--ff-only");
        expect(paths(await reviews.diff("1", "session"))).toContain("claude.txt");
      },
    );

    it("keeps a pull request that was rebased onto main, though its commits change the same line", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      git(cwd, "switch", "-q", "-c", "feature");
      writeFileSync(join(cwd, "a.txt"), "one\n");
      commit(cwd, "first");
      writeFileSync(join(cwd, "a.txt"), "two\n");
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "second");
      git(cwd, "push", "-q", "origin", "feature");
      land(theirs, { "theirs.txt": "theirs\n" });
      git(theirs, "fetch", "-q", "origin");
      git(theirs, "cherry-pick", "origin/feature~1", "origin/feature");
      git(theirs, "push", "-q", "origin", "main");
      git(cwd, "switch", "-q", "main");
      git(cwd, "pull", "-q", "--ff-only");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["a.txt", "claude.txt"]);
    });

    it("shows everything where git keeps no record of what was committed here", async () => {
      const { cwd } = clones();
      git(cwd, "config", "core.logAllRefUpdates", "false");
      rmSync(join(cwd, ".git", "logs"), { recursive: true });
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      writeFileSync(join(cwd, "claude.txt"), "1\n");
      commit(cwd, "work");
      git(cwd, "push", "-q", "origin", "main");
      expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
    });

    it("leaves out a commit a cherry-pick only moved to", async () => {
      const { cwd, theirs } = clones();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      land(theirs, { "theirs.txt": "theirs\n" });
      git(cwd, "fetch", "-q");
      git(cwd, "cherry-pick", "--ff", "origin/main");
      expect(paths(await reviews.diff("1", "session"))).toEqual([]);
    });

    it("shows a file main renamed as renamed where the two clash", async () => {
      const { cwd, theirs } = clones();
      writeFileSync(join(cwd, "shared.txt"), "mine\n2\n3\n4\n5\n6\n7\n8\n9\n");
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      git(theirs, "mv", "shared.txt", "moved.txt");
      land(theirs, { "moved.txt": "theirs\n2\n3\n4\n5\n6\n7\n8\n9\n" });
      git(cwd, "checkout", "-q", "shared.txt");
      git(cwd, "pull", "-q", "--ff-only");
      const files = await reviews.diff("1", "session");
      expect(files.map((f) => [f.oldPath, f.path, f.added, f.removed])).toEqual([["shared.txt", "moved.txt", 1, 1]]);
    });

    it.each([".", "sub"])("shows a file whole where what came in clashes with the start, from %s", async (folder) => {
      const { cwd, theirs } = clones();
      mkdirSync(join(theirs, "sub"));
      land(theirs, { "sub/s.txt": "s\n" });
      git(cwd, "pull", "-q", "--ff-only");
      writeFileSync(join(cwd, "sub/s.txt"), "mine\n");
      const reviews = new Reviews();
      await reviews.track("1", join(cwd, folder));
      land(theirs, { "sub/s.txt": "theirs\n", "theirs.txt": "theirs\n" });
      git(cwd, "checkout", "-q", "sub/s.txt");
      git(cwd, "pull", "-q", "--ff-only");
      const [file, ...rest] = await reviews.diff("1", "session");
      expect(rest).toEqual([]);
      expect(file?.hunks[0]?.lines.map((l) => [l.kind, l.text])).toEqual([
        ["del", "mine"],
        ["add", "theirs"],
      ]);
    });
  });

  describe("for a rewind", () => {
    const begins = (id: string) => ({ type: "begins", id }) as const;

    it("lists what changed since a message, says what Claude didn't do alone, and puts back what you ask for", async () => {
      const cwd = repo();
      const by = { self: true, others: ["Refund"] };
      const reviews = new Reviews(async () => (path) => (path === "both.txt" ? by : { self: true, others: [] }));
      await reviews.track("1", cwd);
      writeFileSync(join(cwd, "both.txt"), "0\n");
      reviews.heard("1", begins("m1"));
      // The folder is kept as it was when Claude began.
      await reviews.sinceMessage("1", "m1");
      writeFileSync(join(cwd, "a.txt"), "Claude\n");
      writeFileSync(join(cwd, "both.txt"), "1\n");
      writeFileSync(join(cwd, "new.txt"), "Claude\n");
      reviews.heard("1", { type: "idle" });
      const done = await reviews.sinceMessage("1", "m1");
      expect(done?.files.map((f) => [f.path, f.outside, f.editors?.others])).toEqual([
        ["a.txt", false, []],
        ["both.txt", false, ["Refund"]],
        ["new.txt", false, []],
      ]);
      expect(Object.keys(done?.files[0] ?? {})).not.toContain("hunks");
      writeFileSync(join(cwd, "a.txt"), "Claude\nyou\n");
      const since = await reviews.sinceMessage("1", "m1");
      expect(since?.files.map((f) => f.outside)).toEqual([true, false, false]);

      await expect(reviews.putBack("1", "m1", ["new.txt"], String(done?.seen))).rejects.toThrow(/listed again/);
      await reviews.putBack("1", "m1", ["a.txt", "new.txt"], String(since?.seen));
      expect(readFileSync(join(cwd, "a.txt"), "utf8")).toBe("a\n");
      expect(existsSync(join(cwd, "new.txt"))).toBe(false);
      expect(readFileSync(join(cwd, "both.txt"), "utf8")).toBe("1\n");
    });

    it("knows the message by its id in the copy that a rewind goes on in", async () => {
      const cwd = repo();
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      reviews.heard("1", begins("m1"));
      await reviews.sinceMessage("1", "m1");
      writeFileSync(join(cwd, "a.txt"), "b\n");
      expect(await reviews.sinceMessage("1", "n1")).toBeNull();
      reviews.heard("1", { type: "copied", ids: [["m1", "n1"]] });
      expect(paths((await reviews.sinceMessage("1", "n1"))?.files ?? [])).toEqual(["a.txt"]);
    });

    it("leaves out a file that git only began to ignore since, which is still there", async () => {
      const cwd = repo();
      writeFileSync(join(cwd, ".env"), "was\n");
      const reviews = new Reviews();
      await reviews.track("1", cwd);
      reviews.heard("1", begins("m1"));
      await reviews.sinceMessage("1", "m1");
      writeFileSync(join(cwd, ".gitignore"), ".env\n");
      expect(paths((await reviews.sinceMessage("1", "m1"))?.files ?? [])).toEqual([".gitignore"]);
    });

    it("has nothing for a folder outside git, and errors on a session it doesn't track", async () => {
      const reviews = new Reviews();
      await reviews.track("1", mkdtempSync(join(tmpdir(), "kladler-plain-")));
      reviews.heard("1", begins("m1"));
      expect(await reviews.sinceMessage("1", "m1")).toBeNull();
      await expect(reviews.sinceMessage("2", "m1")).rejects.toThrow("No session 2 to rewind");
      await expect(reviews.putBack("2", "m1", [], "")).rejects.toThrow("No session 2 to rewind");
    });
  });

  it("lists the session's changed files by full path, also from a folder inside the repository", async () => {
    const root = repo();
    const cwd = join(root, "app");
    mkdirSync(cwd);
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "inner.txt"), "1\n");
    expect(await reviews.changed("1")).toEqual([{ file: join(cwd, "inner.txt"), path: "app/inner.txt" }]);
  });

  it("fails a diff, and only the diff, for a folder outside git", async () => {
    const reviews = new Reviews();
    await reviews.track("1", mkdtempSync(join(tmpdir(), "kladler-review-")));
    await expect(reviews.diff("1", "session")).rejects.toThrow(/not a git repository/);
  });

  it("reads a changed picture as it was and as it is from the session's repository", async () => {
    const cwd = repo();
    const was = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff]);
    const now = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xfe, 0x80]);
    writeFileSync(join(cwd, "a.png"), was);
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.png"), now);
    const [file] = await reviews.diff("1", "session");
    expect(await reviews.image("1", file?.oldBlob ?? "")).toBe(was.toString("base64"));
    expect(await reviews.image("1", file?.blob ?? "")).toBe(now.toString("base64"));
    expect(() => reviews.image("9", file?.blob ?? "")).toThrow("No session 9 to review");
  });

  it("reads a changed file's lines from the session's repository", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.txt"), "a\nb\n");
    const [file] = await reviews.diff("1", "session");
    expect(await reviews.lines("1", file?.blob ?? "")).toEqual(["a", "b"]);
    expect(() => reviews.lines("9", file?.blob ?? "")).toThrow("No session 9 to review");
  });

  it("finds the files that didn't change as Review read the folder, also from a folder inside the repository", async () => {
    const root = repo();
    const cwd = join(root, "app");
    mkdirSync(cwd);
    writeFileSync(join(cwd, "å b.txt"), "same\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    await reviews.diff("1", "session");
    // Claude goes on after that.
    writeFileSync(join(cwd, "å b.txt"), "other\n");
    const [same, folder, none] = await reviews.blobs("1", ["app/å b.txt", "app", "app/none.txt"]);
    expect(await reviews.lines("1", same ?? "")).toEqual(["same"]);
    expect([folder, none]).toEqual([null, null]);
    await expect(reviews.blobs("9", ["a.txt"])).rejects.toThrow("No session 9 to review");
  });

  it("errors on a session it doesn't track", async () => {
    await expect(new Reviews().diff("9", "session")).rejects.toThrow("No session 9 to review");
  });

  it("evicts archived or dropped sessions on prune while keeping active sessions intact", async () => {
    const cwd1 = repo();
    const cwd2 = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd1);
    await reviews.track("2", cwd2);
    writeFileSync(join(cwd1, "one.txt"), "1\n");
    writeFileSync(join(cwd2, "two.txt"), "2\n");

    reviews.prune(new Set(["2"]));

    await expect(reviews.diff("1", "session")).rejects.toThrow("No session 1 to review");
    expect(paths(await reviews.diff("2", "session"))).toEqual(["two.txt"]);

    // Tracking the same id again starts fresh from the folder's current state rather than the old snapshot.
    await reviews.track("1", cwd1);
    expect(paths(await reviews.diff("1", "session"))).toEqual([]);
  });
});
