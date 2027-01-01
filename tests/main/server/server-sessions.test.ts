// The sessions on a server as MoonVane has them, against the server's real host. Only SSH is a stand-in: a child whose
// ends are joined to the host's socket the way the server's own `line` word does it.
import { type ChildProcessWithoutNullStreams, execFileSync, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Duplex, PassThrough, Transform } from "node:stream";
import type { HostMsg } from "@moonvane/core/protocol";
import { expect, it, vi } from "vitest";
import { ServerSessions } from "../../../src/main/server/server-sessions.js";
import { bridge } from "../../../src/server/line.js";
import { reviewsIn } from "../../../src/server/reviews.js";
import { onGitHub } from "../../../src/shared/place.js";
import { accounts, ends, LATE, server, stateFolder } from "../../server/host.js";

function ssh(says: () => Duplex = () => new PassThrough()) {
  let cuts = (): void => undefined;
  let refuses: string | null = null;
  const dials: number[] = [];
  const dial = (to: string) => () => {
    dials.push(Date.now());
    const [stdin, stdout, stderr] = [new PassThrough(), says(), new PassThrough()];
    const child = Object.assign(new EventEmitter(), {
      ...{ stdin, stdout, stderr },
      // What it had said already is still read, as with a real one.
      kill: () => setTimeout(() => cuts(), 100),
    });
    let over = false;
    cuts = () => {
      if (over) return;
      over = true;
      for (const stream of [stdin, stdout]) stream.destroy();
      setTimeout(() => child.emit("close", 255), 1);
    };
    if (refuses) {
      stderr.write(refuses);
      setTimeout(cuts, 1);
    } else bridge(to, stdin, stdout).then(cuts, cuts);
    return child as unknown as ChildProcessWithoutNullStreams;
  };
  return { dial, dials, cut: () => cuts(), refuse: (why: string | null) => (refuses = why) };
}

function follow(command: string, cutMs = 5_000, says?: () => Duplex) {
  const line = ssh(says);
  const heard: [string, HostMsg][] = [];
  const gone: [string, boolean][] = [];
  const ready: [string, string | null][] = [];
  const socket = command.replace(/command$/, "line");
  const sessions = new ServerSessions(
    {
      changed: () => undefined,
      message: (id, msg) => heard.push([id, msg]),
      gone: (id, cut) => gone.push([id, cut]),
      ready: (id) => ready.push([id, sessions.placeOf(id)]),
      log: () => undefined,
    },
    line.dial(socket),
    cutMs,
  );
  ends.push(() => sessions.turn(null));
  sessions.turn("sam@north.example.com");
  return { sessions, heard, gone, ready, line };
}

/** Puts a repository among those the server keeps in `folder`, with `remote` for a remote. */
function repository(folder: string, name: string, remote?: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder });
  git("init", "-q", `repos/${name}`);
  const sam = ["-c", "user.name=Sam", "-c", "user.email=sam@example.com"];
  git("-C", `repos/${name}`, ...sam, "commit", "-qm", "One", "--allow-empty");
  if (remote === undefined) return;
  git("clone", "-q", "--bare", `repos/${name}`, "there.git");
  // GitHub, as git gets there in this test.
  git("-C", `repos/${name}`, "config", `url.${folder}/there.git.insteadOf`, remote);
  git("-C", `repos/${name}`, "remote", "add", "origin", remote);
  git("-C", `repos/${name}`, "fetch", "-q");
  git(
    "-C",
    `repos/${name}`,
    "branch",
    "-q",
    "-u",
    `origin/${execFileSync("git", ["-C", `${folder}/repos/${name}`, "branch", "--show-current"], { encoding: "utf8" }).trim()}`,
  );
}

const API = onGitHub("acme", "api");
const soon = (check: () => void | Promise<void>) => vi.waitFor(check, { timeout: 4_000 });
const APPROVAL = { id: "a", kind: "approval" as const, tool: "Bash", detail: "npm test", rule: null };

it("lists the server's sessions, hears them and answers them", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  run.say({ type: "card", card: APPROVAL });
  const { sessions, heard } = follow(at.command);
  const state = {
    address: "sam@north.example.com",
    name: "north",
    paused: false,
    lost: null,
    repositories: null,
    since: null,
    limits: null,
    trusted: [],
    sessions: [],
  };
  expect(sessions.state).toEqual({ ...state, reached: false });
  await soon(() => expect(sessions.list()).toHaveLength(1));
  expect(sessions.state?.reached).toBe(true);
  expect(sessions.list()[0]).toMatchObject({
    ...{ id: "server-1", title: "Fix the cart", cwd: at.repo, state: "running" },
    server: { name: sessions.state?.name },
  });
  // What it asked before MoonVane came.
  expect(heard).toContainEqual(["server-1", { type: "card", card: APPROVAL }]);
  expect(sessions.send("server-1", { type: "answer", id: "a", answer: { decision: "allow" } })).toBe(true);
  await soon(() => expect(run.told).toContainEqual({ type: "answer", id: "a", answer: { decision: "allow" } }));
  expect(sessions.send("server-2", { type: "stop-turn" })).toBe(false);
});

it("hears of a session that the server's command starts, and of its end", async () => {
  const at = server();
  const { sessions, heard, gone, ready } = follow(at.command);
  await soon(() => expect(sessions.state?.lost).toBeNull());
  repository(at.folder, "acme/api");
  await at.says("start", "acme/api", "Add order export");
  await soon(() => expect(sessions.list()[0]).toMatchObject({ id: "server-s1", server: { repository: "acme/api" } }));
  await soon(() => expect(heard).toContainEqual(["server-s1", { type: "ready" }]));
  // Only once it is known where, since what you always allow is kept by that.
  await soon(() => expect(ready).toEqual([["server-s1", expect.stringMatching(/.:./)]]));
  expect(sessions.stop("server-s1")).toBe(true);
  await soon(() => expect(gone).toEqual([["server-s1", false]]));
  await soon(() => expect(sessions.list()).toEqual([]));
});

it("says why a session that it started does nothing yet", async () => {
  const at = server();
  repository(at.folder, "acme/api");
  const { sessions } = follow(at.command);
  await at.says("limits", "at-once", "1");
  await at.says("start", "acme/api", "Add order export");
  await at.says("start", "acme/api", "Fix the cart");
  await soon(() => expect(sessions.list().map(({ server }) => server?.held)).toEqual([undefined, "others"]));
});

it("starts a session in the server's clone of the repository you are in, which it lists by then", async () => {
  const at = server();
  repository(at.folder, "acme/api", "https://github.com/acme/api.git");
  const { sessions, heard } = follow(at.command);
  await soon(() => expect(sessions.state?.repositories).toEqual([{ name: "acme/api", place: API.id }]));
  const id = await sessions.startIn(API, "Add order export", { mode: "plan", model: "opus" });
  expect(id).toBe("server-s1");
  expect(sessions.list()).toMatchObject([{ id, title: "Add order export", server: { repository: "acme/api" } }]);
  await soon(() => expect(heard).toContainEqual([id, { type: "ready" }]));
  const [kept] = at.kept.all();
  expect(kept?.first).toBe("Add order export");
  expect(kept?.args.join(" ")).toContain("--permission-mode plan --model=opus");
  // Claude Code has no name yet for a conversation that just began.
  at.runs[0]?.say({ type: "session", id: "c1" });
  await at.says("pause");
  await soon(() => expect(sessions.state?.paused).toBe(true));
  expect(sessions.list()[0]?.title).toBe("Add order export");
});

it("says why the server starts none, and looks for a repository that it got since", async () => {
  const at = server();
  const { sessions, line } = follow(at.command);
  await soon(() => expect(sessions.state?.repositories).toEqual([]));
  const start = () => sessions.startIn(API, "Add order export", {});
  await expect(start()).rejects.toThrow(/ doesn't have acme\/api\. Clone it there first\.$/);
  repository(at.folder, "acme/api", "https://github.com/acme/api.git");
  sessions.looksFor(API);
  await soon(() => expect(sessions.state?.repositories).toHaveLength(1));
  await at.says("pause");
  await expect(start()).rejects.toThrow("The server is paused, so nothing new starts. Resume it first.");
  await at.says("resume");
  const cut = expect(start()).rejects.toThrow("The line to it was cut before it answered, so it may have done it.");
  line.refuse("no route");
  line.cut();
  await cut;
  // SSH itself may take a moment to end.
  await expect(start()).rejects.toThrow("The line to it is cut.");
  await soon(() => expect(start()).rejects.toThrow("MoonVane can't reach"));
});

it("has the server do what Settings asks, and say how it is", async () => {
  const at = server();
  repository(at.folder, "acme/api", "https://github.com/acme/api.git");
  await at.starts("1", "Fix the cart");
  const { sessions } = follow(at.command);
  await expect(sessions.asks({ word: "about" })).rejects.toThrow("MoonVane can't reach north now.");
  await soon(() => expect(sessions.state?.since).toBeGreaterThan(Date.now() - 60_000));
  await soon(() =>
    expect(sessions.state?.sessions).toMatchObject([{ id: "server-1", state: "idle", onlyHere: { files: 0 } }]),
  );
  const version = { mine: "0.41.0", newest: "0.42.0" };
  expect(await sessions.asks({ word: "about" })).toEqual({ started: null, about: { accounts, version, restarts: 0 } });
  await sessions.asks({ word: "sign-out", account: "claude" });
  const { about } = await sessions.asks({ word: "about" });
  expect(about?.accounts).toEqual({ ...accounts, claude: { state: "out" } });
  await sessions.asks({ word: "limits", limits: { hours: null } });
  expect(sessions.state?.limits).toEqual({ atOnce: 3, hours: null, plan: 80 });
  at.runs[0]?.say({ type: "trust", cwd: "worktrees-of/repos/acme/api", fingerprint: "f", remember: true });
  await soon(() => expect(sessions.state?.trusted).toEqual(["acme/api"]));
  await sessions.asks({ word: "forget", repository: "acme/api" });
  expect(sessions.state?.trusted).toEqual([]);
  await sessions.asks({ word: "pause" });
  // The news of it came before the answer.
  expect(sessions.state?.paused).toBe(true);
  const left = { repository: "acme/api", left: [], done: false };
  expect(await sessions.asks({ word: "delete", repository: "acme/api", sure: false })).toMatchObject({ deletes: left });
  await sessions.asks({ word: "delete", repository: "acme/api", sure: true });
  expect(sessions.state?.repositories).toEqual([]);
});

it("reads what a session changed in its folder there, and changes it back", async () => {
  const at = server();
  repository(at.folder, "acme/api");
  const inRepo = (file: string, text: string) => writeFileSync(join(at.repo, file), text);
  inRepo("cart.ts", "one\n");
  const run = await at.starts("1", "Fix the cart");
  const { sessions } = follow(at.command);
  const { reviews } = sessions;
  await soon(() => expect(sessions.list()).toHaveLength(1));
  await expect(reviews.diff("server-1", "session")).resolves.toEqual([]);

  run.say({ type: "turn" });
  inRepo("cart.ts", "one\ntwo\n");
  inRepo("new.ts", "three\n");
  await soon(async () => expect(await reviews.newer("server-1")).toBe(2));
  const [cart, added] = await reviews.diff("server-1", "session");
  expect([cart, added]).toMatchObject([
    { path: "cart.ts", added: 1, removed: 0 },
    { path: "new.ts", status: "added" },
  ]);
  expect(await reviews.newer("server-1")).toBe(0);
  const [blob] = await reviews.blobs("server-1", ["cart.ts"]);
  expect(await reviews.lines("server-1", blob ?? "")).toEqual(["one", "two"]);

  const hunk = cart?.hunks[0];
  if (!hunk) throw new Error("Nothing changed.");
  await reviews.revert("server-1", "cart.ts", hunk);
  expect(readFileSync(join(at.repo, "cart.ts"), "utf8")).toBe("one\n");
  await reviews.reviewed("server-1");
  expect(await reviews.diff("server-1", "review")).toMatchObject([{ path: "cart.ts", removed: 1 }]);
  await expect(reviews.diff("server-9", "session")).rejects.toThrow("MoonVane can't reach");
});

it("goes on from where each session's reviews start once the server starts again", async () => {
  const folder = stateFolder();
  const left = (id: string, ...args: string[]) => ({ type: "spawn", id, cwd: join(folder, id), args, trusted: "{}" });
  const sessions = [left("s1"), left("s2", LATE)];
  for (const { cwd } of sessions) execFileSync("git", ["init", "-q", cwd]);
  const before = await reviewsIn(folder);
  for (const { id, cwd } of sessions) before.heard(id, { folder: cwd, msg: undefined });
  const file = join(folder, "review-points.json");
  await soon(() => expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toHaveLength(2));
  for (const { cwd } of sessions) writeFileSync(join(cwd, "cart.ts"), "one\n");

  const at = server({ sessions, paused: null }, folder);
  const { reviews } = follow(at.command).sessions;
  await soon(() => expect(at.runs).toHaveLength(2));
  const added = [{ path: "cart.ts", status: "added" }];
  await soon(async () => expect(await reviews.diff("server-s1", "session")).toMatchObject(added));
  // This keeps the points again, and the other session has said nothing yet.
  await reviews.reviewed("server-s1");
  at.runs[1]?.say({ type: "ready" });
  await soon(async () => expect(await reviews.diff("server-s2", "session")).toMatchObject(added));
});

it("has reviews start over when the server can't read where they start, and its sessions all the same", async () => {
  const folder = stateFolder();
  writeFileSync(join(folder, "review-points.json"), "[");
  const said = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  const at = server(undefined, folder);
  await at.starts("1", "Fix the cart");
  const { sessions } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  await expect(sessions.reviews.diff("server-1", "session")).resolves.toEqual([]);
  expect(said).toHaveBeenCalledWith(expect.stringContaining("can't read where reviews start from"));
  said.mockRestore();
});

it("asks an older server for no changes, which would take that for a broken line", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  // What one says that can't be asked for them yet: all but that it can.
  const older = () =>
    new Transform({ transform: (text, _, done) => done(null, `${text}`.replace(',"reviews":true', "")) });
  const { sessions, line } = follow(at.command, 5_000, older);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  await expect(sessions.reviews.diff("server-1", "session")).rejects.toThrow("is too old for that");
  expect(line.dials).toHaveLength(1);
});

it("keeps the comments of your review, and Claude's answers to them, also over a cut", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { sessions, heard, line } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  const comment = { n: 1, path: "cart.ts", line: 2, removed: false, text: "Why two?" };
  sessions.commentsSent("server-1", [comment]);
  expect(sessions.list()[0]?.comments).toEqual([comment]);
  const before = heard.length;
  line.cut();
  await soon(() => expect(heard.length).toBeGreaterThan(before));
  // The host has somebody to hear it by now, not only one it has greeted.
  await soon(() => expect(sessions.placeOf("server-1")).not.toBeNull());
  const answer = { state: "fixed", text: "One is enough.", changed: [] };
  run.say({ type: "app", ask: "a", call: { tool: "answer_comments", answers: [{ comment: 1, ...answer }] } } as never);
  await soon(() => expect(run.told).toContainEqual(expect.objectContaining({ type: "app-answered", ask: "a" })));
  expect(sessions.list()[0]?.comments).toEqual([{ ...comment, answer }]);
  sessions.settleComment("server-1", 1);
  expect(sessions.list()[0]?.comments).toEqual([{ ...comment, answer, settled: true }]);
});

it("says where a session works only once the server has, since its id may be another's after a cut", async () => {
  const at = server();
  for (const name of ["acme/api", "acme/web"]) repository(at.folder, name);
  await at.says("start", "acme/api", "Add order export");
  const { sessions, ready, line } = follow(at.command);
  await soon(() => expect(ready).toHaveLength(1));
  line.refuse("no route");
  line.cut();
  at.runs[0]?.stops();
  await soon(() => expect(at.kept.all()).toEqual([]));
  await at.says("start", "acme/web", "Fix the cart");
  line.refuse(null);
  await soon(() => expect(ready).toHaveLength(2));
  expect(sessions.list()).toMatchObject([{ id: "server-s1", server: { repository: "acme/web" } }]);
  expect(ready[1]?.[1]).not.toBe(ready[0]?.[1]);
});

it("says no to what only a session on this computer can have", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { sessions } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  run.say({ type: "app", ask: "7", call: { tool: "find_other_app", what: "Notes" } });
  await soon(() => expect(run.told).toContainEqual(expect.objectContaining({ type: "app-answered", ask: "7" })));
});

it("comes back by itself after a cut, which is no news when it is short", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { sessions, heard, gone, line } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  line.cut();
  await soon(() => expect(sessions.send("server-1", { type: "stop-turn" })).toBe(false));
  run.say({ type: "card", card: APPROVAL });
  await soon(() => expect(line.dials).toHaveLength(2));
  // What it asked meanwhile.
  await soon(() => expect(heard).toContainEqual(["server-1", { type: "card", card: APPROVAL }]));
  expect(sessions.state?.lost).toBeNull();
  expect(gone).toEqual([]);
});

it("says since when it can't reach the server, and why, until it does", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  const { sessions, gone, line } = follow(at.command, 50);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  const before = Date.now();
  line.refuse("Warning: a banner\nsam@north: Permission denied (publickey).\n");
  line.cut();
  await soon(() => expect(sessions.state?.lost?.why).toBe("sam@north: Permission denied (publickey)."));
  // Since the line was cut, and not since the last try.
  expect(sessions.state?.lost?.since).toBeLessThan(before + 400);
  expect(sessions.list()[0]?.server?.lostAt).toBe(sessions.state?.lost?.since);
  expect(gone).toEqual([["server-1", true]]);
  expect(sessions.connectTab("server-1", new EventEmitter())).toBe(false);
  line.refuse(null);
  await soon(() => expect(sessions.state?.lost).toBeNull());
  expect(sessions.list()[0]?.server?.lostAt).toBeUndefined();
});

it("lists what a session asks at the end of its turn and what it runs beside it, until that is over", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { sessions } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  const task = { id: "b1", kind: "shell" as const, description: "Run the tests", startedAt: 5 };
  run.say({ type: "background", tasks: [task] });
  const asked = { question: "Merge it?", at: 7 };
  run.say({ type: "asked", asked });
  await soon(() => expect(sessions.list()[0]).toMatchObject({ asked, background: [task] }));
  run.say({ type: "asked", asked: null });
  run.say({ type: "background", tasks: [] });
  await soon(() => {
    expect(sessions.list()[0]?.asked).toBeUndefined();
    expect(sessions.list()[0]?.background).toBeUndefined();
  });
});

it("hears nothing more of a server once you turned to another", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  const { sessions, heard, line } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  line.refuse("no route");
  sessions.turn("sam@south.example.com");
  const before = heard.length;
  await at.says("pause");
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(heard.length).toBe(before);
  expect(sessions.list()).toEqual([]);
});

it("leaves the server to another MoonVane that takes it, until you come back to this one", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  const first = follow(at.command, 50);
  await soon(() => expect(first.sessions.list()).toHaveLength(1));
  const other = follow(at.command, 50);
  await soon(() => expect(other.sessions.list()).toHaveLength(1));
  await soon(() => expect(first.sessions.state?.lost?.why).toBe("Another MoonVane uses it now."));
  // Longer than its first tries after a cut.
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  expect([first.line.dials.length, other.line.dials.length]).toEqual([1, 1]);
  first.sessions.tryNow();
  await soon(() => expect(first.sessions.state?.lost).toBeNull());
  await soon(() => expect(other.sessions.state?.lost?.why).toBe("Another MoonVane uses it now."));
});

it("knows a session by its server and folder over a quit, and forgets it only once the server says it is gone", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  const { sessions, line } = follow(at.command, 50);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  const key = sessions.keyOf("server-1") ?? "";
  expect(key).toBe(`server sam@north.example.com 1 ${at.repo}`);
  expect(sessions.keyOf("1")).toBeUndefined();
  // Your review's drafts and the files you viewed are kept by its link.
  expect(sessions.list()[0]?.link).toBe(key);
  const other = "server sam@north.example.com 2 /gone";
  expect([key, other, "a link"].map((k) => sessions.mayHave(k))).toEqual([true, false, false]);
  // Another server, which has said what it has.
  sessions.turn("sam@south.example.com");
  await soon(() => expect(sessions.keyOf("server-1")).toContain("south"));
  expect(sessions.mayHave(key)).toBe(true);
  // Turned to anew, as after a restart, and it can't be reached.
  line.refuse("no route");
  sessions.turn("sam@north.example.com");
  expect([key, other, "a link"].map((k) => sessions.mayHave(k))).toEqual([true, true, false]);
});

it("ends nothing on either computer when MoonVane goes", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  // A process here with the number that the server says its session's Claude has.
  const other = spawn("sleep", ["30"]);
  ends.push(() => other.kill());
  const { sessions, heard } = follow(at.command);
  await soon(() => expect(sessions.list()).toHaveLength(1));
  run.say({ type: "started", pid: other.pid ?? 0, claude: true });
  await soon(() => expect(heard).toContainEqual(["server-1", expect.objectContaining({ type: "started" })]));
  sessions.turn(null);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(other.exitCode ?? other.signalCode).toBeNull();
  expect(await at.says("status")).toContain("Fix the cart");
});
