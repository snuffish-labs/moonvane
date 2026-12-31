// The words against the server's real host and its command socket, which both listen in this process.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostMsg } from "@moonvane/core/protocol";
import { afterEach, expect, it, vi } from "vitest";
import { KeptSessions } from "../../packages/core/src/runtime/kept-sessions.js";
import type { SessionRunOpts } from "../../packages/core/src/runtime/pool.js";
import { ServerControl, serveControl } from "../../packages/core/src/runtime/server-control.js";
import { serveSessions } from "../../packages/core/src/runtime/session-server.js";
import { workLeftIn } from "../../src/main/sessions/work-left.js";
import { askServer, lasted, sessionNamed, statusText, wordText } from "../../src/server/words.js";

const ends: (() => void)[] = [];
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end();
});

type Run = { opts: SessionRunOpts; told: unknown[]; say: (msg: HostMsg) => void };

/** A server with a repository on it. `starts` starts a session there as MoonVane does. */
function server() {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-server-"));
  const repo = join(folder, "repo");
  execFileSync("git", ["init", "-q", repo]);
  const [line, command] = [join(folder, "line"), join(folder, "command")];
  const kept = new KeptSessions(join(folder, "sessions.json"));
  const runs: Run[] = [];
  const end = serveSessions({
    socket: line,
    pageOrigin: "app://kladler",
    onEnd: () => undefined,
    runSession: async (opts) => {
      const run: Run = { opts, told: [], say: (msg) => opts.host.postMessage(msg) };
      runs.push(run);
      opts.host.on("message", ({ data }) => run.told.push(data));
      opts.onStopReady?.(() => opts.onExit(0));
      run.say({ type: "ready" });
    },
    stays: {
      sessions: kept,
      signIn: { noProfiles: "/none" },
      control: (sessions) => {
        const control = new ServerControl(sessions, { kept, onlyHere: workLeftIn, titleOf: async () => null });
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
  return { repo, command, starts, says };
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
  ]);
});

it("stops a session once its turn is over, and one that doesn't work at once", async () => {
  const { repo, starts, says } = server();
  const works = await starts("1", "Fix the cart");
  await starts("2", "Add export");
  works.say({ type: "turn" });
  expect(await says("stop", "fix the cart")).toBe(
    `"Fix the cart" stops once its turn is over.\nOnly on this server: no remote to push to. It stays in ${repo}.`,
  );
  expect(await says("status")).toContain("working, stops after its turn");
  expect(await says("stop", "2")).toContain('"Add export" is stopped.');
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
  await vi.waitFor(() => expect(works.told).toEqual([{ type: "stop-turn" }]));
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

it("answers a word it doesn't know, as from a newer command", async () => {
  const { command } = server();
  await expect(askServer({ word: "dance" } as never, command)).rejects.toThrow("doesn't know that word");
  expect(await wordText(["dance"], command)).toBeNull();
  expect(await wordText(["status", "1"], command)).toBeNull();
});

it("names a session only by what is one session's", () => {
  const one = { state: "idle", since: 0, stops: false, folder: "/r", onlyHere: null } as const;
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
