import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Forecasts } from "../../../src/main/sessions/forecast.js";
import { LandsOnFile } from "../../../src/main/sessions/lands-on.js";
import { Reviews } from "../../../src/main/sessions/review.js";
import type { LandsOn, SessionInfo, WouldConflict } from "../../../src/main/sessions/sessions.js";

// A forecast is some thirty runs of git, and a test waits for a few of them.
vi.setConfig({ testTimeout: 30_000 });

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-forecast-")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** A repository with a few files committed, and a worktree of it per name, each on a branch of its own. */
function repo(...worktrees: string[]): string[] {
  const main = join(root, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "needs-you.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "sidebar.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "schema.ts"), "generated\n");
  writeFileSync(join(main, ".gitattributes"), "schema.ts linguist-generated\n");
  git(main, "add", "--all");
  git(main, "commit", "-q", "-m", "start");
  for (const name of worktrees) git(main, "worktree", "add", "-q", join(root, name), "-b", name);
  return [main, ...worktrees.map((name) => join(root, name))];
}

/** What a row was told, without where the two parted, which `parted` keeps. */
type Told = { files: string[]; session?: string; branch?: string; pull?: number };

/** Sessions by id in their folders, and what their rows were last told. */
function setup(folders: Record<string, string>, more: Record<string, Partial<SessionInfo>> = {}) {
  let sessions = Object.entries(folders).map(
    ([id, cwd]): SessionInfo => ({ id, cwd, state: "running", startedAt: 0, ...more[id] }),
  );
  const rows = new Map<string, Told[]>();
  /** Where each session parted from what it would conflict with, line by line. */
  const parted = new Map<string, string[]>();
  const failed = vi.fn();
  const chosen = new LandsOnFile(join(root, "lands-on.json"));
  chosen.load();
  let told = 0;
  /** What each session would conflict with, each time a forecast was over. */
  const found: Record<string, Told[]>[] = [];
  const forecasts = new Forecasts({
    sessions: () => sessions,
    note: (id, clashes) => {
      if (id === "1") told += 1;
      parted.set(
        id,
        (clashes ?? []).map((c) => c.parted),
      );
      const line = clashes?.map(({ parted: _, ...rest }: WouldConflict): Told => rest);
      if (line) rows.set(id, line);
      else rows.delete(id);
    },
    chosen,
    noteLandsOn: (id, landsOn) => {
      const { landsOn: _, ...info } = sessions.find((s) => s.id === id) ?? {
        id,
        cwd: "",
        state: "stopped",
        startedAt: 0,
      };
      sessions = sessions.map((s) => (s.id === id ? { ...info, ...(landsOn && { landsOn }) } : s));
    },
    compared: () => void found.push(Object.fromEntries(rows)),
    failed,
  });
  forecasts.track(sessions);
  // Each forecast is some thirty runs of git, which takes a while beside the rest of the suite.
  const said = (expected: Record<string, Told[]>) =>
    vi.waitFor(() => expect(Object.fromEntries(rows)).toEqual(expected), { timeout: 10_000 });
  /** Resolves once `times` forecasts have ended, since each one tells every row, also of no conflict. */
  const compared = (times: number) => vi.waitFor(() => expect(told).toBe(times), { timeout: 10_000 });
  const archive = (id: string) => {
    sessions = sessions.filter((s) => s.id !== id);
    rows.delete(id);
    forecasts.track(sessions);
  };
  /** Main's list changes one session, as when it stops or is brought up elsewhere. */
  const change = (id: string, to: Partial<SessionInfo>) => {
    sessions = sessions.map((s) => (s.id === id ? { ...s, ...to } : s));
    forecasts.track(sessions);
  };
  const start = (id: string, cwd: string) => {
    sessions = [...sessions, { id, cwd, state: "running", startedAt: 0 }];
    forecasts.track(sessions);
  };
  /** Where each session's branch lands, for those with something to choose. */
  const lands = (): Record<string, LandsOn> =>
    Object.fromEntries(sessions.flatMap((s) => (s.landsOn ? [[s.id, s.landsOn]] : [])));
  return { forecasts, failed, found, parted, said, compared, archive, change, start, lands };
}

describe("which sessions' work would conflict", () => {
  it("marks both sessions when their folders change the same lines, committed or not, and clears when one gives way", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    const { forecasts, said, failed } = setup({ "1": a, "2": b, "3": main });
    // Not committed in one, committed in the other, and a new file both made.
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    git(b, "commit", "-q", "-am", "b");
    writeFileSync(join(a, "new.ts"), "a\n");
    writeFileSync(join(b, "new.ts"), "b\n");
    forecasts.turnEnded("2");
    await said({
      "1": [{ session: "2", files: ["needs-you.ts", "new.ts"] }],
      "2": [{ session: "1", files: ["needs-you.ts", "new.ts"] }],
    });
    writeFileSync(join(a, "needs-you.ts"), "one\nB\nthree\n");
    rmSync(join(a, "new.ts"));
    forecasts.turnEnded("1");
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("says that it is over once every session has what it found, also when that is what it was", async () => {
    const [, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, found } = setup({ "1": a, "2": b });
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    const both = {
      "1": [{ session: "2", files: ["needs-you.ts"] }],
      "2": [{ session: "1", files: ["needs-you.ts"] }],
    };
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(found).toEqual([both]), { timeout: 10_000 });
    forecasts.turnEnded("2");
    await vi.waitFor(() => expect(found).toEqual([both, both]), { timeout: 10_000 });
  });

  it("says where the two parted, from which Review holds the file, also when the branch's own changes lack it", async () => {
    const [main, a] = repo("a") as [string, string];
    const start = git(main, "rev-parse", "HEAD").trim();
    // One session committed on main itself. The other works in a folder below the top, and changed the file outside it.
    writeFileSync(join(main, "needs-you.ts"), "one\nMAIN\nthree\n");
    git(main, "commit", "-q", "-am", "On main itself");
    const below = join(a, "app");
    mkdirSync(below);
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    const { said, parted } = setup({ "1": main, "2": below });
    await said({
      "1": [{ session: "2", files: ["needs-you.ts"] }],
      "2": [
        { session: "1", files: ["needs-you.ts"] },
        { branch: "main", files: ["needs-you.ts"] },
      ],
    });
    expect(Object.fromEntries(parted)).toEqual({ "1": [start], "2": [start, start] });
    const reviews = new Reviews();
    await Promise.all([reviews.track("1", main), reviews.track("2", below)]);
    const paths = async (id: string, scope: Parameters<Reviews["diff"]>[1]) =>
      (await reviews.diff(id, scope)).map((f) => f.path);
    for (const id of ["1", "2"]) {
      expect(await paths(id, "branch")).toEqual([]);
      expect(await paths(id, { parted: start })).toEqual(["needs-you.ts"]);
    }
  });

  it("marks no session while only one has changed a line", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    const { said, compared } = setup({ "1": a, "2": b, "3": main });
    await compared(1);
    await said({});
  });

  it("leaves edits to different files and to different lines of one file alone", async () => {
    const [, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, failed, compared } = setup({ "1": a, "2": b });
    writeFileSync(join(a, "needs-you.ts"), "ONE\ntwo\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\ntwo\nTHREE\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("doesn't count a generated file, compare sessions that share a folder, or a session that only reads", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, compared } = setup({ "1": a, "2": a, "3": main, "4": b }, { "4": { readOnly: true } });
    writeFileSync(join(a, "schema.ts"), "a\n");
    writeFileSync(join(main, "schema.ts"), "main\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    // Both sessions of the shared folder conflict with the session in the other one.
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("3");
    await said({
      "1": [{ session: "3", files: ["sidebar.ts"] }],
      "2": [{ session: "3", files: ["sidebar.ts"] }],
      "3": [
        { session: "1", files: ["sidebar.ts"] },
        { session: "2", files: ["sidebar.ts"] },
      ],
    });
  });

  it("takes an archived session off the other's row, and keeps repositories apart", async () => {
    const [main, a] = repo("a") as [string, string];
    const other = join(root, "other");
    mkdirSync(other);
    git(other, "init", "-q", "-b", "main");
    writeFileSync(join(other, "sidebar.ts"), "other\n");
    git(other, "add", "--all");
    git(other, "commit", "-q", "-m", "start");
    const { forecasts, said, archive } = setup({ "1": a, "2": main, "3": other });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    forecasts.turnEnded("3");
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    archive("2");
    await said({});
  });

  it("compares at the first list, as after a launch, and again when a session joins or stops being compared", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { said, change, start } = setup({ "1": a, "2": main });
    const both = { "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] };
    await said(both);
    start("3", main);
    await said({
      "1": [...both["1"], { session: "3", files: ["sidebar.ts"] }],
      "2": both["2"],
      "3": both["2"],
    });
    // Your own pull request's session, stopped: its folder is no longer compared, and its own line goes too.
    change("2", { own: { organization: "o", repositoryId: "r", repository: "r", source: "b", id: 1, title: "t" } });
    change("2", { state: "stopped" });
    await said({ "1": [{ session: "3", files: ["sidebar.ts"] }], "3": [{ session: "1", files: ["sidebar.ts"] }] });
  });

  it("goes on past a branch with no history in common or no commit", async () => {
    const [main, a, pages] = repo("a", "pages") as [string, string, string];
    git(pages, "checkout", "-q", "--orphan", "gh-pages");
    git(pages, "rm", "-rfq", ".");
    writeFileSync(join(pages, "sidebar.ts"), "pages\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    git(pages, "add", "--all");
    git(pages, "commit", "-q", "-m", "pages");
    // And a branch with no commit yet, which has nothing to merge from.
    git(main, "worktree", "add", "-q", join(root, "fresh"), "-b", "fresh");
    git(join(root, "fresh"), "checkout", "-q", "--orphan", "docs");
    const { said, failed } = setup({ "1": a, "2": main, "3": pages, "4": join(root, "fresh") });
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    expect(failed).not.toHaveBeenCalled();
  });

  it("writes nothing new for folders that didn't change", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { forecasts, compared } = setup({ "1": a, "2": main });
    await compared(1);
    const objects = () => git(main, "count-objects");
    const before = objects();
    forecasts.turnEnded("1");
    forecasts.turnEnded("2");
    await compared(2);
    expect(objects()).toBe(before);
  });

  it("compares again once you commit in a terminal, with no turn that ended (SS12)", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    const { forecasts, said, compared } = setup({ "1": a, "2": b, "3": main });
    await said({ "1": [{ session: "2", files: ["needs-you.ts"] }], "2": [{ session: "1", files: ["needs-you.ts"] }] });
    await compared(1);
    forecasts.look();
    writeFileSync(join(a, "needs-you.ts"), "one\nB\nthree\n");
    git(a, "commit", "-q", "-am", "Take b's line");
    await vi.waitFor(
      () => {
        forecasts.look();
        return said({});
      },
      { timeout: 8000 },
    );
    // Nothing moved since, so nothing is compared.
    await compared(2);
    forecasts.look();
    await new Promise((done) => setTimeout(done, 200));
    await compared(2);
  });

  it("marks a session whose work would conflict with the branch it lands on, with the pull request that moved it", async () => {
    const [main, a] = repo("a") as [string, string];
    const { forecasts, said, failed, compared } = setup({ "1": a });
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    writeFileSync(join(a, "schema.ts"), "a\n");
    forecasts.turnEnded("1");
    await compared(1);
    await said({});
    // main moves: a pull request merged with a merge commit changes the same line, and a generated file that doesn't
    // count.
    const merge = (branch: string, subject: string, text: string) => {
      git(main, "checkout", "-q", "-b", branch);
      writeFileSync(join(main, "needs-you.ts"), text);
      writeFileSync(join(main, "schema.ts"), `${branch}\n`);
      git(main, "commit", "-q", "-am", "Work on the branch");
      git(main, "checkout", "-q", "main");
      git(main, "merge", "-q", "--no-ff", branch, "-m", subject);
    };
    merge("groups", "Merged PR 214: Count the groups", "one\nMAIN\nthree\n");
    forecasts.turnEnded("1");
    await said({ "1": [{ branch: "main", pull: 214, files: ["needs-you.ts"] }] });
    // Later ones to other lines of the file, or to another file, aren't what the work collides with.
    const far = "one\nMAIN\nthree\nfour\nfive\nsix\n";
    merge("more", "Merge pull request #215 from me/more", far);
    writeFileSync(join(main, "needs-you.ts"), `${far}seven\n`);
    git(main, "commit", "-q", "-am", "Add a seventh (#216)");
    writeFileSync(join(main, "needs-you.ts"), `${far}seven\neight\n`);
    git(main, "commit", "-q", "-am", "Add an eighth");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    git(main, "commit", "-q", "-am", "Merged PR 217: Restyle the sidebar");
    forecasts.turnEnded("1");
    await compared(3);
    await said({ "1": [{ branch: "main", pull: 214, files: ["needs-you.ts"] }] });
    // The branch takes main in and settles the file: nothing is left to say.
    git(a, "checkout", "-q", "--", "schema.ts");
    writeFileSync(join(a, "needs-you.ts"), `${far}seven\neight\n`);
    forecasts.turnEnded("1");
    await said({});
    expect(failed).not.toHaveBeenCalled();
  }, 20_000);

  it.each([
    ["Rename the second (#215)", 215],
    ["Merge pull request #216 from me/second", 216],
    ["Rename the second", undefined],
  ])(
    "names the pull request the work collides with, which %s is, among older and newer ones",
    async (subject, pull) => {
      const [main, a] = repo("a") as [string, string];
      const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`);
      const land = (line: number, message: string) => {
        lines[line] += " main";
        writeFileSync(join(main, "needs-you.ts"), `${lines.join("\n")}\n`);
        git(main, "commit", "-q", "-am", message);
      };
      land(0, "Fill the file (#201)");
      git(a, "merge", "-q", "--ff-only", "main");
      writeFileSync(join(a, "needs-you.ts"), `${lines.map((l, i) => (i === 20 ? "mine" : l)).join("\n")}\n`);
      land(5, "Before it (#202)");
      land(10, "Before it too (#203)");
      land(20, subject);
      land(30, "After it (#204)");
      land(35, "After it too (#205)");
      const { said, failed } = setup({ "1": a });
      await said({ "1": [{ branch: "main", ...(pull ? { pull } : {}), files: ["needs-you.ts"] }] });
      expect(failed).not.toHaveBeenCalled();
    },
  );

  it("names no pull request whose conflict was settled when main took the branch in", async () => {
    const [main, a] = repo("a") as [string, string];
    const lines = Array.from({ length: 60 }, (_, i) => `line ${i}`);
    const write = (cwd: string, line: number, text: string, from = lines) =>
      writeFileSync(join(cwd, "needs-you.ts"), `${from.map((l, i) => (i === line ? text : l)).join("\n")}\n`);
    const land = (line: number, message: string) => {
      lines[line] = `main ${line}`;
      write(main, -1, "");
      git(main, "commit", "-q", "-am", message);
    };
    write(main, -1, "");
    git(main, "commit", "-q", "-am", "Fill the file");
    git(a, "merge", "-q", "--ff-only", "main");
    const own = lines.map((l, i) => (i === 20 ? "mine" : l));
    write(a, -1, "", own);
    git(a, "commit", "-q", "-am", "Change line 20");
    land(20, "Change it too (#201)");
    land(5, "Another line (#202)");
    land(35, "And another (#203)");
    // Main's side of line 20 stays, and the session goes on with its branch as it was.
    git(main, "merge", "-q", "--no-ff", "-s", "ours", "a", "-m", "Merge pull request #204 from me/a");
    land(50, "Change line 50 (#205)");
    land(10, "One more line (#206)");
    write(a, 50, "mine too", own);
    const { said, failed } = setup({ "1": a });
    await said({ "1": [{ branch: "main", pull: 205, files: ["needs-you.ts"] }] });
    expect(failed).not.toHaveBeenCalled();
  });

  it.each([
    ["the branch origin's HEAD names", false],
    ["origin's main where nothing says which branch is origin's", true],
  ])("goes by %s as last fetched, also for the main checkout, and names the session there as well", async (_, bare) => {
    const [origin] = repo() as [string];
    const clone = join(root, "clone");
    git(root, "clone", "-q", origin, clone);
    if (bare) git(clone, "remote", "set-head", "origin", "--delete");
    git(clone, "worktree", "add", "-q", join(root, "b"), "-b", "b");
    const { forecasts, said, failed } = setup({ "1": clone, "2": join(root, "b") });
    writeFileSync(join(origin, "sidebar.ts"), "one\nORIGIN\nthree\n");
    git(origin, "commit", "-q", "-am", "Merged PR 215: Rename the counts");
    writeFileSync(join(clone, "sidebar.ts"), "one\nCLONE\nthree\n");
    writeFileSync(join(root, "b", "sidebar.ts"), "one\nB\nthree\n");
    forecasts.turnEnded("1");
    // Not fetched yet: only the two sessions are known to collide.
    const each = { "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] };
    await said(each);
    git(clone, "fetch", "-q");
    forecasts.turnEnded("2");
    const moved = { branch: "main", pull: 215, files: ["sidebar.ts"] };
    await said({ "1": [...each["1"], moved], "2": [...each["2"], moved] });
    expect(failed).not.toHaveBeenCalled();
  });

  it("keeps no tree for a repository with one checkout, and takes the lines off when git fails", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(main, "new.ts"), "main\n");
    const alone = setup({ "1": main, "2": main });
    const before = git(main, "count-objects");
    alone.forecasts.turnEnded("1");
    await alone.compared(1);
    expect(git(main, "count-objects")).toBe(before);

    writeFileSync(join(a, "new.ts"), "a\n");
    const { forecasts, said, failed } = setup({ "1": a, "2": main });
    await said({ "1": [{ session: "2", files: ["new.ts"] }], "2": [{ session: "1", files: ["new.ts"] }] });
    rmSync(a, { recursive: true });
    forecasts.turnEnded("2");
    await said({});
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
  });

  it("asks git once for the turns that end before it has started", async () => {
    const [main, a] = repo("a") as [string, string];
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    // Git itself, with a mark in a file for each merge it is asked to forecast.
    const merges = join(root, "merges");
    const counting = `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = merge-tree ] && echo merge >> ${merges}; done\nexec ${real} "$@"\n`;
    writeFileSync(join(bin, "git"), counting);
    chmodSync(join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { forecasts, said, start, compared } = setup({ "1": a, "2": main });
    for (const id of ["1", "2", "1", "2"]) forecasts.turnEnded(id);
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    // A session that joins is compared last, so any forecast too many has run once its row is told.
    start("3", main);
    await said({
      "1": ["2", "3"].map((session) => ({ session, files: ["sidebar.ts"] })),
      "2": [{ session: "1", files: ["sidebar.ts"] }],
      "3": [{ session: "1", files: ["sidebar.ts"] }],
    });
    expect(readFileSync(merges, "utf8")).toBe("merge\nmerge\n");
    forecasts.turnEnded("1");
    // Git still writes in the folder until the forecast is over, after its merge.
    await compared(3);
    expect(readFileSync(merges, "utf8")).toBe("merge\nmerge\nmerge\n");
  });

  it("says once why it can't forecast with a git too old for it, and marks no row", async () => {
    const [main, a] = repo("a") as [string, string];
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    // As git before 2.38 answers: it knows no --write-tree.
    const old = `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = merge-tree ] && { echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129; }; done\nexec ${real} "$@"\n`;
    writeFileSync(join(bin, "git"), old);
    chmodSync(join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    const { forecasts, said, failed, compared } = setup({ "1": a, "2": main });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1), { timeout: 10_000 });
    forecasts.turnEnded("2");
    await compared(2);
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
    expect(String(failed.mock.calls[0]?.[1])).toMatch(
      /git merge-tree failed .*usage: git merge-tree.*\. This needs git 2\.38 or newer$/,
    );
    await said({});
  });
});

describe("where a branch's work lands", () => {
  /** A repository with release/2.4, which changed the same line as main since work on `fix` started from it. */
  function released() {
    const [main, fix] = repo("fix") as [string, string];
    git(main, "checkout", "-q", "-b", "release/2.4");
    writeFileSync(join(main, "sidebar.ts"), "one\nRELEASE\nthree\n");
    git(main, "commit", "-q", "-am", "Merged PR 231: Round in 2.4");
    git(main, "checkout", "-q", "main");
    writeFileSync(join(main, "needs-you.ts"), "one\nMAIN\nthree\n");
    git(main, "commit", "-q", "-am", "Merged PR 214: Round on main");
    writeFileSync(join(fix, "needs-you.ts"), "one\nFIX\nthree\n");
    writeFileSync(join(fix, "sidebar.ts"), "one\nFIX\nthree\n");
    return { main, fix };
  }
  const onMain = { branch: "main", pull: 214, files: ["needs-you.ts"] };
  const onRelease = { branch: "release/2.4", pull: 231, files: ["sidebar.ts"] };

  it("compares with the branch you chose, with none when it isn't merged anywhere, and with the default again", async () => {
    const { fix } = released();
    const { forecasts, said, lands } = setup({ "1": fix });
    await said({ "1": [onMain] });
    expect(lands()["1"]).toEqual({ branch: "fix", main: "main", to: "main", likely: ["release/2.4"] });
    await forecasts.landOn("1", "fix", "release/2.4");
    await said({ "1": [onRelease] });
    expect(lands()["1"]?.to).toBe("release/2.4");
    // Kept in the profile, so it holds after a restart.
    const again = setup({ "1": fix });
    await again.said({ "1": [onRelease] });
    await again.forecasts.landOn("1", "fix", null);
    await again.said({});
    expect(again.lands()["1"]?.to).toBeNull();
    await again.forecasts.landOn("1", "fix", "main");
    await again.said({ "1": [onMain] });
    expect(JSON.parse(readFileSync(join(root, "lands-on.json"), "utf8"))).toEqual({});
  }, 20_000);

  it("still says what two sessions would conflict in when one isn't merged anywhere", async () => {
    const { main, fix } = released();
    git(main, "worktree", "add", "-q", join(root, "other"), "-b", "other", "main");
    writeFileSync(join(root, "other", "sidebar.ts"), "one\nOTHER\nthree\n");
    const { forecasts, said } = setup({ "1": fix, "2": join(root, "other") });
    const files = ["needs-you.ts", "sidebar.ts"];
    await said({ "1": [{ session: "2", files }, onMain], "2": [{ session: "1", files }] });
    await forecasts.landOn("1", "fix", null);
    await said({ "1": [{ session: "2", files }], "2": [{ session: "1", files }] });
  });

  it("goes by the branch the folder is on, also once you switch it in a terminal", async () => {
    const { fix } = released();
    const { forecasts, said, lands } = setup({ "1": fix });
    await said({ "1": [onMain] });
    await forecasts.landOn("1", "fix", "release/2.4");
    await said({ "1": [onRelease] });
    git(fix, "checkout", "-q", "-b", "elsewhere");
    // The menu was about the branch the folder was on.
    await expect(forecasts.landOn("1", "fix", null)).rejects.toThrow("The folder is on elsewhere now, not on fix.");
    await said({ "1": [onMain] });
    expect(lands()["1"]?.branch).toBe("elsewhere");
    // Also once the list has the new branch: the menu was open since before.
    await expect(forecasts.landOn("1", "fix", null)).rejects.toThrow("The folder is on elsewhere now, not on fix.");
    git(fix, "checkout", "-q", "fix");
    await vi.waitFor(
      () => {
        forecasts.look();
        return said({ "1": [onRelease] });
      },
      { timeout: 8000 },
    );
  }, 20_000);

  it("keeps a chosen branch that is deleted in sight and compares with none, and forgets a branch that goes", async () => {
    const { main, fix } = released();
    const { forecasts, said, lands, failed } = setup({ "1": fix });
    await said({ "1": [onMain] });
    await expect(forecasts.landOn("1", "fix", "release/9")).rejects.toThrow("There is no branch release/9 here.");
    await forecasts.landOn("1", "fix", "release/2.4");
    await said({ "1": [onRelease] });
    git(main, "branch", "-q", "-D", "release/2.4");
    forecasts.turnEnded("1");
    await said({});
    expect(lands()["1"]).toEqual({ branch: "fix", main: "main", to: "release/2.4", likely: ["release/2.4"] });
    // Another branch of the same name starts without a choice.
    git(fix, "checkout", "-q", "--detach");
    git(fix, "branch", "-q", "-D", "fix");
    forecasts.turnEnded("1");
    await said({ "1": [onMain] });
    git(fix, "checkout", "-q", "-b", "fix");
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(lands()["1"]?.to).toBe("main"), { timeout: 10_000 });
    expect(failed).not.toHaveBeenCalled();
  }, 20_000);

  it("has nothing to choose on the default branch, on none, for a session that only reads and outside git", async () => {
    const { main, fix } = released();
    git(main, "worktree", "add", "-q", "--detach", join(root, "loose"));
    mkdirSync(join(root, "plain"));
    const { said, lands } = setup(
      { "1": fix, "2": main, "3": join(root, "loose"), "4": fix, "5": join(root, "plain") },
      { "4": { readOnly: true } },
    );
    const files = ["needs-you.ts"];
    await vi.waitFor(() => expect(Object.keys(lands())).toEqual(["1"]), { timeout: 10_000 });
    await said({
      "1": [{ session: "2", files }, { session: "3", files }, onMain],
      "2": [{ session: "1", files }],
      "3": [{ session: "1", files }],
    });
  });

  it("lists the branches others merge into and those chosen before, five at most, and all of them when asked", async () => {
    const { main, fix } = released();
    for (const name of ["develop", "2.3.x", "v2", "maint/1", "releases/1", "topic", "epic"]) git(main, "branch", name);
    const { forecasts, said, lands } = setup({ "1": fix });
    await said({ "1": [onMain] });
    expect(lands()["1"]?.likely).toHaveLength(5);
    expect(lands()["1"]?.likely).not.toContain("epic");
    const all = await forecasts.targetsOf("1");
    expect(all.toSorted()).toEqual(
      ["2.3.x", "develop", "epic", "main", "maint/1", "release/2.4", "releases/1", "topic", "v2"].toSorted(),
    );
    await forecasts.landOn("1", "fix", "epic");
    await vi.waitFor(() => expect(lands()["1"]?.to).toBe("epic"), { timeout: 10_000 });
    expect(lands()["1"]?.likely).toContain("epic");
  });

  it("shows a choice at once, also when the folders can't be compared", async () => {
    const { main, fix } = released();
    const other = join(root, "other");
    git(main, "worktree", "add", "-q", other, "-b", "other", "main");
    const { forecasts, said, lands, failed } = setup({ "1": fix, "2": other });
    await said({
      "1": [{ session: "2", files: ["needs-you.ts"] }, onMain],
      "2": [{ session: "1", files: ["needs-you.ts"] }],
    });
    // A file that git can't add, so the other checkout can't be kept as a tree.
    mkdirSync(join(other, "nested"));
    git(join(other, "nested"), "init", "-q");
    await forecasts.landOn("1", "fix", "release/2.4");
    expect(lands()["1"]?.to).toBe("release/2.4");
    await vi.waitFor(() => expect(failed).toHaveBeenCalled(), { timeout: 10_000 });
    expect(lands()["1"]?.to).toBe("release/2.4");
  });

  it("compares though the file can't be cleared of a branch that is gone, and says so once", async () => {
    const { main, fix } = released();
    git(main, "branch", "-q", "old");
    writeFileSync(join(root, "lands-on.json"), JSON.stringify({ [main]: { old: null } }));
    // Where the new file is written first, so nothing can be.
    mkdirSync(join(root, "lands-on.json.tmp"));
    git(main, "branch", "-q", "-D", "old");
    const { forecasts, said, failed, compared } = setup({ "1": fix });
    await said({ "1": [onMain] });
    forecasts.turnEnded("1");
    await compared(2);
    expect(failed).toHaveBeenCalledOnce();
  });

  it("keeps the choice of a branch without a commit yet", async () => {
    const { fix } = released();
    git(fix, "checkout", "-q", "--orphan", "pages");
    const { forecasts, lands, compared } = setup({ "1": fix });
    await vi.waitFor(() => expect(lands()["1"]?.branch).toBe("pages"), { timeout: 10_000 });
    await compared(1);
    await forecasts.landOn("1", "pages", null);
    await compared(2);
    expect(lands()["1"]?.to).toBeNull();
  });

  it("goes by origin's branch before your own of that name", async () => {
    const { main } = released();
    git(root, "clone", "-q", main, join(root, "clone"));
    const clone = join(root, "clone");
    git(clone, "branch", "-q", "release/2.4", "origin/main~1");
    git(clone, "checkout", "-q", "-b", "fix", "origin/main~1");
    writeFileSync(join(clone, "sidebar.ts"), "one\nFIX\nthree\n");
    const { forecasts, said, lands } = setup({ "1": clone });
    await vi.waitFor(() => expect(lands()["1"]).toBeDefined(), { timeout: 10_000 });
    await forecasts.landOn("1", "fix", "release/2.4");
    await said({ "1": [onRelease] });
  });
});

it("says that a file it can't read holds no choices", () => {
  const file = join(root, "lands-on.json");
  writeFileSync(file, JSON.stringify({ "/repo": { fix: 4 } }));
  expect(() => new LandsOnFile(file).load()).toThrow("doesn't say where branches land");
});
