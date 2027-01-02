import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { MainMsg } from "@moonvane/core/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type OpenSession,
  type SessionInfo,
  type SessionProcess,
  Sessions,
} from "../../../src/main/sessions/sessions.js";
import { WorkspaceStore } from "../../../src/main/windows/workspace-store.js";
import { type Group, type Layout, panes, type Workspace } from "../../../src/shared/workspaces.js";

vi.mock("node:fs/promises", { spy: true });

const ID = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const link = { file: "/work/b/docs/handoffs/b/1-to-2.md", phase: 1, tokens: 520, from: ID, at: 1_766_000_000_000 };
const A: OpenSession = {
  cwd: "/work/a",
  resume: null,
  mode: null,
  model: null,
  title: null,
  handoff: null,
  done: false,
  doneAt: null,
  doneByClaude: null,
  wasDone: false,
  readOnly: false,
  pull: null,
  own: null,
  head: null,
  push: null,
  item: null,
  coordinator: null,
  startedBy: null,
  startedIn: null,
  folders: [],
  begunAt: null,
  queued: null,
  turns: 0,
  tokens: 0,
  wakes: 0,
  link: null,
  lookedAt: null,
  passedOn: null,
  cut: false,
  cutBeside: false,
  brief: null,
  firstMessage: null,
  activeAt: 1000,
};

class FakeProcess extends EventEmitter implements SessionProcess {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  killed = false;
  postMessage(_msg: MainMsg): void {}
  ready(): void {
    this.emit("message", { type: "ready" });
  }
  exit(code: number): void {
    this.emit("exit", code);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.exit(0));
    return true;
  }
}

function tempDir(prefix = "workspace-store-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function draw(rows: readonly Workspace[]): string[] {
  const one = (l: Layout): string =>
    l.kind === "pane"
      ? `[${l.tabs.map((t) => (t === l.active ? `${t}*` : t)).join(" ")}]`
      : `(${one(l.a)} ${l.dir === "row" ? "|" : "/"} ${one(l.b)})`;
  return rows.map((r) => `${one(r.root)} @${r.focus}`);
}

const paneOf = (rows: readonly Workspace[], session: string) =>
  rows.flatMap((r) => panes(r.root)).find((p) => p.tabs.includes(session))?.id as string;

/** The stores of the test that runs. */
const stores: WorkspaceStore[] = [];

function harness(
  file = join(tempDir(), "open-sessions.json"),
  phasesBefore: (session: string) => readonly string[] = () => [],
) {
  const forked: { cwd: string; proc: FakeProcess }[] = [];
  const changes: Workspace[][] = [];
  const groups: Group[][] = [];
  const saveErrors: unknown[] = [];
  const errors: { what: string; err: unknown }[] = [];
  let changedCalls = 0;

  const store = new WorkspaceStore({
    file,
    onChange: (next) => changes.push(next),
    onGroups: (next) => groups.push(next),
    onSaveError: (err) => saveErrors.push(err),
    onError: (what, err) => {
      errors.push({ what, err });
      return `e${errors.length}`;
    },
    phasesBefore,
  });
  stores.push(store);

  const sessions = new Sessions(
    (cwd) => {
      const proc = new FakeProcess();
      forked.push({ cwd, proc });
      return proc;
    },
    {
      forked: () => {},
      changed: () => {
        changedCalls += 1;
        store.syncSessions(sessions);
      },
      died: () => {},
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );

  return { file, store, sessions, forked, changes, groups, saveErrors, errors, changedCalls: () => changedCalls };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// The next test may count what is written, and a store that still saves would count there.
afterEach(async () => {
  for (const store of stores.splice(0)) {
    store.freezeForQuit();
    await store.flushed();
  }
});

describe("WorkspaceStore", () => {
  it("restores saved sessions and multi-pane workspaces in one batch with a single atomic write", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    const savedSessions: OpenSession[] = [
      {
        cwd: "/work/a",
        resume: ID,
        mode: "plan",
        model: "sonnet",
        title: "Fix the login",
        handoff: null,
        done: true,
        doneAt: null,
        doneByClaude: 1_766_000_000_000,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: null,
        startedBy: 2,
        startedIn: null,
        folders: [],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 0,
        link: "3a1b5c7d",
        lookedAt: null,
        passedOn: null,
        cut: false,
        cutBeside: false,
        brief: null,
        firstMessage: null,
        activeAt: 1_766_000_000_000,
      },
      {
        cwd: "/work/b",
        resume: null,
        mode: null,
        model: null,
        title: null,
        handoff: link,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" },
        coordinator: null,
        startedBy: 2,
        startedIn: "/work/d",
        folders: [],
        begunAt: 1_781_500_000_000,
        queued: null,
        turns: 6,
        tokens: 5200,
        wakes: 0,
        link: "9f2c41d7",
        lookedAt: null,
        passedOn: null,
        cut: false,
        cutBeside: false,
        brief: "Fix the dates.",
        firstMessage: null,
        skill: { name: "team-review", of: "3a1b5c7d", at: 1_765_999_000_000 },
        activeAt: 1_766_000_000_000,
      },
      {
        cwd: "/work/c",
        resume: null,
        mode: "acceptEdits",
        model: null,
        title: null,
        handoff: null,
        done: false,
        doneAt: null,
        doneByClaude: null,
        wasDone: false,
        readOnly: false,
        pull: null,
        own: null,
        head: null,
        push: null,
        item: null,
        coordinator: { mode: "auto", model: "opus" },
        startedBy: null,
        startedIn: null,
        folders: ["/work/d"],
        begunAt: null,
        queued: null,
        turns: 0,
        tokens: 0,
        wakes: 3,
        link: "70e6d2b8",
        lookedAt: 1_781_500_100_000,
        passedOn: null,
        cut: false,
        cutBeside: false,
        brief: null,
        firstMessage: "Go on with the export.",
        pushUntold: "4f2a90c1d3",
        schedule: "weekdays",
        makes: "5d0c6a1e-9b7f-4c3a-8e2d-1f4b6a7c8d9e",
        skill: {
          name: "team-review",
          pull: {
            ...{ organization: "contoso", project: "Shop", repositoryId: "r-1", id: 7, title: "Retry payments" },
            ...{ repository: "web-shop", source: "retry", me: "me" },
          },
        },
        reviews: [
          {
            ...{ by: "team-review", at: 1_766_000_000_000, from: 1_765_999_000_000 },
            findings: [
              {
                ...{ path: "a.ts", line: 3, severity: "blocking" as const, verified: true, title: "Charged twice" },
                ...{ happens: "It charges again.", proof: "Ran it.", fix: "Wait.", text: "Could this wait?" },
                ...{ ticked: true, before: ["charge();"] },
              },
            ],
          },
          { by: "security-review", at: 1_766_000_000_000, from: 1_766_000_000_000, findings: [], over: true as const },
        ],
        comments: [
          {
            ...{ path: "a.ts", line: 3, removed: false, text: "Rename it.", n: 1, settled: true as const },
            answer: { state: "fixed" as const, text: "Renamed.", changed: [{ path: "a.ts", line: 4 }] },
          },
        ],
        activeAt: 1_766_000_000_000,
      },
    ];
    const savedWorkspaces = [
      {
        root: { dir: "row" as const, ratio: 0.4, a: { tabs: [1, 2], active: 2 }, b: { tabs: [0], active: 0 } },
        focus: 0,
      },
    ];
    writeFileSync(file, JSON.stringify({ sessions: savedSessions, workspaces: savedWorkspaces }));

    const { store, sessions, forked, changes, changedCalls } = harness(file);
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();

    expect(changedCalls()).toBe(1);
    expect(changes).toHaveLength(1);
    expect(draw(store.list())).toEqual(["([2 3*] | [1*]) @1"]);
    // One atomic write for the whole restored batch, not N+1 writes overwriting disk with single rows.
    expect(renameSpy).toHaveBeenCalledTimes(1);
    expect(existsSync(`${file}.moonvane.tmp`)).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      ...{ sessions: savedSessions, groups: [], workspaces: savedWorkspaces, quitAt: null, countedOnce: true },
    });

    for (const f of forked) f.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
  });

  it("reads a legacy array-only file from before workspaces, names, Mark done and model", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    writeFileSync(file, '[{"cwd":"/work/a","resume":null,"mode":null}]');

    const { store, sessions, forked } = harness(file);
    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();

    expect(draw(store.list())).toEqual(["[1*] @1"]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...A, activeAt: null, link: expect.any(String) }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
      groups: [],
      countedOnce: true,
    });
    forked[0]?.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
  });

  it("keeps who a review began as and its project, and reads one from before they were kept", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    const pull = { organization: "shop", repositoryId: "r1", id: 7, title: "Pay", repository: "web", source: "pay" };
    const reviews = [
      { ...A, readOnly: true, pull: { ...pull, me: "kim", project: "Map app" } },
      { ...A, readOnly: true, pull: { ...pull, id: 8 } },
    ];
    writeFileSync(file, JSON.stringify(reviews));

    const { store, sessions } = harness(file);
    await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();
    const kept = JSON.parse(readFileSync(file, "utf8")) as { sessions: OpenSession[] };
    expect(kept.sessions.map((s) => s.pull)).toEqual(reviews.map((r) => r.pull));
  });

  it("keeps the settings you trusted in a session across launches", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    writeFileSync(file, JSON.stringify([{ ...A, trusted: "f1" }, A]));

    const { store, sessions } = harness(file);
    await store.restore(sessions, { dir: null, baseDir: dir });
    await store.flushed();
    const kept = JSON.parse(readFileSync(file, "utf8")) as { sessions: OpenSession[] };
    expect(kept.sessions.map((s) => s.trusted)).toEqual(["f1", undefined]);
  });

  it("reads a push from before one said who made it and when", async () => {
    const dir = tempDir();
    const file = join(dir, "open-sessions.json");
    const push = { iteration: 3, answered: 2, threads: 4 };
    writeFileSync(file, JSON.stringify([{ ...A, push }]));

    const { store, sessions, forked } = harness(file);
    const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
    forked[0]?.proc.ready();
    expect(await failures).toEqual([]);
    expect(sessions.list()).toMatchObject([{ push: { ...push, by: null, at: null } }]);
    await store.flushed();
  });

  it("preserves an unreadable file untouched on disk when no sessions start and reports why it failed", async () => {
    const dir = tempDir();
    const cases: readonly [string, RegExp][] = [
      ["{", /JSON/],
      ['{"cwd":"/work/a"}', /is not a list of sessions/],
      ['[{"resume":null,"mode":null}]', /a session has no folder/],
      ['[{"cwd":"/a","resume":"../../etc","mode":null}]', /is not a session id/],
      ['[{"cwd":"/a","resume":null,"mode":"bypassPermissions"}]', /mode must be one of/],
      ['[{"cwd":"/a","resume":null,"mode":null,"title":3}]', /title is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"done":"yes"}]', /done is not true or false/],
      ['[{"cwd":"/a","resume":null,"mode":null,"handoff":{"file":"/a/h.md"}}]', /handoff is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"coordinator":true}]', /coordinator is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"coordinator":{"mode":"yolo"}}]', /mode must be one of/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedBy":"1"}]', /startedBy is not a place/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedBy":0}]', /started by one that is no coordinator/],
      ['[{"cwd":"/a","resume":null,"mode":null,"startedIn":1}]', /startedIn is not a folder/],
      ['[{"cwd":"/a","resume":null,"mode":null,"workLink":1}]', /workLink is not a link/],
      ['[{"cwd":"/a","resume":null,"mode":null,"plan":{"draft":{}}}]', /plan is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"folders":["/b",1]}]', /folders are not a list of folders/],
      ['[{"cwd":"/a","resume":null,"mode":null,"brief":1}]', /brief is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"firstMessage":1}]', /firstMessage is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"pushUntold":true}]', /pushUntold is not a commit/],
      ['[{"cwd":"/a","resume":null,"mode":null,"schedule":true}]', /schedule is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"makes":7}]', /template draft is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"skill":{"name":"team-review"}}]', /review skill is not one/],
      ['[{"cwd":"/a","resume":null,"mode":null,"reviews":[{"by":"team-review"}]}]', /changes isn't whole/],
      ['[{"cwd":"/a","resume":null,"mode":null,"comments":[{"path":"a.ts","n":1}]}]', /review are not ones/],
      ['[{"cwd":"/a","resume":null,"mode":null,"trusted":true}]', /trusted is not a fingerprint/],
      ['[{"cwd":"/a","resume":null,"mode":null,"clean":1}]', /clean is not a branch/],
      ['[{"cwd":"/a","resume":null,"mode":null,"begunAt":"now"}]', /begunAt is not a time/],
      ['[{"cwd":"/a","resume":null,"mode":null,"turns":null}]', /turns is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"tokens":"many"}]', /tokens is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"wakes":"many"}]', /wakes is not a number/],
      ['[{"cwd":"/a","resume":null,"mode":null,"link":2}]', /link is not text/],
      ['[{"cwd":"/a","resume":null,"mode":null,"lookedAt":"today"}]', /lookedAt is not a time/],
      ['[{"cwd":"/a","resume":null,"mode":null,"passedOn":{"question":"Add it?"}}]', /passedOn is not a question/],
      [
        '[{"cwd":"/a","resume":null,"mode":null,"push":{"iteration":3,"answered":2,"threads":4,"by":5}}]',
        /push is not one/,
      ],
      ['[{"cwd":"/a","resume":null,"mode":null,"item":{"id":9108}}]', /named by its organization/],
      ['[{"cwd":"/a","resume":null,"mode":null,"cut":1}]', /cut is not true, false, quit or crash/],
      ['{"sessions":[],"quitAt":"yesterday"}', /quitAt is not a time/],
    ];
    for (const [content, pattern] of cases) {
      const file = join(tempDir(), "open-sessions.json");
      writeFileSync(file, content);
      const { store, sessions, changes } = harness(file);
      const renameSpy = vi.mocked(fsPromises.rename);
      renameSpy.mockClear();

      const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
      store.freezeForQuit();
      await store.flushed();

      expect(changes).toEqual([]);
      expect(renameSpy).not.toHaveBeenCalled();
      expect(readFileSync(file, "utf8")).toBe(content);
      expect(await failures).toEqual([
        { session: null, what: expect.any(String), why: expect.stringMatching(pattern), id: "e1" },
      ]);
    }
  });

  it("falls back to single-row workspaces with a layout error when the saved workspaces section is invalid", async () => {
    const dir = tempDir();
    const savedSessions = [A, { ...A, cwd: "/work/b" }];
    const cases: readonly [unknown, RegExp][] = [
      [{ root: { tabs: [0], active: 0 }, focus: 0 }, /workspaces is not a list/],
      [[{ root: { tabs: [0], active: 0 }, focus: 1 }], /focuses a session it doesn't hold/],
      [[{ root: { tabs: [2], active: 2 }, focus: 2 }], /isn't in the list/],
      [[{ root: { tabs: [0], active: 0 }, focus: 0, group: "g1" }], /in a group that isn't there/],
      [
        [{ root: { dir: "row", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [0], active: 0 } }, focus: 0 }],
        /two places/,
      ],
      [[{ root: { tabs: [0], active: 1 }, focus: 0 }], /doesn't hold/],
      [
        [{ root: { dir: "up", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 }],
        /split is not one/,
      ],
    ];
    for (const [workspaces, pattern] of cases) {
      const file = join(tempDir(), "open-sessions.json");
      const groups = [{ id: "g2", name: "Later" }];
      writeFileSync(file, JSON.stringify({ sessions: savedSessions, workspaces, groups }));
      const { store, sessions, forked } = harness(file);

      const { failures } = await store.restore(sessions, { dir: null, baseDir: dir });
      expect(draw(store.list())).toEqual(["[1*] @1", "[2*] @2"]);
      expect(store.groups()).toEqual(groups);
      for (const f of forked) f.proc.ready();
      expect(await failures).toEqual([
        { session: null, what: expect.any(String), why: expect.stringMatching(pattern), id: "e1" },
      ]);
      await store.flushed();
    }
  });

  it("reuses a restored session matching --dir and starts a fresh one if that restored session fails ready", async () => {
    const projectA = tempDir("proj-a-");
    const fileOk = join(tempDir(), "open-sessions.json");
    writeFileSync(fileOk, JSON.stringify({ sessions: [{ ...A, cwd: projectA, resume: ID }], workspaces: [] }));

    // Case 1: restored session in --dir succeeds -> reused, no second process started.
    const ok = harness(fileOk);
    const resOk = await ok.store.restore(ok.sessions, { dir: projectA, baseDir: tmpdir() });
    expect(ok.forked).toHaveLength(1);
    ok.forked[0]?.proc.ready();
    expect(await resOk.failures).toEqual([]);
    expect(ok.forked).toHaveLength(1);
    await ok.store.flushed();

    // Case 2: restored session in --dir fails before ready -> falls back to starting a fresh session in --dir.
    const fileFail = join(tempDir(), "open-sessions.json");
    writeFileSync(fileFail, JSON.stringify({ sessions: [{ ...A, cwd: projectA, resume: ID }], workspaces: [] }));
    const fail = harness(fileFail);
    const resFail = await fail.store.restore(fail.sessions, {
      dir: projectA,
      baseDir: tmpdir(),
    });
    expect(fail.forked).toHaveLength(1);

    fail.forked[0]?.proc.exit(1);
    await vi.waitFor(() => expect(fail.forked).toHaveLength(2));
    expect(fail.forked[1]?.cwd).toBe(projectA);
    fail.forked[1]?.proc.ready();

    const list = await resFail.failures;
    expect(list).toMatchObject([{ session: "1", what: `Resuming the session in ${projectA}`, id: "e1" }]);
    expect(fail.sessions.list()).toMatchObject([
      { id: "1", cwd: projectA, state: "stopped" },
      { id: "2", cwd: projectA, state: "running" },
    ]);
    await fail.store.flushed();
  });

  it("opens the launch in a session of its own when only a coordinator is in --dir", async () => {
    const project = tempDir("proj-a-");
    const file = join(tempDir(), "open-sessions.json");
    const coordinator = { ...A, cwd: project, coordinator: { mode: null, model: null } };
    writeFileSync(file, JSON.stringify({ sessions: [coordinator], workspaces: [] }));
    const { store, sessions, forked } = harness(file);
    const restoring = store.restore(sessions, { dir: project, baseDir: tmpdir() });
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    for (const f of forked) f.proc.ready();
    const { failures } = await restoring;
    expect(await failures).toEqual([]);
    expect(sessions.list()).toMatchObject([
      { id: "1", coordinator: {} },
      { id: "2", cwd: project },
    ]);
    await store.flushed();
  });

  it("starts a new session for a --dir not in saved sessions, and lists both before either is ready", async () => {
    const projectA = tempDir("proj-a-");
    const projectB = tempDir("proj-b-");
    const file = join(tempDir(), "open-sessions.json");
    writeFileSync(file, JSON.stringify({ sessions: [{ ...A, cwd: projectA }], workspaces: [] }));

    const { store, sessions, forked } = harness(file);
    // The window waits for this list, so it can't wait for a session to start.
    const { failures } = await store.restore(sessions, { dir: projectB, baseDir: tmpdir() });
    expect(sessions.list()).toMatchObject([
      { cwd: projectA, state: "starting" },
      { cwd: projectB, state: "starting" },
    ]);
    for (const f of forked) f.proc.ready();
    expect(await failures).toEqual([]);
    await store.flushed();
    expect(draw(store.list())).toEqual(["[1*] @1", "[2*] @2"]);
  });

  it("starts no session once MoonVane quits while it reads the file, nor for a --dir that is gone", async () => {
    const file = join(tempDir(), "open-sessions.json");
    const saved = JSON.stringify({ sessions: [A], workspaces: [] });
    writeFileSync(file, saved);

    const quits = harness(file);
    const restoring = quits.store.restore(quits.sessions, { dir: tempDir("proj-"), baseDir: tmpdir() });
    quits.store.freezeForQuit();
    expect(await (await restoring).failures).toEqual([]);
    expect(quits.forked).toEqual([]);

    const gone = harness(file);
    const at = { dir: "/no/such/folder", baseDir: tmpdir() };
    await expect(gone.store.restore(gone.sessions, at)).rejects.toThrow("/no/such/folder does not exist");
    expect(gone.forked).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe(saved);
  });

  it("opens cleanly with no session on a clean install without --dir, and starts in --dir when provided", async () => {
    const file = join(tempDir(), "open-sessions.json");
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const clean = harness(file);
    const r1 = await clean.store.restore(clean.sessions, {
      dir: null,
      baseDir: tmpdir(),
    });
    await clean.store.flushed();
    expect(clean.forked).toEqual([]);
    expect(await r1.failures).toEqual([]);
    expect(renameSpy).not.toHaveBeenCalled();

    const project = tempDir("proj-pick-");
    const withDir = harness(file);
    const restorePromise = withDir.store.restore(withDir.sessions, {
      dir: project,
      baseDir: tmpdir(),
    });
    await vi.waitFor(() => expect(withDir.forked).toHaveLength(1));
    withDir.forked[0]?.proc.ready();
    const r2 = await restorePromise;
    await withDir.store.flushed();
    expect(await r2.failures).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...A, cwd: project, activeAt: expect.any(Number), link: expect.any(String) }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
      groups: [],
      countedOnce: true,
    });
  });

  it("mutates workspaces via move, activate, resize and even, notifying listeners and persisting by session index", async () => {
    const { file, store, sessions, forked, changes } = harness();
    const started = ["/work/a", "/work/b", "/work/c"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    changes.length = 0;

    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    expect(draw(store.list())).toEqual(["([1*] | [2*]) @2", "[3*] @3"]);
    store.move("3", { pane: paneOf(store.list(), "1"), zone: "centre" });
    expect(draw(store.list())).toEqual(["([1 3*] | [2*]) @3"]);
    store.activate("1");
    expect(draw(store.list())).toEqual(["([1* 3] | [2*]) @1"]);

    const row = store.list()[0];
    const splitId = row?.root.kind === "split" ? row.root.id : "";
    store.resize(splitId, 0.3);
    store.resize(splitId, 0.72);
    await store.flushed();

    expect(changes).toHaveLength(5);
    expect(JSON.parse(readFileSync(file, "utf8")).workspaces).toEqual([
      { root: { dir: "row", ratio: 0.72, a: { tabs: [0, 2], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 },
    ]);

    store.even(row?.id as string);
    await store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8")).workspaces).toEqual([
      { root: { dir: "row", ratio: 0.5, a: { tabs: [0, 2], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 0 },
    ]);

    const countBeforeError = changes.length;
    expect(() => store.move("99", "own")).toThrow("No session 99 in a workspace");
    expect(changes).toHaveLength(countBeforeError);
  });

  it("keeps your groups, their order and what is in them across launches, and the workspaces of one you remove", async () => {
    const { file, store, sessions, forked, groups } = harness();
    const started = ["/work/a", "/work/b", "/work/c"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    const release = store.makeGroup("New group", "2");
    const later = store.makeGroup("Later", "3");
    store.renameGroup(release, "Release 4.2");
    store.orderGroups([later, release]);
    store.putInGroup("1", release);
    store.putInGroup("3", null);
    const own = [
      { id: later, name: "Later" },
      { id: release, name: "Release 4.2" },
    ];
    expect(groups.at(-1)).toEqual(own);
    expect(() => store.putInGroup("1", "gone")).toThrow("No group gone");
    await store.flushed();

    const next = harness(file);
    await next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    expect(next.groups).toEqual([own]);
    expect(next.store.groups()).toEqual(own);
    expect(next.store.list().map((r) => r.group)).toEqual([release, release, undefined]);
    next.store.removeGroup(release);
    expect(next.store.groups().map((g) => g.name)).toEqual(["Later"]);
    expect(next.store.list().map((r) => [r.focus, r.group])).toEqual([
      ["1", undefined],
      ["2", undefined],
      ["3", undefined],
    ]);
  });

  it("keeps a coordinator's row for it and the sessions it starts, wherever one is moved", async () => {
    const { store, sessions, forked, file } = harness();
    const coordinator = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    forked[0]?.proc.ready();
    const by = await coordinator;
    void sessions.start("/work/b", null);
    void sessions.startFor(by, "/trees/dates", "Dates", "Fix the dates.");
    void sessions.startFor(by, "/trees/export", "Export", "Add an export.");
    expect(draw(store.list())).toEqual(["[1* 3 4] @1", "[2*] @2"]);
    store.move("3", "own");
    expect(draw(store.list())).toEqual(["[1* 4 3] @1", "[2*] @2"]);
    store.move("4", { pane: paneOf(store.list(), "2"), zone: "right" });
    expect(draw(store.list())).toEqual(["[1* 3 4] @1", "[2*] @2"]);
    // A split in the coordinator's own row stays.
    store.move("4", { pane: paneOf(store.list(), "1"), zone: "right" });
    expect(draw(store.list())).toEqual(["([1* 3] | [4*]) @4", "[2*] @2"]);
    // Another session gets no place beside them, nor the coordinator one in another's row.
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "left" });
    expect(draw(store.list())).toEqual(["([1* 3] | [4*]) @1", "[2*] @2"]);
    store.move("1", { pane: paneOf(store.list(), "2"), zone: "centre" });
    expect(draw(store.list())).toEqual(["[1* 3 4] @1", "[2*] @2"]);
    await store.flushed();

    // One dragged out or in before that couldn't happen goes back to where it belongs.
    const saved = JSON.parse(readFileSync(file, "utf8"));
    const row = (tabs: number[]) => ({ root: { tabs, active: tabs[0] }, focus: tabs[0] });
    writeFileSync(file, JSON.stringify({ ...saved, workspaces: [row([0, 3]), row([1]), row([2])] }));
    const next = harness(file);
    await next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    next.store.plansFound();
    expect(draw(next.store.list())).toEqual(["[1* 4 3] @1", "[2*] @2"]);
    await next.store.flushed();
    writeFileSync(file, JSON.stringify({ ...saved, workspaces: [row([1, 0, 2, 3])] }));
    const last = harness(file);
    await last.store.restore(last.sessions, { dir: null, baseDir: "/" });
    last.store.plansFound();
    expect(draw(last.store.list())).toEqual(["[1* 3 4] @1", "[2*] @2"]);
  });

  it("keeps what a session started in its row, through a launch, and gives each its own once it is archived", async () => {
    const { store, sessions, forked, file } = harness();
    const first = sessions.start("/work/a", null);
    forked[0]?.proc.ready();
    const top = await first;
    void sessions.start("/work/b", null);
    const review = (of: string) => {
      const skill = { name: "team-review", of: sessions.linkOf(of) };
      return sessions.startSkill("/work/a", skill, "/team-review").id;
    };
    review(review(top));
    review(top);
    expect(draw(store.list())).toEqual(["[1* 3 4 5] @1", "[2*] @2"]);
    // It isn't a coordinator: another session has a place beside it, and its own go to no other row.
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    expect(draw(store.list())).toEqual(["([1* 3 4 5] | [2*]) @2"]);
    store.move("2", "own");
    store.move("3", "own");
    expect(draw(store.list())).toEqual(["[1* 4 5 3] @1", "[2*] @2"]);
    await store.flushed();

    const next = harness(file);
    await next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    next.store.plansFound();
    expect(draw(next.store.list())).toEqual(["[1* 4 5 3] @1", "[2*] @2"]);
    await next.sessions.archive("1");
    expect(draw(next.store.list())).toEqual(["[5*] @5", "[2*] @2", "[3* 4] @3"]);
  });

  it("gives what a coordinator's session started rows of their own once it is archived, without the coordinator's pin", async () => {
    const { store, sessions, forked } = harness();
    const lead = sessions.start("/work/a", null, null, null, null, null, null, { mode: null, model: null });
    forked[0]?.proc.ready();
    const its = sessions.startFor(await lead, "/trees/a", "Dates", "Fix the dates.");
    forked[1]?.proc.ready();
    const skill = { name: "team-review", of: sessions.linkOf(await its) };
    for (let i = 0; i < 2; i++) sessions.startSkill("/trees/a", skill, "/team-review");
    store.pin("1", true);
    expect(draw(store.list())).toEqual(["[1* 2 3 4] @1"]);
    await sessions.archive("2");
    expect(draw(store.list())).toEqual(["[1*] @1", "[3*] @3", "[4*] @4"]);
    expect(store.list().map((r) => r.pinned)).toEqual([1, undefined, undefined]);
  });

  it("puts what a plan's earlier phase started under the newest one, with its pin, and keeps a split at a launch", async () => {
    const phases = new Map<string, string[]>();
    const phasesBefore = (id: string) => phases.get(id) ?? [];
    const { store, sessions, forked, file } = harness(undefined, phasesBefore);
    const first = sessions.start("/work/a", null);
    forked[0]?.proc.ready();
    const review = { name: "team-review", of: sessions.linkOf(await first) };
    sessions.startSkill("/work/a", review, "/team-review");
    store.pin("1", true);
    void sessions.start("/work/a", null);
    phases.set("3", ["1"]);
    store.takeOver(["1"], "3");
    expect(draw(store.list())).toEqual(["[1*] @1", "[3* 2] @3"]);
    expect(store.list().map((r) => r.pinned)).toEqual([1, 1]);
    store.move("2", { pane: paneOf(store.list(), "3"), zone: "right" });
    await store.flushed();

    phases.clear();
    const next = harness(file, phasesBefore);
    await next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    next.forked[0]?.proc.ready();
    expect(draw(next.store.list())).toEqual(["[1*] @1", "([3*] | [2*]) @2"]);
    phases.set("3", ["1"]);
    next.store.plansFound();
    expect(draw(next.store.list())).toEqual(["[1*] @1", "([3*] | [2*]) @2"]);
  });

  it("freezes persistence on freezeForQuit so stopAll leaves the last open sessions and layout intact on disk", async () => {
    const { file, store, sessions, forked } = harness();
    const started = ["/work/a", "/work/b"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    await store.flushed();

    const snapshot = JSON.parse(readFileSync(file, "utf8"));
    const renameSpy = vi.mocked(fsPromises.rename);
    renameSpy.mockClear();

    const before = Date.now();
    store.freezeForQuit();
    store.freezeForQuit();
    sessions.stopAll();
    // Wait for FakeProcess.kill's microtask exit events and any queued promises.
    await new Promise((r) => setImmediate(r));
    await store.flushed();

    expect(sessions.list().every((s) => s.state === "stopped")).toBe(true);
    // Once, for when it quit.
    expect(renameSpy).toHaveBeenCalledOnce();
    const { quitAt, ...kept } = JSON.parse(readFileSync(file, "utf8"));
    expect({ ...kept, quitAt: null }).toEqual(snapshot);
    expect(quitAt).toBeGreaterThanOrEqual(before);

    // It says so to the next launch alone: a crash after that is no quit.
    const next = harness(file);
    const restored = next.store.restore(next.sessions, { dir: null, baseDir: "/" });
    await vi.waitFor(() => expect(next.forked).toHaveLength(2));
    expect((await restored).quitAt).toBe(quitAt);
    await next.store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8")).quitAt).toBeNull();
  });

  it("reports save failures through onSaveError only once across repeated failed writes", async () => {
    const badFile = join(tempDir(), "missing-subdir", "open-sessions.json");
    const { store, sessions, forked, saveErrors } = harness(badFile);

    const a = sessions.start("/work/a", null);
    forked[0]?.proc.ready();
    await a;
    const b = sessions.start("/work/b", null);
    forked[1]?.proc.ready();
    await b;
    await store.flushed();

    expect(saveErrors).toHaveLength(1);
    expect(saveErrors[0]).toBeInstanceOf(Error);
  });

  it("preserves open sessions and split workspaces on disk when running sessions crash unexpectedly", async () => {
    const { file, store, sessions, forked } = harness();
    const started = ["/work/a", "/work/b"].map((cwd) => sessions.start(cwd, null));
    for (const f of forked) f.proc.ready();
    await Promise.all(started);
    store.move("2", { pane: paneOf(store.list(), "1"), zone: "right" });
    await store.flushed();

    const beforeCrash = JSON.parse(readFileSync(file, "utf8"));
    const any = { ...A, activeAt: expect.any(Number), link: expect.any(String) };
    expect(beforeCrash).toEqual({
      sessions: [any, { ...any, cwd: "/work/b" }],
      workspaces: [
        { root: { dir: "row", ratio: 0.5, a: { tabs: [0], active: 0 }, b: { tabs: [1], active: 1 } }, focus: 1 },
      ],
      quitAt: null,
      groups: [],
      countedOnce: true,
    });

    // Simulate an unexpected shared-pool crash taking every running session down together.
    for (const f of forked) f.proc.exit(137);
    await store.flushed();

    expect(sessions.list().every((s) => s.state === "stopped")).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(beforeCrash);

    // Archiving one of the crashed sessions updates open-sessions.json to keep only the remaining one.
    await sessions.archive("1");
    await store.flushed();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      sessions: [{ ...any, cwd: "/work/b" }],
      workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      quitAt: null,
      groups: [],
      countedOnce: true,
    });
  });

  it("persists and reloads standalone handoff links with phase: null and rejects invalid phase values (PL13)", async () => {
    const standaloneLink = { ...link, file: "/work/b/docs/handoffs/fix/handoff-1.md", phase: null };
    const { file, store, sessions, forked } = harness();
    const start = sessions.start("/work/b", null, null, null, null, standaloneLink);
    forked[0]?.proc.ready();
    await start;
    await store.flushed();
    const saved = JSON.parse(readFileSync(file, "utf8"));
    expect(saved.sessions[0]?.handoff).toEqual(standaloneLink);

    const { store: reloaded, sessions: fresh, forked: freshForked } = harness(file);
    const restoring = reloaded.restore(fresh, { dir: null, baseDir: tempDir() });
    await vi.waitFor(() => expect(freshForked).toHaveLength(1));
    freshForked[0]?.proc.ready();
    const res = await restoring;
    expect(await res.failures).toEqual([]);
    expect(fresh.list()[0]?.handoff).toEqual(standaloneLink);
    // Bringing them back saves the file again, which else can land on top of the one below.
    await reloaded.flushed();

    writeFileSync(
      file,
      JSON.stringify({ ...saved, sessions: [{ ...saved.sessions[0], handoff: { ...standaloneLink, phase: -1 } }] }),
    );
    const { store: bad, sessions: badSessions } = harness(file);
    const badRes = await bad.restore(badSessions, { dir: null, baseDir: tempDir() });
    expect((await badRes.failures)[0]?.why).toMatch(/handoff is not one/);
  });

  it("gives the sessions on your own server rows beside those here, and leaves them to the server in the file", async () => {
    const h = harness();
    const north = { id: "server-1", cwd: "/srv/shop", state: "running", server: { name: "north" } } as SessionInfo;
    h.store.syncElsewhere([north]);
    h.sessions.start("/work/a", null).catch(() => undefined);
    h.forked[0]?.proc.ready();
    expect(draw(h.store.list())).toEqual(["[1*] @1", "[server-1*] @server-1"]);
    h.store.move("server-1", { pane: paneOf(h.store.list(), "1"), zone: "right" });
    expect(draw(h.store.list())).toEqual(["([1*] | [server-1*]) @server-1"]);
    await h.store.flushed();
    const { sessions, workspaces } = JSON.parse(readFileSync(h.file, "utf8"));
    expect(sessions).toHaveLength(1);
    expect(workspaces).toEqual([{ root: { tabs: [0], active: 0 }, focus: 0 }]);
    h.store.syncElsewhere([]);
    expect(draw(h.store.list())).toEqual(["[1*] @1"]);
  });

  it("defaults missing provider in open-sessions.json to claude, preserves antigravity, and rejects unknown providers", async () => {
    const file = join(tempDir(), "open-sessions.json");
    writeFileSync(
      file,
      JSON.stringify({
        sessions: [A, { ...A, cwd: "/work/b", provider: "antigravity" }],
        workspaces: [
          { root: { tabs: [0], active: 0 }, focus: 0 },
          { root: { tabs: [1], active: 1 }, focus: 1 },
        ],
      }),
    );
    const { store, sessions, forked } = harness(file);
    const restoring = store.restore(sessions, { dir: null, baseDir: tempDir() });
    await vi.waitFor(() => expect(forked).toHaveLength(2));
    for (const f of forked) f.proc.ready();
    expect(await (await restoring).failures).toEqual([]);
    expect(sessions.list()[0]?.provider).toBeUndefined();
    expect(sessions.list()[1]?.provider).toBe("antigravity");
    await store.flushed();
    const persisted = JSON.parse(readFileSync(file, "utf8")) as { sessions: OpenSession[] };
    expect(persisted.sessions[0]?.provider).toBeUndefined();
    expect(persisted.sessions[1]?.provider).toBe("antigravity");

    writeFileSync(
      file,
      JSON.stringify({
        sessions: [{ ...A, provider: "unknown-provider" }],
        workspaces: [{ root: { tabs: [0], active: 0 }, focus: 0 }],
      }),
    );
    const { store: bad, sessions: badSessions } = harness(file);
    const badRes = await bad.restore(badSessions, { dir: null, baseDir: tempDir() });
    expect((await badRes.failures)[0]?.why).toMatch(/provider is not known/);
  });
});
