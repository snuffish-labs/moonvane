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
import type { DraftPull } from "@moonvane/azure-devops";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { NoDrafts } from "@moonvane/github";
import type { GitHubState } from "@moonvane/github/protocol";
import type { PullKey } from "@moonvane/pulls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Landings } from "../../../src/main/coordinator/landing.js";
import { readWorks, standing } from "../../../src/main/coordinator/landing-order.js";
import { landingPulls } from "../../../src/main/coordinator/landing-pulls.js";
import { type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { workLeftIn } from "../../../src/main/sessions/work-left.js";
import { type Landing, shownIn } from "../../../src/shared/landing.js";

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
  devOpened = 0;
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
  // Nobody writes two commits with one subject in the same second, as a test can.
  git(cwd, "commit", "-q", `--date=${1_790_000_000 + written++} +0000`, "-m", Object.keys(files).join(", "));
}
let written = 0;

const make = () =>
  new Sessions(
    () => new FakeProcess(),
    { forked: () => {}, changed: () => {}, died: () => {} },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null },
      ...{ branchOf: () => null, branchNews: async () => null },
    },
  );

/** Azure DevOps, as MoonVane's side of it answers: nothing here goes over a network. */
function azure() {
  const listed: InboxPull[] = [];
  const over = new Map<number, "completed" | "abandoned">();
  const kept = { signedIn: false, at: 0 };
  return {
    ...{ listed, over, kept },
    state: (): Inbox => ({
      ...{ state: "synced", at: String(kept.at), failures: [], error: null },
      pulls: listed.filter((p) => !over.has(p.id)),
    }),
    reaches: (organization: string) => kept.signedIn && organization === "shop",
    openDraft: vi.fn(async ({ organization }: DraftPull) => {
      const id = 31 + devOpened++;
      return { pull: { organization, repositoryId: "r1", id }, already: false };
    }),
    endedOf: async ({ id }: { id: number }) => ({ end: over.get(id) ?? ("left" as const), head: null }),
    // Asked now, so it knows before a sync does.
    isOver: async ({ id }: { id: number }) => over.has(id),
    pullFrom: async () => null,
  };
}
let devOpened = 0;

/** GitHub in the same way: `on` once you let MoonVane use it. */
function onGitHub() {
  const listed: InboxPull[] = [];
  const over = new Map<number, "completed" | "abandoned">();
  const kept = { on: false, at: 0 };
  return {
    ...{ listed, over, kept },
    state: (): GitHubState =>
      kept.on
        ? ({ state: "on", read: { at: String(kept.at), open: listed.filter((p) => !over.has(p.id)) } } as GitHubState)
        : { state: "off" },
    openDraft: vi.fn<(ask: { ready?: true }) => Promise<{ pull: PullKey; already: boolean }>>(async () => ({
      ...{ pull: { organization: "harbor", repositoryId: "501", id: 518 + devOpened++ }, already: false },
    })),
    endedOf: async ({ id }: { id: number }) => ({ end: over.get(id) ?? ("left" as const), head: null }),
    isOver: async ({ id }: { id: number }) => over.has(id),
    pullFrom: async () => null,
  };
}

/** A repository `name` whose `main` was fetched from its `origin`, and that. */
function repo(name: string, origin: string): string {
  const cwd = join(root, name);
  mkdirSync(cwd);
  git(cwd, "init", "-q", "-b", "main");
  change(cwd, { "reports/list.ts": LIST, "reports/filters/date.ts": LIST, "ci/build.yml": "build\n" });
  git(root, "clone", "-q", "--bare", cwd, origin);
  git(cwd, "remote", "add", "origin", origin);
  git(cwd, "fetch", "-q");
  return cwd;
}

/** A coordinator in shop-web, whose `main` was fetched from `origin`, with a session per name in a worktree of its own. */
async function setup(...names: string[]) {
  const origin = join(root, "origin.git");
  const web = repo("shop-web", origin);
  let sessions = make();
  const coordinator = await sessions.start(web, null, null, "Coordinator · shop-web", null, null, null, {
    ...{ mode: null, model: null },
  });
  const ids: Record<string, string> = {};
  const at = (name: string) => join(root, name);
  const start = async (name: string, home = web) => {
    git(home, "worktree", "add", "-q", at(name), "-b", name, "main");
    ids[name] = await sessions.startFor(coordinator, at(name), name, "Do it.", home);
  };
  for (const name of names) await start(name);
  const failed = vi.fn();
  const told: Landing[] = [];
  const file = join(root, "landing.json");
  /** Sessions with a card that waits, by id. */
  const cards = new Set<string>();
  const pushed = vi.fn();
  const committed = vi.fn();
  const devOps = azure();
  const gitHub = onGitHub();
  const tracked: string[] = [];
  const openedFor: unknown[] = [];
  const open = () =>
    new Landings({
      ...{ sessions: () => sessions, file, landed: join(root, "landed.json"), failed, pushed, committed },
      leftOut: join(root, "left-out.json"),
      ...{
        pulls: landingPulls(
          () => devOps,
          () => gitHub,
          () => tracked,
        ),
        brief: async (id) => `Do ${nameOf(id)}.`,
      },
      wayOut: (id, out) => sessions.noteWayOut(id, out),
      opened: (id, by, pull, draft) => void openedFor.push([nameOf(id), by, pull.id, draft]),
      ...{ nameOf: (id) => nameOf(id), titleOf: (id) => nameOf(id), cardWaits: (id) => cards.has(id) },
      changed: (_id, landings) => void told.push(...landings),
    });
  let landings = open();
  const nameOf = (id: string) => sessions.list().find((s) => s.id === id)?.title ?? id;
  /** The order in each of its folders as it is once they were read. */
  const orders = async (): Promise<Landing[]> => {
    for (const s of sessions.list().filter((one) => one.startedBy !== undefined)) {
      const left = await workLeftIn(s.cwd).catch(() => null);
      sessions.noteWorkLeft(s.cwd, left);
    }
    await landings.look();
    return landings.of(coordinator);
  };
  const order = async (): Promise<Landing> => {
    const [landing] = await orders();
    if (!landing) throw new Error("No order");
    return landing;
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
  const relaunch = async (saved = sessions.open()) => {
    sessions = make();
    await Promise.all(sessions.bringBack(saved).map((s) => s.ready));
    landings = open();
    landings.load();
    landings.loadLeftOut();
    landings.landed.load();
    for (const s of sessions.list()) if (s.title) ids[s.title] = s.id;
  };
  /** Has the coordinator work in shop-api too, which has an `origin` of its own, with a session per name there. */
  const addApi = async (...more: string[]) => {
    const theirs = join(root, "api.git");
    const api = repo("shop-api", theirs);
    await relaunch(sessions.open().map((s) => (s.coordinator ? { ...s, folders: [api] } : s)));
    for (const name of more) await start(name, api);
    return { api, theirs };
  };
  return {
    ...{
      web,
      origin,
      file,
      at,
      ids,
      coordinator,
      openedFor,
      start,
      addApi,
      orders,
      order,
      says,
      names: standsAs,
      move,
      relaunch,
      told,
      failed,
    },
    ...{ cards, pushed, committed, devOps, gitHub, tracked },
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
      { session: s.ids.filter, branch: null, tip: null, why: null },
      { session: s.ids.export, branch: null, tip: null, why: null },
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

  it("tells each session where its work is on its way out, until its coordinator is gone", async () => {
    const s = await setup();
    await s.start("filter");
    await s.start("export");
    await s.start("empty");
    change(s.at("filter"), { "src/a.ts": "a\n" });
    change(s.at("export"), { "src/b.ts": "b\n" });
    await s.order();
    const out = (name: string) =>
      s
        .sessions()
        .list()
        .find((one) => one.id === s.ids[name])?.wayOut;
    // `origin` is a folder, where MoonVane opens no pull requests.
    expect(out("filter")).toEqual({ next: "push", others: 1, opens: false });
    expect(out("empty")).toBeUndefined();
    await s.sessions().archive(s.coordinator);
    await s.landings().look();
    expect(out("filter")).toBeUndefined();
  });

  it("tells the one that goes on in its worktree too, and has it in the order once the first one is archived", async () => {
    const s = await setup("filter");
    change(s.at("filter"), { "src/a.ts": "a\n" });
    const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: Date.now() };
    const next = await s.sessions().start(s.at("filter"), null, null, "Phase 2", null, handoff);
    await s.order();
    const list = () => s.sessions().list();
    const row = () => list().find((one) => one.id === next);
    // One worktree goes out once, whichever of the two is asked.
    expect(row()?.wayOut).toEqual({ next: "push", others: 0, opens: false });
    const handedOn = { ...handoff, at: Date.now() + 1 };
    const last = await s.sessions().start(s.at("filter"), null, null, "Phase 3", null, handedOn);
    await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
    const outs = () => list().flatMap((one) => (one.startedBy ? [[one.id, one.wayOut?.stays]] : []));
    expect(outs()).toEqual([s.ids.filter, next, last].map((id) => [id, "left-out"]));
    await s.sessions().archive(s.ids.filter ?? "");
    await s.order();
    // It is the same work, so it stays here until you put it back.
    expect(outs()).toEqual([next, last].map((id) => [id, "left-out"]));
    await s.landings().leaveOut(s.coordinator, next, false);
    expect(row()?.wayOut).toMatchObject({ next: "push", others: 0 });
  });

  it("isn't told again by a push that runs on once its coordinator is archived", async () => {
    const s = await setup("filter", "export");
    change(s.at("filter"), { "src/a.ts": "a\n" });
    change(s.at("export"), { "src/b.ts": "b\n" });
    const shown = shownIn(await s.order());
    const out = (name: string) =>
      s
        .sessions()
        .list()
        .find((one) => one.id === s.ids[name])?.wayOut;
    expect(out("export")).toBeDefined();
    const pushing = s.landings().push(s.coordinator, shown);
    await s.sessions().archive(s.coordinator);
    await s.landings().look();
    await pushing.catch(() => undefined);
    expect([out("filter"), out("export")]).toEqual([undefined, undefined]);
  });

  it("has none before a session started, and only for a coordinator", async () => {
    const s = await setup();
    expect(await s.order()).toEqual({
      ...{ folder: s.web, onto: null, to: null, host: null },
      ...{ pulls: false, yours: false, rows: [] },
    });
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
    expect(() => s.landings().load()).toThrow(/landing.json doesn't name sessions/);
    await s.move("filter", 1);
    expect(Object.values(JSON.parse(readFileSync(s.file, "utf8")))).toHaveLength(1);
    expect(existsSync(`${s.file}.tmp`)).toBe(false);
  });
});

describe("the orders of a coordinator that works in two repositories", () => {
  /** Two sessions in each, all of which merge in any order. */
  async function both() {
    const s = await setup("filter", "export");
    const more = await s.addApi("rates", "totals");
    for (const name of ["filter", "export", "rates", "totals"]) {
      change(s.at(name), { [`src/${name}.ts`]: `${name}\n` });
      s.sessions().markDone(s.ids[name] ?? "", true);
    }
    const names = async () => {
      const name = (id: string) =>
        s
          .sessions()
          .list()
          .find((one) => one.id === id)?.title;
      return (await s.orders()).map(({ folder, yours, rows }) => [
        folder,
        ...rows.map((row) => name(row.session)),
        ...(yours ? ["yours"] : []),
      ]);
    };
    return { ...s, ...more, names };
  }

  it("hold the sessions of one each, and what you move in one leaves the other's as it was, also after a quit", async () => {
    const s = await both();
    expect(await s.names()).toEqual([
      [s.web, "filter", "export"],
      [s.api, "rates", "totals"],
    ]);
    await s.move("rates", 1);
    expect(await s.names()).toEqual([
      [s.web, "filter", "export"],
      [s.api, "totals", "rates", "yours"],
    ]);
    await s.move("export", -1);
    await s.relaunch();
    expect(await s.names()).toEqual([
      [s.web, "export", "filter", "yours"],
      [s.api, "totals", "rates", "yours"],
    ]);
    await s.move("totals", 1);
    expect(await s.names()).toEqual([
      [s.web, "export", "filter", "yours"],
      [s.api, "rates", "totals"],
    ]);
  });

  it("are pushed one by one: a press sends the branches of one repository, and the other's stay where they are", async () => {
    const s = await both();
    const branches = (origin: string) => git(origin, "for-each-ref", "--format=%(refname:short)").split("\n");
    const [web, api] = await s.orders();
    if (!web || !api) throw new Error("No orders");
    await s.landings().push(s.coordinator, shownIn(api));
    expect(branches(s.theirs)).toEqual(["main", "rates", "totals"]);
    expect(branches(s.origin)).toEqual(["main"]);
    const [webNow, apiNow] = await s.orders();
    expect(apiNow?.rows.map((row) => row.pushed)).toEqual([{ at: expect.any(Number) }, { at: expect.any(Number) }]);
    expect(webNow?.rows.map((row) => row.pushed)).toEqual([undefined, undefined]);
    // A page that has one's sessions under the other's name pushes neither.
    for (const shown of [
      { ...shownIn(web), folder: s.api },
      { ...shownIn(web), rows: [...shownIn(web).rows, ...shownIn(api).rows] },
      { ...shownIn(web), folder: join(root, "elsewhere") },
    ])
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow();
    expect(branches(s.origin)).toEqual(["main"]);
    await s.landings().push(s.coordinator, shownIn(web));
    expect(branches(s.origin)).toEqual(["export", "filter", "main"]);
    expect(branches(s.theirs)).toEqual(["main", "rates", "totals"]);
  });

  it("wait each for its own sessions: one that works in one repository holds up no push in the other", async () => {
    const s = await both();
    s.sessions().markDone(s.ids.filter ?? "", false);
    const [web, api] = await s.orders();
    if (!web || !api) throw new Error("No orders");
    await expect(s.landings().push(s.coordinator, shownIn(web))).rejects.toThrow("filter");
    await s.landings().push(s.coordinator, shownIn(api));
    expect(git(s.theirs, "branch", "--list", "rates")).toContain("rates");
  });
});

describe("a push in that order", () => {
  /** Sessions that are done, each with a commit of its own, and the page as it stands then. */
  async function ready(...names: string[]) {
    const s = await setup(...names);
    for (const name of names) {
      change(s.at(name), { [`src/${name}.ts`]: `${name}\n` });
      s.sessions().markDone(s.ids[name] ?? "", true);
    }
    const page = () => s.order().then((landing) => shownIn(landing));
    return { ...s, page, push: async () => s.landings().push(s.coordinator, await page()) };
  }
  /** What the remote has beside `main`: each branch and the commit it is at. */
  const remote = (origin: string) =>
    git(origin, "for-each-ref", "--format=%(refname) %(objectname)")
      .split("\n")
      .filter((l) => !l.includes("heads/main"));
  const tip = (cwd: string) => git(cwd, "rev-parse", "HEAD");
  /** Has the remote refuse a push to `branch`, with those words. */
  function refuses(origin: string, branch: string, why: string): void {
    const hook = `#!/bin/sh\nwhile read a b ref; do [ "$ref" = refs/heads/${branch} ] && { echo "${why}" >&2; exit 1; }; done\nexit 0\n`;
    writeFileSync(join(origin, "hooks", "pre-receive"), hook, { mode: 0o755 });
  }

  it("sends each session's branch to origin, one after the other, and says when", async () => {
    const s = await ready("filter", "export", "build");
    await s.page();
    await s.move("build", -1);
    const before = Date.now();
    await s.push();
    const names = ["filter", "build", "export"];
    expect(remote(s.origin).toSorted()).toEqual(names.map((n) => `refs/heads/${n} ${tip(s.at(n))}`).toSorted());
    expect(s.pushed.mock.calls).toEqual(names.map((n) => [s.ids[n], s.coordinator, { tip: tip(s.at(n)) }]));
    const { rows, pushing } = await s.order();
    const times = rows.map((row) => row.pushed?.at ?? 0);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(times[0]).toBeGreaterThanOrEqual(before);
    expect(pushing).toBeUndefined();
    // The window saw each one's turn.
    const turns = s.told.map((l) => l.pushing).filter((at, i, all) => at && at !== all[i - 1]);
    expect(turns).toEqual(names.map((n) => s.ids[n]));
    // The branch follows the one there, as after `git push -u`.
    expect(git(s.at("build"), "rev-parse", "--abbrev-ref", "@{upstream}")).toBe("origin/build");
  });

  it("knows after a quit what it pushed, and that a commit made since isn't", async () => {
    const s = await ready("filter", "export");
    await s.push();
    await s.relaunch();
    const { rows } = await s.order();
    expect(rows.map((row) => row.pushed)).toEqual([{ at: expect.any(Number) }, { at: expect.any(Number) }]);
    // Its pull request was completed and the branch deleted there: still pushed.
    git(s.web, "push", "-q", "origin", ":export");
    expect((await s.order()).rows[1]?.pushed).toBeDefined();
    change(s.at("filter"), { "src/more.ts": "more\n" });
    expect((await s.order()).rows[0]?.pushed).toBeUndefined();
  });

  it("knows a branch that was pushed from elsewhere, and doesn't say MoonVane did", async () => {
    const s = await ready("filter", "export");
    git(s.at("filter"), "push", "-q", "origin", "filter");
    expect((await s.order()).rows.map((row) => row.pushed)).toEqual([{ at: null }, undefined]);
    await s.push();
    expect(s.pushed.mock.calls).toEqual([[s.ids.export, s.coordinator, { tip: expect.any(String) }]]);
  });

  it("stops at the one the remote refuses, says there what it said, and goes on from it on the next press", async () => {
    const s = await ready("filter", "export", "build");
    refuses(s.origin, "export", "Exports are frozen");
    await s.push();
    expect(remote(s.origin)).toEqual([`refs/heads/filter ${tip(s.at("filter"))}`]);
    const { rows } = await s.order();
    expect(rows.map((row) => [Boolean(row.pushed), row.failed ?? ""])).toEqual([
      [true, ""],
      [false, expect.stringContaining("Exports are frozen")],
      [false, ""],
    ]);
    expect(s.pushed).toHaveBeenLastCalledWith(s.ids.export, s.coordinator, { err: expect.any(Error) });
    rmSync(join(s.origin, "hooks", "pre-receive"));
    s.pushed.mockClear();
    await s.push();
    expect(s.pushed.mock.calls).toEqual([
      [s.ids.export, s.coordinator, { tip: expect.any(String) }],
      [s.ids.build, s.coordinator, { tip: expect.any(String) }],
    ]);
    expect(remote(s.origin)).toHaveLength(3);
    expect((await s.order()).rows.every((row) => row.pushed && row.failed === undefined)).toBe(true);
  });

  it("never forces: a branch that holds other work there is left as it is", async () => {
    const s = await ready("filter");
    git(s.web, "branch", "-q", "theirs", "main");
    git(s.web, "worktree", "add", "-q", join(root, "theirs"), "theirs");
    change(join(root, "theirs"), { "src/theirs.ts": "theirs\n" });
    git(s.web, "push", "-q", "origin", "theirs:filter");
    git(s.web, "config", "--add", "remote.origin.push", "+refs/heads/*:refs/heads/*");
    await s.push();
    expect(remote(s.origin)).toEqual([`refs/heads/filter ${tip(join(root, "theirs"))}`]);
    // Git's own words, without the folder it ran in.
    expect((await s.order()).rows[0]?.failed).toMatch(/^To .*rejected/s);
  });

  it("sends nothing but the branch: no tag, no other branch, and what was committed since the press stays", async () => {
    const s = await ready("filter");
    git(s.at("filter"), "tag", "-a", "v1", "-m", "v1");
    git(s.web, "config", "push.followTags", "true");
    const seen = tip(s.at("filter"));
    const pushing = s.push();
    // As soon as the press was checked: a commit that nobody saw.
    await vi.waitFor(() => expect(s.told.at(-1)?.pushing).toBe(s.ids.filter), { timeout: 10_000, interval: 1 });
    change(s.at("filter"), { "src/late.ts": "late\n" });
    await pushing;
    expect(remote(s.origin)).toEqual([`refs/heads/filter ${seen}`]);
    expect((await s.order()).rows[0]?.pushed).toBeUndefined();
  });

  it("runs no hook of the repository's, which a session can have written", async () => {
    const s = await ready("filter");
    writeFileSync(join(s.web, ".git", "hooks", "pre-push"), `#!/bin/sh\ntouch ${root}/ran\nexit 1\n`, { mode: 0o755 });
    await s.push();
    expect(remote(s.origin)).toHaveLength(1);
    expect(existsSync(join(root, "ran"))).toBe(false);
  });

  it("doesn't push a file that Git LFS keeps, whose content would stay behind", async () => {
    const s = await ready("filter");
    change(s.at("filter"), { ".gitattributes": "*.psd filter=lfs\n" });
    writeFileSync(join(s.at("filter"), "logo.psd"), "pointer\n");
    git(s.at("filter"), "-c", "filter.lfs.clean=cat", "add", "logo.psd");
    git(s.at("filter"), "commit", "-q", "-m", "logo");
    await s.push();
    expect((await s.order()).rows[0]?.failed).toMatch(/^Git LFS keeps logo.psd/);
    expect(remote(s.origin)).toEqual([]);
  });

  it("sends nothing from a worktree where origin has another address than the page's", async () => {
    const s = await ready("filter");
    git(root, "clone", "-q", "--bare", s.web, join(root, "elsewhere.git"));
    git(s.at("filter"), "config", "extensions.worktreeConfig", "true");
    git(s.at("filter"), "config", "--worktree", "remote.origin.pushurl", join(root, "elsewhere.git"));
    const before = remote(join(root, "elsewhere.git"));
    await s.push();
    expect((await s.order()).rows[0]?.failed).toMatch(/^From its worktree, origin is .*elsewhere.git, which isn't/);
    expect(remote(join(root, "elsewhere.git"))).toEqual(before);
    expect(remote(s.origin)).toEqual([]);
  });

  it("pushes again once origin is another repository", async () => {
    const s = await ready("filter");
    await s.push();
    const other = join(root, "other.git");
    git(root, "init", "-q", "--bare", other);
    git(s.web, "remote", "set-url", "origin", other);
    expect((await s.order()).rows[0]?.pushed).toBeUndefined();
    await s.push();
    expect(remote(other)).toHaveLength(1);
    expect((await s.order()).rows[0]?.pushed).toEqual({ at: expect.any(Number) });
  });

  it("says so when the push worked and what comes after didn't, and goes on from there", async () => {
    const s = await ready("filter", "export");
    writeFileSync(join(s.web, ".git", "config.lock"), "");
    await s.push();
    expect((await s.order()).rows).toMatchObject([
      { pushed: { at: expect.any(Number) }, failed: expect.stringContaining("could not lock config file") },
      {},
    ]);
    expect(remote(s.origin)).toHaveLength(1);
    rmSync(join(s.web, ".git", "config.lock"));
    await s.push();
    expect((await s.order()).rows.every((row) => row.pushed && row.failed === undefined)).toBe(true);
  });

  it("has ssh ask nothing, with the command you set for it", async () => {
    const s = await ready("filter");
    mkdirSync(join(root, "bin"));
    const ssh = join(root, "bin", "ssh");
    writeFileSync(ssh, `#!/bin/sh\necho "$@" >> ${root}/asked\necho "Permission denied" >&2\nexit 255\n`, {
      mode: 0o755,
    });
    git(s.web, "config", "core.sshCommand", `${ssh} -i key`);
    git(s.web, "remote", "set-url", "--push", "origin", "git@git.example.com:shop-web.git");
    await s.push();
    expect((await s.order()).rows[0]?.failed).toContain("Permission denied");
    expect(readFileSync(join(root, "asked"), "utf8")).toMatch(/^-i key -o BatchMode=yes .*git@git.example.com/);
  });

  it("passes over a session with nothing to push, and names its address without the sign-in in it", async () => {
    const s = await ready("filter");
    await s.start("idle");
    s.sessions().markDone(s.ids.idle ?? "", true);
    await s.push();
    expect(remote(s.origin)).toHaveLength(1);
    git(s.web, "remote", "set-url", "--push", "origin", "https://ada:secret@git.example.com/shop-web.git");
    expect((await s.order()).to).toBe("https://git.example.com/shop-web.git");
  });

  describe("to Azure DevOps", () => {
    const TO = "git@ssh.dev.azure.com:v3/shop/shop/shop-web";
    /** The same, where `origin` is a repository in Azure DevOps and you are signed in: `ssh` is a script that pushes here. */
    async function inAzure(...names: string[]) {
      const s = await ready(...names);
      const ssh = join(root, "ssh");
      writeFileSync(ssh, `#!/bin/sh\nexec git-receive-pack ${s.origin}\n`, { mode: 0o755 });
      git(s.web, "config", "core.sshCommand", ssh);
      git(s.web, "remote", "set-url", "--push", "origin", TO);
      s.devOps.kept.signedIn = true;
      /** A sync has read your pull requests again. */
      const synced = () => s.landings().pullsChanged("azure", String(++s.devOps.kept.at));
      const pullsOf = async () => (await s.order()).rows.map((row) => row.pull);
      const outOf = (name: string) =>
        s
          .sessions()
          .list()
          .find((one) => one.id === s.ids[name])?.wayOut;
      return { ...s, synced, pullsOf, outOf };
    }

    it("opens none for a session you left out, which then waits for nothing", async () => {
      const s = await inAzure("filter", "export");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.export ?? "", true);
      expect(s.outOf("filter")).toEqual({ next: "push", others: 0, opens: true });
      await s.push();
      expect(s.devOps.openDraft.mock.calls.map(([ask]) => ask.source)).toEqual(["filter"]);
      expect(s.outOf("export")).toEqual({ stays: "left-out", next: null, others: 0, opens: true });
      await s.landings().leaveOut(s.coordinator, s.ids.export ?? "", false);
      expect(s.outOf("export")).toMatchObject({ next: "push" });
      expect(s.outOf("export")).not.toHaveProperty("stays");
    });

    it("opens a draft from each branch right after its push, with the session's name and brief", async () => {
      const s = await inAzure("filter", "export");
      expect((await s.order()).pulls).toBe(true);
      const before = Date.now();
      await s.push();
      const repository = { organization: "shop", project: "shop", repository: "shop-web" };
      expect(s.devOps.openDraft.mock.calls).toEqual(
        ["filter", "export"].map((name) => [
          { ...repository, source: name, target: "main", title: name, description: `Do ${name}.` },
        ]),
      );
      expect(remote(s.origin)).toHaveLength(2);
      const { rows } = await s.order();
      for (const { pushed, pull, failed } of rows) {
        expect([pull?.open, failed]).toEqual([true, undefined]);
        expect(pushed?.at).toBeGreaterThanOrEqual(before);
        expect(pull?.at).toBeGreaterThanOrEqual(pushed?.at ?? 0);
      }
      const out = { next: null, others: 0, opens: true };
      expect(s.outOf("filter")).toEqual({ ...out, pull: { key: expect.anything(), draft: true } });
      expect(s.outOf("export")).toMatchObject({ ...out, pull: { draft: true } });
      expect(s.openedFor).toEqual([
        ["filter", s.coordinator, expect.any(Number), true],
        ["export", s.coordinator, expect.any(Number), true],
      ]);
      s.devOps.openDraft.mockClear();
      await s.push();
      expect(s.devOps.openDraft).not.toHaveBeenCalled();
    });

    it("only pushes while you are signed out or your sign-in doesn't reach it", async () => {
      const s = await inAzure("filter");
      s.devOps.kept.signedIn = false;
      expect((await s.order()).pulls).toBe(false);
      await s.push();
      expect(remote(s.origin)).toHaveLength(1);
      expect(s.devOps.openDraft).not.toHaveBeenCalled();
      await s.order();
      expect(s.outOf("filter")).toEqual({ next: "open", others: 0, opens: false, signIn: "Azure DevOps" });
      // Signed in since: the pull request is what is left.
      s.devOps.kept.signedIn = true;
      await s.synced();
      expect(s.told.at(-1)?.pulls).toBe(true);
      s.pushed.mockClear();
      await s.push();
      expect(s.devOps.openDraft).toHaveBeenCalledOnce();
      expect(s.pushed).not.toHaveBeenCalled();
    });

    it("refuses when you signed in or out since you looked", async () => {
      const s = await inAzure("filter");
      const shown = await s.page();
      s.devOps.kept.signedIn = false;
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow("Something moved since");
      expect(remote(s.origin)).toEqual([]);
    });

    it("stops at the one Azure DevOps refuses with what it said, and the next press opens only what is left", async () => {
      const s = await inAzure("filter", "export");
      s.devOps.openDraft.mockRejectedValueOnce(new Error("Azure DevOps refused the sign-in"));
      await s.push();
      const [first, second] = (await s.order()).rows;
      expect([first?.pushed?.at, first?.pull, first?.failed]).toEqual([
        expect.any(Number),
        undefined,
        "Azure DevOps refused the sign-in",
      ]);
      expect(second?.pushed).toBeUndefined();
      expect(remote(s.origin)).toHaveLength(1);
      s.pushed.mockClear();
      await s.push();
      expect(s.pushed.mock.calls).toEqual([[s.ids.export, s.coordinator, { tip: expect.any(String) }]]);
      expect((await s.pullsOf()).map((pull) => pull?.open)).toEqual([true, true]);
    });

    it("doesn't open a second one beside one you opened yourself", async () => {
      const s = await inAzure("filter");
      const pull = { organization: "shop", project: "Shop", repository: "shop-web", source: "filter", target: "main" };
      s.devOps.listed.push({ ...pull, id: 7, group: "yours" } as InboxPull);
      await s.synced();
      await s.push();
      expect(s.devOps.openDraft).not.toHaveBeenCalled();
      expect(await s.pullsOf()).toMatchObject([{ key: { id: 7 }, open: true, at: null }]);
      // Nor once it is over, for the commits it had.
      await s.synced();
      s.devOps.over.set(7, "completed");
      await s.synced();
      expect(await s.pullsOf()).toMatchObject([{ open: false, at: null }]);
      await s.push();
      expect(s.devOps.openDraft).not.toHaveBeenCalled();
    });

    it("counts one you opened into another branch, as each branch gets one", async () => {
      const s = await inAzure("filter");
      const pull = {
        organization: "shop",
        project: "Shop",
        repository: "shop-web",
        source: "filter",
        target: "export",
      };
      s.devOps.listed.push({ ...pull, id: 7, group: "yours" } as InboxPull);
      await s.synced();
      await s.push();
      expect(s.devOps.openDraft).not.toHaveBeenCalled();
      expect(await s.pullsOf()).toMatchObject([{ key: { id: 7 }, open: true }]);
    });

    it("names one it opened as the list does, whose organization can have capitals that origin lacks", async () => {
      const s = await inAzure("filter");
      await s.push();
      const [opened] = await s.pullsOf();
      if (!opened) throw new Error("None was opened");
      const pull = { project: "Shop", repository: "shop-web", source: "filter", target: "main", draft: true };
      s.devOps.listed.push({ ...opened.key, ...pull, organization: "Shop", group: "yours" } as InboxPull);
      await s.synced();
      expect(await s.pullsOf()).toMatchObject([{ key: { organization: "Shop", id: opened.key.id }, at: opened.at }]);
    });

    it("asks whether one is over before new commits go to it, and has you look again when it is", async () => {
      const s = await inAzure("filter");
      await s.push();
      change(s.at("filter"), { "src/more.ts": "more\n" });
      const shown = await s.page();
      s.devOps.over.set(31, "completed");
      const before = remote(s.origin);
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow("Something moved since");
      expect(remote(s.origin)).toEqual(before);
      await s.push();
      expect(s.devOps.openDraft).toHaveBeenCalledTimes(2);
      expect(await s.pullsOf()).toMatchObject([{ open: true, at: expect.any(Number) }]);
    });

    it("forgets that one couldn't be opened once you opened it yourself", async () => {
      const s = await inAzure("filter");
      s.devOps.openDraft.mockRejectedValueOnce(new Error("Azure DevOps answered 403"));
      await s.push();
      expect((await s.order()).rows[0]?.failed).toBe("Azure DevOps answered 403");
      const pull = { organization: "shop", project: "Shop", repository: "shop-web", source: "filter", target: "main" };
      s.devOps.listed.push({ ...pull, id: 7, group: "yours" } as InboxPull);
      await s.synced();
      expect((await s.order()).rows[0]).not.toHaveProperty("failed");
    });

    it.each([
      ["https://ada:secret@dev.azure.com/shop/shop/_git/shop-web", "https://dev.azure.com/shop/shop/_git/shop-web"],
      ["ssh://git@ssh.dev.azure.com:22/v3/shop/shop/shop-web", "ssh://git@ssh.dev.azure.com:22/v3/shop/shop/shop-web"],
    ])("knows %s as Azure DevOps, and shows no secret in it", async (address, to) => {
      const s = await inAzure("filter");
      git(s.web, "remote", "set-url", "--push", "origin", address);
      expect(await s.order()).toMatchObject({ to, pulls: true });
    });

    it("knows when one is over, also after a quit, and opens another only for new commits", async () => {
      const s = await inAzure("filter");
      await s.push();
      await s.synced();
      expect(s.outOf("filter")?.pull).toBeDefined();
      // More commits go into the one that is open.
      change(s.at("filter"), { "src/more.ts": "more\n" });
      await s.push();
      expect(s.devOps.openDraft).toHaveBeenCalledOnce();
      s.devOps.over.set(31, "abandoned");
      await s.synced();
      expect(await s.pullsOf()).toMatchObject([{ open: false, at: expect.any(Number) }]);
      expect(s.outOf("filter")).toEqual({ next: null, others: 0, opens: true });
      await s.relaunch();
      await s.push();
      expect(await s.pullsOf()).toMatchObject([{ open: false, at: expect.any(Number) }]);
      expect(s.devOps.openDraft).toHaveBeenCalledOnce();
      change(s.at("filter"), { "src/again.ts": "again\n" });
      expect(await s.pullsOf()).toEqual([undefined]);
      await s.push();
      expect(s.devOps.openDraft).toHaveBeenCalledTimes(2);
    });
  });

  describe("to GitHub", () => {
    async function onIt(...names: string[]) {
      const s = await ready(...names);
      const ssh = join(root, "ssh");
      writeFileSync(ssh, `#!/bin/sh\nexec git-receive-pack ${s.origin}\n`, { mode: 0o755 });
      git(s.web, "config", "core.sshCommand", ssh);
      // By SSH's other port: git's own settings can have `git@github.com:` go to GitHub over HTTPS, past the script.
      git(s.web, "remote", "set-url", "--push", "origin", "ssh://git@ssh.github.com:443/harbor/web.git");
      s.gitHub.kept.on = true;
      s.tracked.push("Harbor/web");
      const synced = () => s.landings().pullsChanged("github", String(++s.gitHub.kept.at));
      const pullOf = async () => (await s.order()).rows[0]?.pull;
      return { ...s, synced, pullOf };
    }
    const listed = (more: Partial<InboxPull>) =>
      ({
        ...{ host: "github", organization: "Harbor", repository: "web", repositoryId: "501", group: "yours" },
        ...{ source: "filter", target: "main", draft: true, ...more },
      }) as InboxPull;

    it("opens a draft from each branch right after its push, and shows it until it is merged", async () => {
      const s = await onIt("filter", "export");
      expect(await s.order()).toMatchObject({ host: "github", pulls: true });
      await s.push();
      expect(s.gitHub.openDraft.mock.calls).toEqual(
        ["filter", "export"].map((name) => [
          {
            ...{ organization: "harbor", repository: "web", source: name, target: "main" },
            ...{ title: name, description: `Do ${name}.` },
          },
        ]),
      );
      expect(remote(s.origin)).toHaveLength(2);
      const opened = await s.pullOf();
      expect(opened).toMatchObject({ key: { repositoryId: "501" }, open: true, draft: true, at: expect.any(Number) });
      const id = opened?.key.id ?? 0;
      // You published it since.
      s.gitHub.listed.push(listed({ id, draft: false }));
      await s.synced();
      expect(await s.pullOf()).toMatchObject({ key: { id }, open: true, draft: false });
      s.gitHub.over.set(id, "completed");
      // What Azure DevOps read says nothing of it.
      await s.landings().pullsChanged("azure", "1");
      expect(await s.pullOf()).toMatchObject({ open: true });
      await s.synced();
      expect(await s.pullOf()).toMatchObject({ open: false });
      await s.push();
      expect(s.gitHub.openDraft).toHaveBeenCalledTimes(2);
    });

    it("only pushes while you don't let MoonVane use GitHub, and opens what is left once you do", async () => {
      const s = await onIt("filter");
      s.gitHub.kept.on = false;
      expect(await s.order()).toMatchObject({ host: "github", pulls: false });
      await s.push();
      expect(remote(s.origin)).toHaveLength(1);
      expect(s.gitHub.openDraft).not.toHaveBeenCalled();
      s.gitHub.kept.on = true;
      await s.synced();
      expect(s.told.at(-1)?.pulls).toBe(true);
      await s.push();
      expect(await s.pullOf()).toMatchObject({ open: true });
    });

    it("shows the one that is open already, also from a fork's branch of that name only its own", async () => {
      const s = await onIt("filter");
      s.gitHub.listed.push(listed({ id: 6, fork: "ada/web" }), listed({ id: 7, draft: false }));
      await s.synced();
      await s.push();
      expect(s.gitHub.openDraft).not.toHaveBeenCalled();
      expect(await s.pullOf()).toEqual({
        key: { organization: "Harbor", repositoryId: "501", id: 7 },
        ...{ open: true, draft: false, at: null },
      });
    });

    it("says that one GitHub found open was not opened by MoonVane", async () => {
      const s = await onIt("filter");
      const pull = { organization: "harbor", repositoryId: "501", id: 9 };
      s.gitHub.openDraft.mockResolvedValueOnce({ pull, already: true });
      await s.push();
      expect(await s.pullOf()).toEqual({ key: pull, open: true, draft: false, at: null });
    });

    it("opens nothing where no draft is allowed, until you press the button that opens them ready for review", async () => {
      const s = await onIt("filter", "export");
      const ready = async () => ({ ...shownIn(await s.order()), ready: true as const });
      await expect(s.landings().push(s.coordinator, await ready())).rejects.toThrow("MoonVane opens drafts, unless");
      expect(remote(s.origin)).toEqual([]);
      s.gitHub.openDraft.mockRejectedValueOnce(new NoDrafts("harbor/web doesn't allow draft pull requests"));
      await s.push();
      expect((await s.order()).rows[0]).toMatchObject({ failed: expect.stringContaining("allow"), noDrafts: true });
      await s.landings().push(s.coordinator, await ready());
      expect(s.gitHub.openDraft.mock.calls.map(([ask]) => ask.ready)).toEqual([undefined, true, true]);
      const { rows } = await s.order();
      expect(rows.map((r) => [r.pull?.open, r.pull?.draft, r.failed])).toEqual([
        [true, false, undefined],
        [true, false, undefined],
      ]);
    });

    it("opens one in a repository you don't track, and says that you don't", async () => {
      const s = await onIt("filter");
      s.tracked.length = 0;
      expect((await s.order()).untracked).toBe("harbor/web");
      await s.push();
      expect(await s.pullOf()).toMatchObject({ open: true });
      s.tracked.push("harbor/web");
      await s.synced();
      expect(s.told.at(-1)).not.toHaveProperty("untracked");
    });
  });

  it("leaves out those whose work isn't committed, and refuses one that is built on them", async () => {
    const s = await ready("filter", "export");
    change(s.at("export"), { "new.ts": "new\n" }, false);
    const leaves = [s.ids.export ?? ""];
    await s.landings().push(s.coordinator, shownIn(await s.order(), leaves));
    expect(remote(s.origin)).toEqual([`refs/heads/filter ${tip(s.at("filter"))}`]);
    git(s.at("filter"), "merge", "-q", "--no-edit", "export");
    // Also where your order has it first, and says so.
    await s.order();
    const shown = shownIn(await s.order(), leaves);
    await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow(
      "filter is built on export, which isn't pushed.",
    );
    expect(remote(s.origin)).toHaveLength(1);
  });

  it("pushes one that is built on work that is pushed, though a file is left in that one's folder since", async () => {
    const s = await ready("filter", "export");
    git(s.at("filter"), "merge", "-q", "--no-edit", "export");
    const leaves = [s.ids.filter ?? ""];
    change(s.at("filter"), { "new.ts": "new\n" }, false);
    await s.landings().push(s.coordinator, shownIn(await s.order(), leaves));
    git(s.at("filter"), "add", ".");
    git(s.at("filter"), "commit", "-qm", "New");
    change(s.at("export"), { "scratch.ts": "x\n" }, false);
    await s.landings().push(s.coordinator, shownIn(await s.order(), [s.ids.export ?? ""]));
    expect(remote(s.origin)).toHaveLength(2);
  });

  describe("with a session you left out", () => {
    const files = ["src/filter.ts"];

    it("sends the others, also when that one isn't done, has files that aren't committed and would conflict", async () => {
      const s = await ready("filter", "export");
      change(s.at("export"), { "src/filter.ts": "export's\n" });
      const export_ = s.ids.export ?? "";
      expect(await s.says()).toMatchObject([
        ["filter", { is: "conflict" }],
        ["export", { is: "conflict" }],
      ]);
      await s.landings().leaveOut(s.coordinator, export_, true);
      s.sessions().markDone(export_, false);
      change(s.at("export"), { "scratch.ts": "x\n" }, false);
      // What it would run into if it went still stands on its own row.
      expect(await s.says()).toEqual([
        ["filter", { is: "clean", after: [] }],
        ["export", { is: "conflict", with: ["filter"], target: false, files }],
      ]);
      await s.push();
      expect(remote(s.origin)).toEqual([`refs/heads/filter ${tip(s.at("filter"))}`]);
      expect((await s.order()).rows[1]).toMatchObject({ leftOut: true, tip: tip(s.at("export")) });
    });

    it("keeps that over a quit, and sends it alone once you put it back", async () => {
      const s = await ready("filter", "export");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.export ?? "", true);
      await s.push();
      s.pushed.mockClear();
      await s.relaunch();
      expect((await s.order()).rows.map((row) => row.leftOut)).toEqual([undefined, true]);
      for (const one of s.sessions().list()) if (!one.coordinator) s.sessions().markDone(one.id, true);
      const [coordinator] = s.sessions().list();
      const id = coordinator?.id ?? "";
      await s.landings().push(id, shownIn(await s.order()));
      expect(remote(s.origin)).toHaveLength(1);
      await s.landings().leaveOut(id, s.ids.export ?? "", false);
      await s.landings().push(id, shownIn(await s.order()));
      expect(s.pushed.mock.calls).toEqual([[s.ids.export, id, { tip: tip(s.at("export")) }]]);
      await s.relaunch();
      expect((await s.order()).rows.map((row) => row.leftOut)).toEqual([undefined, undefined]);
    });

    it("refuses one that is built on it, until that one is pushed", async () => {
      const s = await ready("filter", "export");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      expect(await s.says()).toMatchObject([
        ["filter", {}],
        ["export", { is: "built-on", on: ["filter"] }],
      ]);
      await expect(s.push()).rejects.toThrow("export is built on filter, which isn't pushed.");
      expect(remote(s.origin)).toEqual([]);
      git(s.at("filter"), "push", "-q", "origin", "filter");
      await s.push();
      expect(remote(s.origin)).toHaveLength(2);
    });

    /** `export` merged `filter`, which you left out and to which `happens` something then. */
    const since: [string, (s: Awaited<ReturnType<typeof ready>>) => void][] = [
      ["reworded its commit", (s) => git(s.at("filter"), "commit", "-q", "--amend", "-m", "Filter by date")],
      [
        "changed its commit",
        (s) => {
          change(s.at("filter"), { "src/filter.ts": "by date\n" }, false);
          git(s.at("filter"), "commit", "-q", "-a", "--amend", "--no-edit");
        },
      ],
      [
        "was rebased on a newer main",
        (s) => {
          change(s.web, { "ci/test.yml": "test\n" });
          git(s.web, "push", "-q", "origin", "main");
          git(s.at("filter"), "rebase", "-q", "main");
        },
      ],
      ["dropped its commit", (s) => git(s.at("filter"), "reset", "-q", "--hard", "main")],
      ["lost its worktree", (s) => git(s.web, "worktree", "remove", "--force", s.at("filter"))],
      [
        "got its worktree again",
        (s) => {
          git(s.web, "worktree", "remove", "--force", s.at("filter"));
          git(s.web, "worktree", "add", "-q", s.at("filter"), "filter");
        },
      ],
      [
        "went on, after the other one was rebased on a newer main",
        (s) => {
          change(s.web, { "ci/test.yml": "test\n" });
          git(s.web, "push", "-q", "origin", "main");
          git(s.at("export"), "rebase", "-q", "main");
          change(s.at("filter"), { "src/more.ts": "more\n" });
        },
      ],
    ];
    it.each(since)("refuses one that holds its work from before it %s", async (_what, happens) => {
      const s = await ready("filter", "export");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      happens(s);
      const why = new Map((await s.says()) as [string, { on?: string[] }][]).get("export");
      expect(why?.on).toEqual(["filter"]);
      await expect(s.push()).rejects.toThrow("export is built on filter, which isn't pushed.");
      expect(remote(s.origin)).toEqual([]);
    });

    it("refuses one that holds its rebased work, once its worktree was made again", async () => {
      const s = await ready("filter", "export");
      change(s.web, { "ci/test.yml": "test\n" });
      git(s.web, "push", "-q", "origin", "main");
      git(s.at("filter"), "rebase", "-q", "main");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      git(s.web, "worktree", "remove", "--force", s.at("filter"));
      git(s.web, "worktree", "add", "-q", s.at("filter"), "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      await expect(s.push()).rejects.toThrow("export is built on filter, which isn't pushed.");
    });

    it("refuses one that only took its work and has none of its own", async () => {
      const s = await ready("filter", "export");
      git(s.at("export"), "reset", "-q", "--hard", "filter");
      change(s.at("filter"), { "src/more.ts": "more\n" });
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      await expect(s.push()).rejects.toThrow("export is built on filter, which isn't pushed.");
    });

    it("refuses one that picked its commit", async () => {
      const s = await ready("filter", "export");
      git(s.at("export"), "cherry-pick", "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      await expect(s.push()).rejects.toThrow("export is built on filter, which isn't pushed.");
    });

    it("lets the one go whose work it took, and then rebased", async () => {
      const s = await ready("filter", "export");
      git(s.at("filter"), "merge", "-q", "--no-edit", "export");
      change(s.web, { "ci/test.yml": "test\n" });
      git(s.web, "push", "-q", "origin", "main");
      git(s.at("filter"), "rebase", "-q", "main");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      await s.push();
      expect(remote(s.origin)).toEqual([`refs/heads/export ${tip(s.at("export"))}`]);
    });

    it("lets one go that holds only what was pushed of it, also when it changed or its worktree went", async () => {
      const s = await ready("filter", "export");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      git(s.at("filter"), "push", "-q", "origin", "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      git(s.at("filter"), "commit", "-q", "--amend", "-m", "Filter by date");
      expect((await s.order()).rows.find((row) => row.session === s.ids.export)?.holds).toBeUndefined();
      git(s.web, "worktree", "remove", "--force", s.at("filter"));
      await s.push();
      expect(remote(s.origin)).toHaveLength(2);
    });

    it("lets one go that holds its work once that is pushed, also when its worktree went then", async () => {
      const s = await ready("filter", "export");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      git(s.at("filter"), "push", "-q", "origin", "filter");
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      git(s.web, "worktree", "remove", "--force", s.at("filter"));
      await s.push();
      expect(remote(s.origin)).toHaveLength(2);
    });

    it("holds what is built on it against none of the others either, and says that it stays too", async () => {
      const s = await ready("filter", "export", "upgrade");
      git(s.at("export"), "merge", "-q", "--no-edit", "filter");
      change(s.at("upgrade"), { "src/filter.ts": "upgrade's\n" });
      await s.order();
      await s.landings().leaveOut(s.coordinator, s.ids.filter ?? "", true);
      expect(Object.fromEntries(await s.says())).toMatchObject({
        export: { is: "built-on" },
        upgrade: { is: "clean", after: [] },
      });
      const wayOut = (name: string) =>
        s
          .sessions()
          .list()
          .find((one) => one.id === s.ids[name])?.wayOut;
      expect(wayOut("export")).toMatchObject({ stays: "built-on", next: null });
      expect(wayOut("upgrade")).toMatchObject({ next: "push", others: 0 });
      await s.landings().push(s.coordinator, shownIn(await s.order(), [s.ids.export ?? ""]));
      expect(remote(s.origin)).toEqual([`refs/heads/upgrade ${tip(s.at("upgrade"))}`]);
    });

    it("pushes nothing for a page from before you left it out", async () => {
      const s = await ready("filter", "export");
      const shown = await s.page();
      await s.landings().leaveOut(s.coordinator, s.ids.export ?? "", true);
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow("Something moved since");
      expect(remote(s.origin)).toEqual([]);
    });

    it("says why when that can't be kept, and then doesn't show it as left out", async () => {
      const s = await ready("filter", "export");
      await s.order();
      mkdirSync(join(root, "left-out.json"));
      await expect(s.landings().leaveOut(s.coordinator, s.ids.export ?? "", true)).rejects.toThrow("left-out.json");
      expect((await s.order()).rows.some((row) => row.leftOut)).toBe(false);
    });
  });

  describe("is refused, with nothing pushed,", () => {
    type Ready = Awaited<ReturnType<typeof ready>>;
    const cases: [string, RegExp, (s: Ready) => unknown][] = [
      ["while a session isn't done", /^export isn't done/, (s) => s.sessions().markDone(s.ids.export ?? "", false)],
      ["while a card of one waits", /^export isn't done/, (s) => s.cards.add(s.ids.export ?? "")],
      ["when one stopped", /^export isn't done/, (s) => s.sessions().stop(s.ids.export ?? "")],
      [
        "with a file that isn't committed",
        /^export has changes that aren't committed/,
        (s) => change(s.at("export"), { "new.ts": "new\n" }, false),
      ],
      [
        "with a commit you didn't see",
        /^Something moved since/,
        (s) => change(s.at("export"), { "src/new.ts": "new\n" }),
      ],
      [
        "in another order than you saw",
        /^Something moved since/,
        (s) => s.landings().move(s.coordinator, s.ids.export ?? "", -1),
      ],
      ["with a session you didn't see", /^late isn't done/, (s) => s.start("late")],
      [
        "to another address than you saw",
        /^Something moved since/,
        (s) => git(s.web, "remote", "set-url", "--push", "origin", join(root, "elsewhere.git")),
      ],
      ["without an origin", /no remote named origin/, (s) => git(s.web, "remote", "rename", "origin", "upstream")],
      [
        "when two would conflict",
        /^export would conflict in src\/filter.ts|^filter would conflict in src\/filter.ts/,
        (s) => change(s.at("export"), { "src/filter.ts": "export's\n" }),
      ],
      ["with one whose worktree is gone", /^export/, (s) => rmSync(s.at("export"), { recursive: true, force: true })],
      ["with one on no branch", /^export is on no branch/, (s) => git(s.at("export"), "checkout", "-q", "--detach")],
      [
        "with one on a branch that isn't its own",
        /^export is on release, which isn't the branch MoonVane made for it/,
        (s) => git(s.at("export"), "checkout", "-q", "-b", "release"),
      ],
    ];
    it.each(cases)("%s", async (_when, why, happens) => {
      const s = await ready("filter", "export");
      const shown = await s.page();
      await happens(s);
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow(why);
      expect(remote(s.origin)).toEqual([]);
      expect(s.pushed).not.toHaveBeenCalled();
      expect((await s.order()).pushing).toBeUndefined();
    });

    it("from a session on the branch the work lands on", async () => {
      const s = await ready("filter");
      git(s.web, "checkout", "-q", "--detach");
      git(s.at("filter"), "checkout", "-q", "main");
      change(s.at("filter"), { "src/main.ts": "main\n" });
      const main = git(s.origin, "rev-parse", "main");
      await expect(s.push()).rejects.toThrow("MoonVane never pushes to that");
      expect(git(s.origin, "rev-parse", "main")).toBe(main);
    });

    it("for any session but a coordinator, and while one runs, which also keeps the order", async () => {
      const s = await ready("filter", "export");
      const shown = await s.page();
      await expect(s.landings().push(s.ids.filter ?? "", shown)).rejects.toThrow("Only a coordinator has an order.");
      const first = s.landings().push(s.coordinator, shown);
      await expect(s.landings().push(s.coordinator, shown)).rejects.toThrow("pushing already");
      await expect(s.move("filter", 1)).rejects.toThrow("pushing in this order now");
      await first;
      expect(remote(s.origin)).toHaveLength(2);
    });
  });
});

describe("Commit on a row", () => {
  /** A session with a changed file and a new one that aren't committed, and the commit it is at. */
  async function left() {
    vi.stubEnv("GIT_CONFIG_COUNT", "2");
    for (const [i, [key, value]] of [
      ["user.name", "You"],
      ["user.email", "you@example.com"],
    ].entries()) {
      vi.stubEnv(`GIT_CONFIG_KEY_${i}`, key);
      vi.stubEnv(`GIT_CONFIG_VALUE_${i}`, value);
    }
    const s = await setup("filter");
    change(s.at("filter"), { "ci/build.yml": "mine\n", "src/new.ts": "new\n" }, false);
    await s.order();
    const id = s.ids.filter ?? "";
    const log = () => git(s.at("filter"), "log", "--format=%s", "main..HEAD");
    return { ...s, id, log, commit: (files = 2) => s.landings().commit(s.coordinator, id, files) };
  }
  afterEach(() => void vi.unstubAllEnvs());

  it("commits all of it on the session's branch, under its name, and pushes nothing", async () => {
    const s = await left();
    await s.commit();
    expect(s.log()).toBe("filter");
    expect(git(s.at("filter"), "status", "--porcelain")).toBe("");
    expect(git(s.at("filter"), "show", "--name-only", "--format=").split("\n")).toEqual(["ci/build.yml", "src/new.ts"]);
    expect(s.committed).toHaveBeenCalledExactlyOnceWith(s.id);
    expect(git(s.origin, "for-each-ref", "--format=%(refname)", "refs/heads")).toBe("refs/heads/main");
    expect((await s.order()).rows[0]?.why).toMatchObject({ is: "clean" });
  });

  it("runs no hook of the repository's, which a session can have written", async () => {
    const s = await left();
    writeFileSync(join(s.web, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    await s.commit();
    expect(s.log()).toBe("filter");
  });

  it("is refused for another number of files than you saw, on another branch, and while a card waits", async () => {
    const s = await left();
    await expect(s.commit(1)).rejects.toThrow("Its folder changed since the page had it.");
    s.cards.add(s.id);
    await expect(s.commit()).rejects.toThrow("Something still works in the folder of filter.");
    s.cards.clear();
    const works = vi.spyOn(s.sessions(), "worksIn").mockReturnValueOnce(false).mockReturnValueOnce(true);
    // It began while git was asked.
    await expect(s.commit()).rejects.toThrow("Something still works in the folder of filter.");
    works.mockRestore();
    git(s.at("filter"), "checkout", "-q", "-b", "other");
    await expect(s.commit()).rejects.toThrow("Its folder changed since the page had it.");
    await s.order();
    await expect(s.commit()).rejects.toThrow("filter isn't on the branch MoonVane made for it.");
    expect(s.log()).toBe("");
    expect(s.committed).not.toHaveBeenCalled();
  });

  it("takes a name that begins with # whatever git's settings say of comments", async () => {
    const s = await left();
    git(s.web, "config", "commit.cleanup", "strip");
    s.sessions().rename(s.id, "#4211 Date filter");
    await s.commit();
    expect(s.log()).toBe("#4211 Date filter");
  });

  it("is refused with a repository of its own in the folder, whose files would stay behind", async () => {
    const s = await left();
    git(s.at("filter"), "init", "-q", "vendor/lib");
    change(join(s.at("filter"), "vendor/lib"), { "lib.ts": "lib\n" });
    await s.order();
    await expect(s.commit(3)).rejects.toThrow("vendor/lib/ is a git repository of its own");
    expect(s.log()).toBe("");
  });

  it("is refused in the middle of a merge conflict, which would commit its marks", async () => {
    const s = await setup("filter");
    change(s.at("filter"), { "ci/build.yml": "mine\n" });
    change(s.web, { "ci/build.yml": "theirs\n" });
    expect(() => git(s.at("filter"), "merge", "main")).toThrow();
    await s.order();
    await expect(s.landings().commit(s.coordinator, s.ids.filter ?? "", 1)).rejects.toThrow(
      "Its folder has a merge conflict that isn't resolved.",
    );
  });
});
