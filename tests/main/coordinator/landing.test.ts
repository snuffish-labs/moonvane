import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Landings } from "../../../src/main/coordinator/landing.js";
import { readWorks, standing } from "../../../src/main/coordinator/landing-order.js";
import { type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { workLeftIn } from "../../../src/main/sessions/work-left.js";
import type { Landing } from "../../../src/shared/landing.js";

/** A session's host process, which is ready at once: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  constructor() {
    super();
    queueMicrotask(() => this.emit("message", { type: "ready" }));
  }
  postMessage(): void {}
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
    encoding: "utf8",
  }).trim();

// Each test runs git a hundred times or more.
vi.setConfig({ testTimeout: 20_000 });

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-landing-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const LIST = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

/** Writes `files` in a folder, and commits all it has unless `commit` is off. */
function change(cwd: string, files: Record<string, string>, commit = true): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  }
  if (!commit) return;
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", Object.keys(files).join(", "));
}

const make = () =>
  new Sessions(
    () => new FakeProcess(),
    { forked: () => {}, changed: () => {}, died: () => {} },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );

/** A coordinator in shop-web, whose `main` was fetched from `origin`, with a session per name in a worktree of its own. */
async function setup(...names: string[]) {
  const web = join(root, "shop-web");
  mkdirSync(web);
  git(web, "init", "-q", "-b", "main");
  change(web, { "reports/list.ts": LIST, "reports/filters/date.ts": LIST, "ci/build.yml": "build\n" });
  const origin = join(root, "origin.git");
  git(root, "clone", "-q", "--bare", web, origin);
  git(web, "remote", "add", "origin", origin);
  git(web, "fetch", "-q");
  let sessions = make();
  const coordinator = await sessions.start(web, null, null, "Coordinator · shop-web", null, null, null, {
    ...{ mode: null, model: null },
  });
  const ids: Record<string, string> = {};
  const at = (name: string) => join(root, name);
  const start = async (name: string) => {
    git(web, "worktree", "add", "-q", at(name), "-b", name, "main");
    ids[name] = await sessions.startFor(coordinator, at(name), name, "Do it.");
  };
  for (const name of names) await start(name);
  const failed = vi.fn();
  const told: Landing[] = [];
  const file = join(root, "landing.json");
  const open = () =>
    new Landings({ sessions: () => sessions, file, changed: (_id, landing) => void told.push(landing), failed });
  let landings = open();
  const nameOf = (id: string) => sessions.list().find((s) => s.id === id)?.title ?? id;
  /** The order as it is once the folders were read. */
  const order = async (): Promise<Landing> => {
    for (const s of sessions.list().filter((one) => one.startedBy !== undefined)) {
      const left = await workLeftIn(s.cwd).catch(() => null);
      sessions.noteWorkLeft(s.cwd, left);
    }
    await landings.look();
    return landings.of(coordinator);
  };
  /** Each row as its session's name and why it stands there, with names for ids. */
  const says = async () => {
    const { rows } = await order();
    const why = (row: Landing["rows"][number]) =>
      JSON.parse(JSON.stringify(row.why), (key, value) =>
        ["after", "on", "with"].includes(key) ? value.map(nameOf) : value,
      );
    return rows.map((row) => [nameOf(row.session), why(row)]);
  };
  const standsAs = async () => (await order()).rows.map((row) => nameOf(row.session));
  const move = (name: string, by: 1 | -1) => landings.move(coordinator, ids[name] ?? "", by);
  /** MoonVane quits and opens again, with the sessions it had. */
  const relaunch = async () => {
    const saved = sessions.open();
    sessions = make();
    await Promise.all(sessions.bringBack(saved).map((s) => s.ready));
    landings = open();
    landings.load();
    for (const s of sessions.list()) if (s.title) ids[s.title] = s.id;
  };
  return {
    ...{ web, origin, file, at, ids, coordinator, start, order, says, names: standsAs, move, relaunch, told, failed },
    sessions: () => sessions,
    landings: () => landings,
  };
}

const edited = (line: string, to: string) => LIST.replace(line, to);

describe("the order a coordinator's sessions land in", () => {
  it("keeps the order they started in while each merges cleanly after the ones before it", async () => {
    const s = await setup("filter", "export", "build");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    change(s.at("export"), { "reports/list.ts": edited("seven", "SEVEN") });
    change(s.at("build"), { "ci/build.yml": "build twice\n" });
    expect(await s.says()).toEqual([
      ["filter", { is: "clean", after: [] }],
      ["export", { is: "clean", after: ["filter"] }],
      ["build", { is: "anywhere", only: "ci" }],
    ]);
    expect(await s.order()).toMatchObject({ onto: "main", yours: false, rows: [{ branch: "filter" }, {}, {}] });
    expect(s.failed).not.toHaveBeenCalled();
  });

  it("puts a branch after the one it is built on, also when that one went on since", async () => {
    const s = await setup("export", "filter", "print");
    change(s.at("filter"), { "reports/filters/date.ts": edited("one", "ONE") });
    git(s.at("export"), "merge", "-q", "filter");
    change(s.at("export"), { "reports/export.ts": "export\n" });
    git(s.at("print"), "merge", "-q", "export");
    change(s.at("print"), { "reports/print.ts": "print\n" });
    const expected = [
      ["filter", { is: "clean", after: [] }],
      ["export", { is: "built-on", on: ["filter"] }],
      ["print", { is: "built-on", on: ["export"] }],
    ];
    expect(await s.says()).toEqual(expected);
    change(s.at("filter"), { "reports/filters/range.ts": "range\n" });
    expect(await s.says()).toEqual(expected);
  });

  it("marks two that conflict in any order, and lets the others go before the one that has no place", async () => {
    const s = await setup("filter", "upgrade", "export");
    change(s.at("filter"), { "reports/list.ts": edited("two", "filter") });
    change(s.at("upgrade"), { "reports/list.ts": edited("two", "upgrade") });
    change(s.at("export"), { "reports/list.ts": edited("seven", "SEVEN") });
    const files = ["reports/list.ts"];
    expect(await s.says()).toEqual([
      ["filter", { is: "conflict", with: ["upgrade"], target: false, files }],
      ["export", { is: "clean", after: ["filter"] }],
      ["upgrade", { is: "conflict", with: ["filter"], target: false, files }],
    ]);
  });

  it("finds a new file that two sessions both made, before either has committed it", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "reports/new.ts": "filter\n" }, false);
    change(s.at("export"), { "reports/new.ts": "export\n" }, false);
    const files = ["reports/new.ts"];
    expect(await s.says()).toEqual([
      ["filter", { is: "conflict", with: ["export"], target: false, files }],
      ["export", { is: "conflict", with: ["filter"], target: false, files }],
    ]);
  });

  it("goes by the branch the work lands on as it was last fetched, and again when that moved", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "reports/list.ts": edited("two", "filter") });
    change(s.at("export"), { "reports/export.ts": "export\n" });
    expect((await s.says())[0]).toEqual(["filter", { is: "clean", after: [] }]);
    const other = join(root, "other");
    git(root, "clone", "-q", s.origin, other);
    change(other, { "reports/list.ts": edited("two", "other"), "reports/export.ts": "export\n" });
    git(other, "push", "-q", "origin", "main");
    // Nothing was fetched yet, and MoonVane doesn't.
    expect((await s.says())[0]).toEqual(["filter", { is: "clean", after: [] }]);
    git(s.web, "fetch", "-q");
    expect(await s.says()).toEqual([
      ["filter", { is: "conflict", with: [], target: true, files: ["reports/list.ts"] }],
      // What it did is on main already, under another commit.
      ["export", { is: "nothing" }],
    ]);
  });

  it("puts one that did nothing yet, and one whose worktree is gone, after those that can land", async () => {
    const s = await setup("idle", "gone", "filter");
    change(s.at("gone"), { "reports/gone.ts": "gone\n" });
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    await s.sessions().stop(s.ids.filter ?? "");
    rmSync(s.at("gone"), { recursive: true });
    expect(await s.says()).toEqual([
      // One that stopped keeps its place: its work is there.
      ["filter", { is: "clean", after: [] }],
      ["idle", { is: "nothing" }],
      ["gone", { is: "gone" }],
    ]);
    expect((await s.order()).rows.map((row) => row.branch)).toEqual(["filter", "idle", null]);
    expect(s.failed).not.toHaveBeenCalled();
  });

  it("builds nothing on the commits the coordinator's own folder had and never pushed", async () => {
    const s = await setup();
    change(s.web, { "notes.md": "local\n" });
    for (const name of ["filter", "export", "idle"]) await s.start(name);
    change(s.at("filter"), { "reports/filters/date.ts": edited("one", "ONE") });
    change(s.at("export"), { "reports/export.ts": "export\n" }, false);
    expect(await s.says()).toEqual([
      ["filter", { is: "clean", after: [] }],
      ["export", { is: "clean", after: ["filter"] }],
      ["idle", { is: "nothing" }],
    ]);
  });

  it("orders the others when git can't read or compare one's folder, and has what git said", async () => {
    const s = await setup("nested", "orphan", "filter");
    git(s.at("nested"), "init", "-q", "sub");
    git(s.at("orphan"), "checkout", "-q", "--orphan", "fresh");
    git(s.at("orphan"), "commit", "-q", "-m", "fresh");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    expect(await s.says()).toEqual([
      ["filter", { is: "clean", after: [] }],
      ["nested", { is: "unread", problem: expect.stringContaining("git add failed") }],
      ["orphan", { is: "unread", problem: expect.stringContaining("no merge base") }],
    ]);
  });

  it("orders the commits of a worktree on no branch, and says it is on none", async () => {
    const s = await setup("filter");
    git(s.at("filter"), "checkout", "-q", "--detach");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    expect(await s.says()).toEqual([["filter", { is: "clean", after: [] }]]);
    expect((await s.order()).rows).toMatchObject([{ branch: null }]);
  });

  it("changes no ref, index or file, also for what isn't committed", async () => {
    const s = await setup("filter", "upgrade");
    change(s.at("filter"), { "reports/list.ts": edited("two", "filter") });
    change(s.at("filter"), { "reports/staged.ts": "staged\n" }, false);
    git(s.at("filter"), "add", "reports/staged.ts");
    change(s.at("upgrade"), { "reports/list.ts": edited("two", "upgrade"), "new.ts": "new\n" }, false);
    const state = () =>
      [s.web, s.at("filter"), s.at("upgrade")].map((cwd) => ({
        refs: git(cwd, "for-each-ref"),
        head: git(cwd, "rev-parse", "HEAD"),
        index: statSync(resolve(cwd, git(cwd, "rev-parse", "--git-path", "index"))).mtimeMs,
        staged: git(cwd, "ls-files", "--stage"),
        files: readdirSync(cwd, { recursive: true, encoding: "utf8" })
          .filter((f) => !f.startsWith(".git"))
          .map((f) => [f, statSync(join(cwd, f)).mtimeMs]),
      }));
    // Git refreshes an index when it is asked for a folder's status, which the row's count does.
    await s.order();
    const before = state();
    s.landings().turnEnded(s.ids.filter ?? "");
    await s.order();
    expect(state()).toEqual(before);
  });

  it("reads the folders again only when something moved: a commit, a turn's end, a session more or less", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "reports/list.ts": edited("two", "filter") }, false);
    change(s.at("export"), { "reports/export.ts": "export\n" });
    await s.order();
    const count = s.told.length;
    change(s.at("export"), { "reports/list.ts": edited("two", "export") }, false);
    expect((await s.says())[0]).toMatchObject(["filter", { is: "conflict", with: ["export"] }]);
    expect(s.told.length).toBeGreaterThan(count);
    // The same files, changed again in a turn: the row's counts don't tell.
    change(s.at("export"), { "reports/list.ts": edited("seven", "SEVEN") }, false);
    s.landings().turnEnded(s.ids.export ?? "");
    expect((await s.says())[1]).toEqual(["export", { is: "clean", after: ["filter"] }]);
    const settled = s.told.length;
    await s.order();
    expect(s.told).toHaveLength(settled);
    await s.start("build");
    expect(await s.names()).toEqual(["filter", "export", "build"]);
    await s.sessions().archive(s.ids.filter ?? "");
    expect(await s.names()).toEqual(["export", "build"]);
  });

  it("says why there is no order when git can't tell, and has the rows as they started", async () => {
    const s = await setup("filter", "export");
    git(s.web, "checkout", "-q", "-b", "trunk");
    for (const ref of ["refs/heads/main", "refs/remotes/origin/main", "refs/remotes/origin/HEAD"])
      git(s.web, "update-ref", "--no-deref", "-d", ref);
    const { rows, problem, onto } = await s.order();
    expect(problem).toMatch(/no branch to land on/);
    expect(onto).toBeNull();
    expect(rows).toEqual([
      { session: s.ids.filter, branch: null, why: null },
      { session: s.ids.export, branch: null, why: null },
    ]);
    await s.order();
    expect(s.failed).toHaveBeenCalledTimes(1);
    git(s.web, "branch", "main");
    expect((await s.order()).problem).toBeUndefined();
  });

  it("has the order again once git answers, though nothing moved meanwhile", async () => {
    const s = await setup("filter");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    const first = await s.order();
    renameSync(join(s.web, ".git"), join(s.web, "away"));
    await s.landings().look();
    expect(s.told.at(-1)?.problem).toBeDefined();
    renameSync(join(s.web, "away"), join(s.web, ".git"));
    await s.landings().look();
    expect(s.told.at(-1)).toEqual(first);
  });

  it("gives up on a folder git is too slow with", async () => {
    const s = await setup("filter");
    git(s.web, "config", "filter.slow.clean", "sleep 5; cat");
    change(s.at("filter"), { ".gitattributes": "*.big filter=slow\n", "a.big": "big\n" }, false);
    const now = await standing(s.web, [{ id: "1", cwd: s.at("filter"), dirty: true }]);
    await expect(readWorks(now, AbortSignal.timeout(200))).rejects.toThrow(/git add failed/);
  });

  it("has none before a session started, and only for a coordinator", async () => {
    const s = await setup();
    expect(await s.order()).toEqual({ onto: null, yours: false, rows: [] });
    await s.start("filter");
    await expect(s.landings().of(s.ids.filter ?? "")).rejects.toThrow("Only a coordinator has an order.");
  });
});

describe("an order you set", () => {
  /** Three that merge in any order. */
  async function three() {
    const s = await setup("filter", "export", "build");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    change(s.at("export"), { "reports/list.ts": edited("seven", "SEVEN") });
    change(s.at("build"), { "ci/build.yml": "build twice\n" });
    await s.order();
    return s;
  }

  it("moves a session one place, stops at the ends, and is MoonVane's own again once you are back at it", async () => {
    const s = await three();
    await s.move("filter", 1);
    expect(await s.says()).toEqual([
      ["export", { is: "clean", after: [] }],
      ["filter", { is: "clean", after: ["export"] }],
      ["build", { is: "anywhere", only: "ci" }],
    ]);
    expect((await s.order()).yours).toBe(true);
    await s.move("export", -1);
    expect(await s.names()).toEqual(["export", "filter", "build"]);
    await s.move("filter", -1);
    expect(await s.order()).toMatchObject({ yours: false });
    expect(await s.names()).toEqual(["filter", "export", "build"]);
    expect(readFileSync(s.file, "utf8")).toBe("{}\n");
  });

  it("takes two moves right after each other as two", async () => {
    const s = await three();
    await Promise.all([s.move("filter", 1), s.move("filter", 1)]);
    expect(await s.names()).toEqual(["export", "build", "filter"]);
  });

  it("is kept over a quit, though each session has another id then", async () => {
    const s = await three();
    await s.move("build", -1);
    await s.relaunch();
    expect(await s.names()).toEqual(["filter", "build", "export"]);
    expect((await s.order()).yours).toBe(true);
  });

  it("puts a session that starts later last, and closes up when one goes", async () => {
    const s = await three();
    await s.move("filter", 1);
    await s.start("print");
    change(s.at("print"), { "reports/print.ts": "print\n" });
    expect(await s.names()).toEqual(["export", "filter", "build", "print"]);
    await s.sessions().archive(s.ids.filter ?? "");
    expect(await s.names()).toEqual(["export", "build", "print"]);
    expect((await s.order()).yours).toBe(true);
    // One alone has no order to keep.
    await s.sessions().archive(s.ids.build ?? "");
    await s.sessions().archive(s.ids.print ?? "");
    expect(await s.order()).toMatchObject({ yours: false, rows: [{ why: { is: "clean", after: [] } }] });
  });

  it("says so when a session goes before the one it is built on", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "reports/list.ts": edited("one", "ONE") });
    git(s.at("export"), "merge", "-q", "filter");
    change(s.at("export"), { "reports/export.ts": "export\n" });
    await s.order();
    await s.move("export", -1);
    expect(await s.says()).toEqual([
      ["export", { is: "before-base", on: ["filter"] }],
      ["filter", { is: "clean", after: ["export"] }],
    ]);
  });

  it("says what merges in your place for it and not in MoonVane's", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "reports/list.ts": edited("two", "filter") });
    change(s.at("export"), { "reports/export.ts": "export\n" });
    // Main moved under the filter's lines, and the export has both merged.
    change(s.web, { "reports/list.ts": edited("two", "main") });
    git(s.web, "push", "-q", "origin", "main");
    expect(() => git(s.at("export"), "merge", "-q", "main", "filter")).toThrow();
    git(s.at("export"), "reset", "-q", "--hard");
    git(s.at("export"), "merge", "-q", "main");
    expect(() => git(s.at("export"), "merge", "-q", "filter")).toThrow();
    change(s.at("export"), { "reports/list.ts": edited("two", "both") });
    // The export holds all of the filter's work, with its conflict solved.
    expect(await s.says()).toEqual([
      ["filter", { is: "conflict", with: [], target: true, files: ["reports/list.ts"] }],
      ["export", { is: "built-on", on: ["filter"] }],
    ]);
    await s.move("export", -1);
    expect(await s.says()).toEqual([
      ["export", { is: "before-base", on: ["filter"] }],
      ["filter", { is: "clean", after: ["export"] }],
    ]);
  });

  it("is gone with its coordinator, and a file that can't be read is said and replaced", async () => {
    const s = await three();
    await s.move("filter", 1);
    writeFileSync(s.file, "[1]");
    expect(() => s.landings().load()).toThrow(/holds no orders/);
    await s.move("filter", 1);
    expect(Object.values(JSON.parse(readFileSync(s.file, "utf8")))).toHaveLength(1);
    expect(existsSync(`${s.file}.tmp`)).toBe(false);
  });
});
