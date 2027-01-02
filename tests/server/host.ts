// The server's real host and its command socket, in the test's own process. Only the sessions are stand-ins.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as waits } from "node:timers/promises";
import type { HostMsg } from "@moonvane/core/protocol";
import type { ControlOpts, ServerAccounts } from "@moonvane/core/server-control";
import { afterEach, expect, vi } from "vitest";
import { KeptSessions } from "../../packages/core/src/runtime/kept-sessions.js";
import type { SessionRunOpts } from "../../packages/core/src/runtime/pool.js";
import { ServerControl, serveControl } from "../../packages/core/src/runtime/server-control.js";
import { serveSessions } from "../../packages/core/src/runtime/session-server.js";
import { whereIs } from "../../src/main/sessions/repository.js";
import { workLeftIn } from "../../src/main/sessions/work-left.js";
import { cloneInto, deleteFrom } from "../../src/server/clones.js";
import { packed } from "../../src/server/home.js";
import { placedIn, placeFor, placesIn } from "../../src/server/repositories.js";
import { reviewsIn } from "../../src/server/reviews.js";
import { wordText } from "../../src/server/words.js";

export const ends: (() => unknown)[] = [];
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
});

/** Whether a program runs, such as git, or a file is being read or written. */
const isBusy = () => process.getActiveResourcesInfo().some((what) => /^(ProcessWrap|FSReq|CloseReq)/.test(what));

/**
 * Removes a folder that a server works in. It may still be keeping where a session's review starts, for which git and it
 * write there. None of that can begin while the folder is removed, as that holds up this process.
 */
export async function removes(folder: string): Promise<void> {
  // Not the global setTimeout, which some tests have a fake one of.
  while (isBusy()) await waits(5);
  rmSync(folder, { recursive: true, force: true });
}

export const accounts: ServerAccounts = {
  claude: { state: "in", as: "the max plan" },
  antigravity: { state: "missing" },
  github: { state: "out" },
  azure: { state: "missing" },
  commits: { state: "out" },
};

export type Run = { opts: SessionRunOpts; told: unknown[]; say: (msg: HostMsg) => void; stops: () => void };

/** An argument of a session that says nothing until the test has it do so. */
export const LATE = "--late";

/** Where a server keeps what is its own. */
export const stateFolder = () => mkdtempSync(join(tmpdir(), "moonvane-server-"));

/** For a server that has none. */
const noPhones: ControlOpts["phones"] = () => ({
  heard: () => undefined,
  are: () => undefined,
  asks: async () => ({ way: { why: "Tailscale isn't installed on this server." }, code: null, phones: [], app: false }),
});

/** A server with a repository on it. `starts` starts a session there as MoonVane does. `before`: how it was left. */
export function server(before?: object, folder = stateFolder(), phones = noPhones) {
  const repo = join(folder, "repo");
  execFileSync("git", ["init", "-q", repo]);
  if (before) writeFileSync(join(folder, "sessions.json"), JSON.stringify(before));
  const [line, command] = [join(folder, "line"), join(folder, "command")];
  const kept = new KeptSessions(join(folder, "sessions.json"));
  // As for a service whose home is its state folder.
  const places = placesIn(folder, folder);
  const runs: Run[] = [];
  const signedOut: Partial<ServerAccounts> = {};
  const reviews = reviewsIn(folder);
  let stopped = (): void => undefined;
  const ended = new Promise<void>((resolve) => {
    stopped = resolve;
  });
  const end = serveSessions({
    socket: line,
    pageOrigin: "app://kladler",
    onEnd: () => stopped(),
    runSession: async (opts) => {
      const run: Run = { opts, told: [], say: (msg) => opts.host.postMessage(msg), stops: () => opts.onExit(0) };
      runs.push(run);
      opts.host.on("message", ({ data }) => run.told.push(data));
      opts.onStopReady?.(() => run.stops());
      if (!opts.argv.includes(LATE)) run.say({ type: "ready" });
    },
    stays: {
      sessions: kept,
      signIn: { noProfiles: "/none" },
      control: (sessions) => {
        const control = new ServerControl(sessions, {
          kept,
          onlyHere: workLeftIn,
          pack: packed,
          placeOf: (folder) => whereIs(folder).repository,
          placeFor: (repository, task) => placeFor(repository, task, places),
          accounts: async () => ({ ...accounts, ...signedOut }),
          about: async () => ({
            accounts: { ...accounts, ...signedOut },
            version: { mine: "0.41.0", newest: "0.42.0" },
            restarts: 0,
          }),
          signOut: async (account) => {
            signedOut[account] = { state: "out" };
          },
          repositories: () => placedIn(places.folder),
          clone: (address) => cloneInto(places.folder, address),
          remove: (ask, working) => deleteFrom(places.folder, ask, working),
          titleOf: async () => null,
          reviews: {
            heard: (id, its) => void reviews.then((all) => all.heard(id, its)),
            asks: async (id, call, given) => (await reviews).asks(id, call, given),
            stops: () => reviews.then((all) => all.stops?.()),
          },
          phones,
        });
        ends.push(
          serveControl(
            command,
            (ask) => control.answer(ask),
            (err) => expect(err).toBeNull(),
          ),
        );
        return control;
      },
    },
  });
  const app = connect(line);
  ends.push(async () => {
    end("the test is over");
    app.destroy();
    await removes(folder);
  });
  const starts = async (id: string, title: string) => {
    const msg = { type: "spawn", id, cwd: repo, args: [`--title=${title}`], trusted: "{}" };
    app.write(`${JSON.stringify({ to: "pool", msg })}\n`);
    await vi.waitFor(() => expect(runs.length).toBe(Number(id)));
    return runs[Number(id) - 1] as Run;
  };
  const says = (...words: string[]) => wordText(words, command);
  const stop = async () => {
    end("the server stops");
    await ended;
  };
  return { folder, repo, line, command, runs, kept, starts, says, stop };
}
