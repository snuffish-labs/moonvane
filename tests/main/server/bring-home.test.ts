// A server's session goes on here: a real host, real git on both sides and Claude Code's own files. Only SSH, GitHub and
// the two session processes are stand-ins.
import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { findTranscript } from "@moonvane/core/cwd";
import type { HostMsg, MainMsg } from "@moonvane/core/protocol";
import { beforeEach, expect, it, vi } from "vitest";
import { Worktrees } from "../../../src/main/coordinator/worktrees.js";
import { type BringsHome, bringHome, fromServerOf } from "../../../src/main/server/bring-home.js";
import { LineCut } from "../../../src/main/sessions/host-process.js";
import {
  type SessionInfo,
  type SessionProcess,
  type SessionStart,
  Sessions,
} from "../../../src/main/sessions/sessions.js";
import { onGitHub } from "../../../src/shared/place.js";
import { follow, repository } from "../../server/follow.js";
import { server } from "../../server/host.js";

vi.setConfig({ testTimeout: 30_000 });

// Before anything asks where Claude Code and MoonVane keep what is theirs.
const home = vi.hoisted(() => {
  const { mkdtempSync } = process.getBuiltinModule("node:fs");
  const { tmpdir } = process.getBuiltinModule("node:os");
  process.env.HOME = mkdtempSync(`${tmpdir()}/moonvane-came-home-`);
  return process.env.HOME;
});

const API = onGitHub("acme", "api");
const ID = "7d1c7a52-5d3b-4b0e-9a55-1f2f6c1f0b11";
const MINE = "9b3c8d10-aaaa-4bbb-8ccc-000000000001";
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Sam", "-c", "user.email=sam@example.com", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
const projectOf = (folder: string) => join(home, ".claude/projects", folder.replace(/[^a-zA-Z0-9]/g, "-"));
const soon = (check: () => void) => vi.waitFor(check, { timeout: 8_000 });

class Claude extends EventEmitter implements SessionProcess {
  pid = undefined;
  stdout = new PassThrough();
  stderr = new PassThrough();
  posted: MainMsg[] = [];
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    this.emit("exit", 0);
    return true;
  }
}

/** A session on the server in a worktree of acme/api, and a clone of that here. */
async function setup() {
  const at = server();
  repository(at.folder, "acme/api", "https://github.com/acme/api.git");
  const main = git(join(at.folder, "repos/acme/api"), "branch", "--show-current");
  const { sessions: there, heard, line } = follow(at.command);
  await soon(() => expect(there.state?.repositories).toHaveLength(1));
  const mine = join(realpathSync(mkdtempSync(join(home, "code-"))), "api");
  git(home, "clone", "-q", join(at.folder, "there.git"), mine);
  git(mine, "config", `url.${at.folder}/there.git.insteadOf`, "https://github.com/acme/api.git");
  git(mine, "remote", "set-url", "origin", "https://github.com/acme/api.git");
  const id = await there.startIn(API, "Round the total once", { mode: "plan", model: null });
  await soon(() => expect(at.runs).toHaveLength(1));
  const run = at.runs[0] as (typeof at.runs)[number];
  const starts: SessionStart[] = [];
  const claude = new Claude();
  const sessions = new Sessions(
    (_cwd, start) => {
      starts.push(start);
      return claude;
    },
    {
      forked: () => undefined,
      message: () => undefined,
      badMessage: () => undefined,
      exited: () => undefined,
      changed: () => undefined,
      died: () => undefined,
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const worktrees = new Worktrees(join(realpathSync(mkdtempSync(join(home, "profile-"))), "worktrees"));
  const deps: BringsHome = {
    ...{ server: there, worktrees, sessions, workedIn: async () => [mine], isTeammates: () => false },
  };
  return { at, main, there, heard, line, mine, id, run, sessions, starts, claude, deps, cwd: run.opts.cwd };
}

/** Claude has worked in the session: what it said is kept as Claude Code keeps it. */
async function talked({ cwd, run, there, id }: Awaited<ReturnType<typeof setup>>) {
  const file = join(projectOf(cwd), `${ID}.jsonl`);
  mkdirSync(join(projectOf(cwd), ID, "tool-results"), { recursive: true });
  const entries = [
    { type: "user", cwd, uuid: MINE, message: { role: "user", content: "Round the total once" } },
    { type: "file-history-snapshot", snapshot: {} },
    { type: "assistant", cwd: join(cwd, "src"), message: { role: "assistant", content: "Done." } },
  ];
  writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  writeFileSync(join(projectOf(cwd), ID, "tool-results", "a b.txt"), "All 12 tests passed");
  run.say({ type: "turn" });
  run.say({ type: "session", id: ID });
  await soon(() => expect(there.list().find((s) => s.id === id)?.title).toBeDefined());
}

/** Two commits that were never pushed, a changed file and a new one. */
function worked(cwd: string) {
  for (const n of [1, 2]) {
    writeFileSync(join(cwd, "total.ts"), `export const rounds = ${n};\n`);
    git(cwd, "add", "total.ts");
    git(cwd, "commit", "-qm", `Round ${n}`);
  }
  writeFileSync(join(cwd, "total.ts"), "export const rounds = 3;\n");
  writeFileSync(join(cwd, "vat.ts"), "export const vat = 0.25;\n");
}

beforeEach(() => {
  rmSync(join(home, ".claude"), { recursive: true, force: true });
  mkdirSync(join(home, ".claude/projects"), { recursive: true });
});

it("goes on here with its branch, its uncommitted files and its conversation, and ends on the server", async () => {
  const all = await setup();
  const { there, mine, run, sessions, starts, claude, deps, id, cwd: was } = all;
  await talked(all);
  run.say({ type: "idle" });
  worked(was);
  const branch = git(was, "branch", "--show-current");
  const head = git(was, "rev-parse", "HEAD");

  const here = await bringHome(id, deps);

  const cwd = sessions.list()[0]?.cwd ?? "";
  expect(git(cwd, "branch", "--show-current")).toBe(branch);
  expect(git(cwd, "rev-parse", "HEAD")).toBe(head);
  expect(git(cwd, "status", "--porcelain").split("\n")).toEqual(["M total.ts", "?? vat.ts"]);
  expect(readFileSync(join(cwd, "vat.ts"), "utf8")).toBe("export const vat = 0.25;\n");
  expect(git(mine, "for-each-ref", "refs/worktree")).toBe("");

  const kept = readFileSync(join(projectOf(cwd), `${ID}.jsonl`), "utf8")
    .trim()
    .split("\n");
  expect(kept.map((line) => JSON.parse(line).cwd)).toEqual([cwd, join(cwd, "src")]);
  expect(readFileSync(join(projectOf(cwd), ID, "tool-results", "a b.txt"), "utf8")).toBe("All 12 tests passed");

  expect(there.list()).toEqual([]);
  expect(existsSync(was)).toBe(true);
  expect(starts).toMatchObject([{ resume: ID, mode: "plan" }]);
  claude.emit("message", { type: "ready" } satisfies HostMsg);
  await here.ready;
  expect(claude.posted[0]).toMatchObject({
    type: "context",
    text: expect.stringContaining(`is ${cwd} now`),
    by: { who: "moonvane", label: "home", home: { from: expect.any(String), commits: 2, files: 2 } },
  });
  // It was at rest, so it waits for you.
  expect(claude.posted.filter(({ type }) => type === "say")).toEqual([]);
});

it("stops Claude at work first, and has it go on here", async () => {
  const all = await setup();
  const { run, claude, deps, id } = all;
  await talked(all);
  const coming = bringHome(id, deps);
  await soon(() => expect(run.told).toContainEqual({ type: "stop-turn", beside: true }));
  run.say({ type: "idle" });
  const here = await coming;
  // It doesn't start the first time.
  await soon(() => expect(all.starts).toHaveLength(1));
  claude.emit("exit", 1);
  await expect(here.ready).rejects.toThrow();
  // The next is a process of its own.
  claude.removeAllListeners();
  const again = all.sessions.restart(here.id);
  await soon(() => expect(all.starts).toHaveLength(2));
  claude.emit("message", { type: "ready" } satisfies HostMsg);
  await again;
  const say = { type: "say", text: expect.stringContaining("Go on from where") };
  expect(claude.posted.filter(({ type }) => type === "say")).toMatchObject([say]);
});

it("stays on the server, with nothing left here, when it went on meanwhile", async () => {
  const all = await setup();
  const { there, mine, run, sessions, deps, id } = all;
  await talked(all);
  run.say({ type: "idle" });
  worked(all.cwd);
  const meanwhile = (does: () => void): BringsHome => {
    const leaves = async (session: string) => {
      does();
      await there.leaves(session);
    };
    const asIs = { goingHome: () => there.goingHome(id), packed: () => there.packed(id), stays: () => there.stays() };
    return { ...deps, server: { ...asIs, commentsOf: () => there.commentsOf(id), leaves } };
  };
  // You wrote to it from your phone as it was packed.
  const writes = meanwhile(() => run.say({ type: "turn" }));
  await expect(bringHome(id, writes)).rejects.toThrow("It went on there meanwhile");
  expect(there.list()).toHaveLength(1);
  expect(sessions.list()).toEqual([]);
  expect(git(mine, "worktree", "list").split("\n")).toHaveLength(1);
  expect(git(mine, "branch", "--format=%(refname:short)").split("\n")).toEqual([all.main]);
  run.say({ type: "idle" });
  // A whole turn, while its question stands and its state says nothing of it.
  run.say({ type: "asked", asked: { question: "Which rounding?", at: 1 } });
  const answers = meanwhile(() => {
    run.say({ type: "turn" });
    run.say({ type: "idle" });
  });
  await expect(bringHome(id, answers)).rejects.toThrow("It went on there meanwhile");
  // It can be tried again.
  await bringHome(id, deps);
  expect(sessions.list()).toHaveLength(1);
});

it("has Claude go on there when it was stopped and couldn't come", async () => {
  const all = await setup();
  const { there, run, deps, id } = all;
  await talked(all);
  const worktrees = { makeFrom: () => Promise.reject(new Error("The disk is full")) };
  const coming = expect(bringHome(id, { ...deps, worktrees })).rejects.toThrow("The disk is full");
  await soon(() => expect(run.told).toContainEqual({ type: "stop-turn", beside: true }));
  run.say({ type: "idle" });
  await coming;
  await soon(() =>
    expect(run.told.at(-1)).toMatchObject({ type: "write", text: expect.stringContaining("go on here") }),
  );
  expect(there.list()).toHaveLength(1);
});

it("keeps what you wrote for it, your review's comments and how it runs", async () => {
  const all = await setup();
  const { there, run, sessions, starts, deps, id } = all;
  await talked(all);
  run.say({ type: "effort", effort: "high" });
  run.say({ type: "idle" });
  const comment = { n: 1, path: "total.ts", line: 1, removed: false, text: "Why once?" };
  there.commentsSent(id, [comment]);
  const link = there.list()[0]?.link ?? "";
  await bringHome(id, deps);
  // The message box and the review's drafts are kept by it, also before the session here has it.
  expect(there.mayHave(link)).toBe(true);
  expect(sessions.list()).toMatchObject([{ link, comments: [comment] }]);
  await soon(() => expect(starts).toMatchObject([{ effort: "high" }]));
});

it("doesn't come twice: not while it goes on here, and then in place of what is left of it here", async () => {
  const all = await setup();
  const { there, run, sessions, deps, id } = all;
  await talked(all);
  run.say({ type: "idle" });
  // The line went as it ended there, and it hadn't.
  const leaves = () => Promise.reject(new LineCut());
  const asIs = { goingHome: () => there.goingHome(id), packed: () => there.packed(id), stays: () => there.stays() };
  const server = { ...asIs, commentsOf: () => there.commentsOf(id), leaves };
  const first = await bringHome(id, { ...deps, server });
  await expect(bringHome(id, deps)).rejects.toThrow("It goes on here already, as Round the total once");
  await soon(() => expect(all.starts).toHaveLength(1));
  all.claude.emit("message", { type: "ready" } satisfies HostMsg);
  await first.ready;
  await sessions.archive(first.id);
  await bringHome(id, deps);
  expect(findTranscript(ID)).toContain("-2");
});

it("leaves a branch that a queued session gets to that", async () => {
  const all = await setup();
  const { run, sessions, deps, id, cwd } = all;
  await talked(all);
  run.say({ type: "idle" });
  const branch = git(cwd, "branch", "--show-current");
  const queued = {
    id: "9",
    cwd,
    startedAt: 0,
    state: "queued",
    branch: { name: branch, pushed: false },
  } as SessionInfo;
  await bringHome(id, { ...deps, sessions: Object.assign(Object.create(sessions), { list: () => [queued] }) });
  expect(git(sessions.list()[0]?.cwd ?? "", "branch", "--show-current")).toBe(`${branch}-2`);
});

it("takes what it was started for along when it hadn't begun", async () => {
  const all = await setup();
  const { run, starts, claude, deps, id } = all;
  run.say({ type: "turn" });
  run.say({ type: "idle" });
  const here = await bringHome(id, deps);
  expect(starts).toMatchObject([{ resume: null, mode: "plan" }]);
  claude.emit("message", { type: "ready" } satisfies HostMsg);
  await here.ready;
  expect(claude.posted).toContainEqual({ type: "write", id: "first", text: "Round the total once" });
});

it("goes beside a branch of yours by the same name", async () => {
  const all = await setup();
  const { mine, run, sessions, deps, id, cwd } = all;
  await talked(all);
  run.say({ type: "idle" });
  const branch = git(cwd, "branch", "--show-current");
  git(mine, "branch", branch);
  await bringHome(id, deps);
  expect(git(sessions.list()[0]?.cwd ?? "", "branch", "--show-current")).toBe(`${branch}-2`);
});

it("says what is in the way: no clone here, or a merge under way there", async () => {
  const all = await setup();
  const { run, deps, id, cwd } = all;
  await talked(all);
  run.say({ type: "idle" });
  await expect(bringHome(id, { ...deps, workedIn: async () => [] })).rejects.toThrow("worked in acme/api");
  writeFileSync(
    git(cwd, "rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD"),
    git(cwd, "rev-parse", "HEAD"),
  );
  await expect(bringHome(id, deps)).rejects.toThrow("A merge is under way");
});

it("takes nothing from a server that could write outside its own places", () => {
  const conversation = { id: ID, from: "/srv", transcript: "", said: [], checklist: [], surfaces: "" };
  const work = { branch: "cart", head: "a".repeat(40), open: null, bundle: null, commits: 0, files: 0, first: null };
  const sent = (beside: string, id = ID) => ({
    ...work,
    carried: { ...conversation, id, beside: [{ path: beside, base64: "" }] },
  });
  expect(fromServerOf(sent("subagents/agent-1.jsonl")).carried?.id).toBe(ID);
  expect(fromServerOf({ ...work, carried: null, provider: "antigravity" }).provider).toBe("antigravity");
  expect(fromServerOf({ ...work, carried: null, provider: "other" }).provider).toBeUndefined();
  for (const bad of [sent("../x"), sent("/etc/x"), sent("a/../../x"), sent("a", "../x"), { ...work, head: "--all" }])
    expect(() => fromServerOf(bad)).toThrow("can't read what the server sent");
});
