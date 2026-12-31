// The words against the server's real host and its command socket, which both listen in this process.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostMsg } from "@moonvane/core/protocol";
import type { ServerAccounts } from "@moonvane/core/server-control";
import { afterEach, expect, it, vi } from "vitest";
import { KeptSessions } from "../../packages/core/src/runtime/kept-sessions.js";
import type { SessionRunOpts } from "../../packages/core/src/runtime/pool.js";
import { ServerControl, serveControl } from "../../packages/core/src/runtime/server-control.js";
import { serveSessions } from "../../packages/core/src/runtime/session-server.js";
import { workLeftIn } from "../../src/main/sessions/work-left.js";
import { placeFor, placesIn } from "../../src/server/repositories.js";
import { askServer, lasted, sessionNamed, statusText, wordText } from "../../src/server/words.js";

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end();
});

const accounts: ServerAccounts = {
  claude: { state: "in", as: "the max plan" },
  github: { state: "out" },
  azure: { state: "missing" },
  commits: { state: "out" },
};

type Run = { opts: SessionRunOpts; told: unknown[]; say: (msg: HostMsg) => void; stops: () => void };

/** A server with a repository on it. `starts` starts a session there as MoonVane does. `before`: how it was left. */
function server(before?: object) {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-server-"));
  const repo = join(folder, "repo");
  execFileSync("git", ["init", "-q", repo]);
  if (before) writeFileSync(join(folder, "sessions.json"), JSON.stringify(before));
  const [line, command] = [join(folder, "line"), join(folder, "command")];
  const kept = new KeptSessions(join(folder, "sessions.json"));
  // As for a service whose home is its state folder.
  const places = placesIn(folder, folder);
  const runs: Run[] = [];
  const end = serveSessions({
    socket: line,
    pageOrigin: "app://kladler",
    onEnd: () => undefined,
    runSession: async (opts) => {
      const run: Run = { opts, told: [], say: (msg) => opts.host.postMessage(msg), stops: () => opts.onExit(0) };
      runs.push(run);
      opts.host.on("message", ({ data }) => run.told.push(data));
      opts.onStopReady?.(() => run.stops());
      run.say({ type: "ready" });
    },
    stays: {
      sessions: kept,
      signIn: { noProfiles: "/none" },
      control: (sessions) => {
        const control = new ServerControl(sessions, {
          kept,
          onlyHere: workLeftIn,
          placeFor: (repository, task) => placeFor(repository, task, places),
          accounts: async () => accounts,
          titleOf: async () => null,
        });
        ends.push(
          serveControl(
            command,
            (ask) => control.answer(ask),
            (err) => expect(err).toBeNull(),
          ),
        );
        return (id) => control.heard(id);
      },
    },
  });
  const app = connect(line);
  ends.push(() => {
    end("the test is over");
    app.destroy();
    rmSync(folder, { recursive: true, force: true });
  });
  const starts = async (id: string, title: string) => {
    const msg = { type: "spawn", id, cwd: repo, args: [`--title=${title}`], trusted: "{}" };
    app.write(`${JSON.stringify({ to: "pool", msg })}\n`);
    await vi.waitFor(() => expect(runs.length).toBe(Number(id)));
    return runs[Number(id) - 1] as Run;
  };
  const says = (...words: string[]) => wordText(words, command);
  return { folder, repo, command, runs, kept, starts, says };
}

it("says how each session is doing, and what is only on the server", async () => {
  const { repo, starts, says } = server();
  expect(await says("status")).toMatch(/^MoonVane on \S+ has run for less than a minute\.\nNo sessions\.$/);
  const [first, second, third] = [
    await starts("1", "Fix the cart"),
    await starts("2", "Add export"),
    await starts("3", "Old"),
  ];
  first.say({ type: "turn" });
  first.say({ type: "card", card: { id: "c", kind: "question", questions: [] } } as unknown as HostMsg);
  second.say({ type: "turn" });
  third.say({ type: "failed", error: "gone", tries: 1, gone: true });
  writeFileSync(join(repo, "new.txt"), "x");
  const said = (await says("status"))?.split("\n").slice(2);
  expect(said).toEqual([
    "● 1  Fix the cart  needs you            less than a minute  1 file not committed, no remote to push to",
    "◆ 2  Add export    working              less than a minute  1 file not committed, no remote to push to",
    "✕ 3  Old           stopped by an error  less than a minute  1 file not committed, no remote to push to",
    "",
    "3: gone",
  ]);
});

it("stops a session once its turn is over, and one that doesn't work at once", async () => {
  const { repo, starts, says } = server();
  const works = await starts("1", "Fix the cart");
  await starts("2", "Add export");
  works.say({ type: "turn" });
  expect(await says("stop", "fix the cart")).toBe(
    `"Fix the cart" stops once its turn is over. Stop it again to end it now.\nOnly on this server: no remote to push to. It stays in ${repo}.`,
  );
  expect(await says("status")).toContain("working, stops after its turn");
  // It is gone at once, and what it leaves is said all the same.
  expect(await says("stop", "2")).toBe(
    `"Add export" is stopped.\nOnly on this server: no remote to push to. It stays in ${repo}.`,
  );
  works.say({ type: "idle" });
  await vi.waitFor(async () => expect(await says("status")).toContain("No sessions."));
  await expect(says("stop", "1")).rejects.toThrow('No session is called "1".');
});

it("pauses the sessions that work, and has only those go on", async () => {
  const { starts, says } = server();
  const [works, waits, idle] = [await starts("1", "A"), await starts("2", "B"), await starts("3", "C")];
  works.say({ type: "turn" });
  waits.say({ type: "turn" });
  waits.say({ type: "card", card: { id: "c", kind: "question", questions: [] } } as unknown as HostMsg);
  await says("pause");
  await vi.waitFor(() => expect(works.told).toEqual([{ type: "stop-turn", beside: true }]));
  works.say({ type: "idle" });
  // Twice, as by somebody who isn't sure that it worked.
  await says("pause");
  expect(await says("status")).toContain(", and is paused.");
  await says("resume");
  await vi.waitFor(() => expect(works.told).toContainEqual(expect.objectContaining({ type: "write" })));
  expect([waits.told, idle.told]).toEqual([[], []]);
  expect(await says("status")).not.toContain("paused");
});

it("says why it can't reach the server", async () => {
  await expect(askServer({ word: "status" }, "/nowhere/command")).rejects.toThrow(
    "MoonVane doesn't run on this server.",
  );
});

it("doesn't wait for a host that systemd can't start, whose socket still takes the line", async () => {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-silent-"));
  const silent = createServer(() => undefined).listen(join(folder, "command"));
  ends.push(() => {
    silent.close();
    rmSync(folder, { recursive: true });
  });
  await once(silent, "listening");
  await expect(askServer({ word: "status" }, join(folder, "command"), 50)).rejects.toThrow("MoonVane doesn't answer");
});

it("answers a word it doesn't know, as from a newer command", async () => {
  const { command } = server();
  await expect(askServer({ word: "dance" } as never, command)).rejects.toThrow("doesn't know that word");
  expect(await wordText(["dance"], command)).toBeNull();
  expect(await wordText(["status", "1"], command)).toBeNull();
});

it("names a session only by what is one session's", () => {
  const one = { state: "idle", why: null, since: 0, stops: false, folder: "/r", onlyHere: null } as const;
  const sessions = [
    { ...one, id: "1", name: "Same" },
    { ...one, id: "2", name: "same" },
    { ...one, id: "3", name: "1" },
  ];
  expect(sessionNamed("1", sessions).id).toBe("1");
  expect(() => sessionNamed("Same", sessions)).toThrow("Give the number: 1, 2.");
  expect(statusText({ since: 0, paused: false, sessions: sessions.slice(0, 1) }, 0, "north")).toContain(
    "can't read its git",
  );
});

it("rounds down to the largest unit", () => {
  const minute = 60_000;
  expect([59_999, minute, 59 * minute, 60 * minute, 47 * 60 * minute, 48 * 60 * minute].map(lasted)).toEqual([
    "less than a minute",
    "1 minute",
    "59 minutes",
    "1 hour",
    "1 day",
    "2 days",
  ]);
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

/** A clone on the server that is a commit behind its origin. */
function cloneIn(folder: string, name: string): { origin: string } {
  const origin = join(folder, "origins", name);
  execFileSync("git", ["init", "-q", "-b", "main", origin]);
  git(origin, "commit", "-q", "--allow-empty", "-m", "One");
  execFileSync("git", ["clone", "-q", origin, join(folder, "repos", name)]);
  git(origin, "commit", "-q", "--allow-empty", "-m", "Two");
  return { origin };
}

it("starts a session on a branch of its own from origin's newest commit, and gives it the task once it hears", async () => {
  const { folder, runs, kept, says } = server();
  cloneIn(folder, "acme/api");
  expect(await says("start", "api", "Add", "order export")).toMatch(
    /^Session s1 starts on it, in .*add-order-export\.$/,
  );
  const [run] = runs;
  if (!run) throw new Error("Nothing started.");
  expect(git(run.opts.cwd, "log", "-1", "--format=%s")).toBe("Two");
  expect(git(run.opts.cwd, "branch", "--show-current")).toContain("add-order-export");
  await vi.waitFor(() => expect(run.told).toEqual([{ type: "write", id: "first", text: "Add order export" }]));
  expect(await says("status")).toContain("○ s1  Add order export");
  // Until Claude has it, a restart gives it again.
  expect(kept.all()[0]?.first).toBe("Add order export");
  run.say({ type: "session", id: "11111111-2222-3333-4444-555555555555" });
  expect(kept.all()[0]?.first).toBeUndefined();
});

it("starts nothing where it can't, and says why", async () => {
  const { folder, runs, says } = server();
  await expect(says("start", "acme/api", "x")).rejects.toThrow("There is none in");
  cloneIn(folder, "acme/api");
  cloneIn(folder, "other/api");
  await expect(says("start", "api", "x")).rejects.toThrow("2 repositories are called api: acme/api, other/api.");
  await expect(says("start", "../acme/api", "x")).rejects.toThrow("The server has acme/api, other/api.");
  await expect(says("start", "acme/api", " ")).rejects.toThrow("Say what the session is to do.");
  // Its clone can't be brought up to date, so it would start from old code.
  rmSync(join(folder, "origins"), { recursive: true });
  await expect(says("start", "acme/api", "x")).rejects.toThrow("does not appear to be a git repository");
  await says("pause");
  await expect(says("start", "acme/api", "x")).rejects.toThrow("The server is paused");
  expect(runs).toEqual([]);
});

it("gives the next session its task, also under the number of one that ended", async () => {
  const { folder, runs, says } = server();
  cloneIn(folder, "acme/api");
  await says("start", "api", "Fix A");
  await says("stop", "s1");
  // At the same time: git would refuse to work twice in one clone.
  await Promise.all([says("start", "api", "Fix B"), says("start", "api", "Fix C")]);
  await vi.waitFor(() =>
    expect(runs.map(({ told }) => told)).toEqual(
      ["Fix A", "Fix B", "Fix C"].map((text) => [expect.objectContaining({ text })]),
    ),
  );
});

const left = (more: object) => ({ type: "spawn", id: "s1", cwd: tmpdir(), args: [], trusted: "{}", ...more });

it("holds a pause through a restart, for a task that Claude hasn't heard and for one that works again", async () => {
  const { runs, says } = server({ sessions: [left({ first: "Do X" }), left({ id: "s2" })], paused: ["s2"] });
  await vi.waitFor(() => expect(runs.length).toBe(2));
  const [waits, works] = runs as [Run, Run];
  // Such as on a message that waited for its turn.
  works.say({ type: "turn" });
  await vi.waitFor(() => expect(works.told).toEqual([{ type: "stop-turn", beside: true }]), 5_000);
  works.say({ type: "idle" });
  expect(waits.told).toEqual([]);
  await says("resume");
  await vi.waitFor(() => expect(waits.told).toEqual([{ type: "write", id: "first", text: "Do X" }]));
  expect(works.told).toContainEqual(expect.objectContaining({ text: expect.stringContaining("I paused you") }));
});

it("doesn't bring back a session that was to stop after the turn that a restart ended", async () => {
  const { runs, says } = server({ sessions: [left({ stops: true })], paused: null });
  expect(await says("status")).toContain("No sessions.");
  expect(runs).toEqual([]);
});

it("stops a session that only a server runs beside, and at the second word one that goes on beside its turns", async () => {
  const { starts, says } = server();
  const task = { id: "t", kind: "shell", description: "npm run dev", startedAt: 0 };
  (await starts("1", "A")).say({ type: "background", tasks: [{ ...task, server: true }] });
  (await starts("2", "B")).say({ type: "background", tasks: [task] });
  expect(await says("stop", "1")).toContain('"A" is stopped.');
  expect(await says("stop", "2")).toContain('"B" stops once its turn is over.');
  expect(await says("stop", "2")).toContain('"B" is stopped.');
});

it("says that a session is stopped while it still takes a moment to end", async () => {
  const { starts, says } = server();
  const slow = await starts("1", "A");
  slow.stops = vi.fn();
  expect(await says("stop", "1")).toContain('"A" is stopped.');
  expect(slow.stops).toHaveBeenCalledTimes(1);
});

it("goes on when a command is gone before its answer", async () => {
  const { command, says } = server();
  const crashed = vi.fn();
  process.once("uncaughtException", crashed);
  for (let i = 0; i < 20; i += 1) {
    const line = connect(command);
    line.write('{"word":"status"}\n', () => line.destroy());
    await new Promise((done) => line.once("close", done));
  }
  expect(await says("status")).toContain("No sessions.");
  process.off("uncaughtException", crashed);
  expect(crashed).not.toHaveBeenCalled();
});
