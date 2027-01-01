// MoonVane's end of the line to a server of the tests. Only SSH is a stand-in: a child whose ends are joined to the
// host's socket the way the server's own `line` word does it.
import { type ChildProcessWithoutNullStreams, execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { type Duplex, PassThrough } from "node:stream";
import type { HostMsg } from "@moonvane/core/protocol";
import { ServerSessions } from "../../src/main/server/server-sessions.js";
import { bridge } from "../../src/server/line.js";
import { ends } from "./host.js";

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

/** A MoonVane that follows the server with the socket `command`. */
export function follow(command: string, cutMs = 5_000, says?: () => Duplex) {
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
export function repository(folder: string, name: string, remote?: string) {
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
