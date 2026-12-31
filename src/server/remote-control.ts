// `moonvane --remote-control`: MoonVane's sessions on a server, in plain Node. No Electron import here.

import { homedir } from "node:os";
import { join } from "node:path";
import { PAGE_ORIGIN } from "../main/app/shell.js";
import { Worktrees } from "../main/coordinator/worktrees.js";
import { workLeftIn } from "../main/sessions/work-left.js";
import { placeFor } from "./repositories.js";
import { COMMAND_SOCKET, wordText } from "./words.js";

/** Each word, as you type it, and what it does. docs/reference/server-command.md lists the same. */
export const REMOTE_WORDS: readonly (readonly [typed: string, does: string])[] = [
  ["status", "How the server and its sessions are doing"],
  ["start <repository> <task>", "Start a session on a branch of its own"],
  ["stop <session>", "Stop one after its turn, by its number or name"],
  ["pause", "Stop Claude where it works, and start nothing new"],
  ["resume", "Go on after a pause"],
  ["serve", "Run the sessions. systemd starts this, with two sockets"],
];

const REMOTE_USAGE = [
  "Usage: moonvane --remote-control <word>",
  "",
  ...REMOTE_WORDS.map(([typed, does]) => `  ${typed.padEnd(27)}${does}`),
].join("\n");

/** The first socket that systemd opened for a service. */
const FIRST = 3;

/** Where the service listens and keeps what is its own, as systemd says it. */
export function serviceOf(env: NodeJS.ProcessEnv, pid: number): { line: number; command: number; folder: string } {
  if (env.LISTEN_PID !== String(pid) || env.LISTEN_FDS !== "2")
    throw new Error("systemd starts this, with two sockets that the service's own user can't open.");
  if (!env.STATE_DIRECTORY) throw new Error("The service needs a StateDirectory.");
  return { line: FIRST, command: FIRST + 1, folder: env.STATE_DIRECTORY };
}

async function serve(): Promise<void> {
  const service = serviceOf(process.env, process.pid);
  // They are for this process, and its sessions' commands would get them too.
  for (const name of ["LISTEN_PID", "LISTEN_FDS", "LISTEN_FDNAMES"]) delete process.env[name];
  const { serveOnServer } = await import("@moonvane/core/session-host");
  const places = { folder: join(homedir(), "repos"), worktrees: new Worktrees(join(service.folder, "worktrees")) };
  serveOnServer({
    ...service,
    pageOrigin: PAGE_ORIGIN,
    onlyHere: workLeftIn,
    placeFor: (repository, task) => placeFor(repository, task, places),
  });
}

export async function remoteControl(words: readonly string[]): Promise<void> {
  if (words.length === 1 && words[0] === "serve") {
    await serve();
    return;
  }
  if (words.length === 0) {
    process.stdout.write(`${REMOTE_USAGE}\n`);
    return;
  }
  const said = await wordText(words, COMMAND_SOCKET);
  if (said === null) throw new Error(`\`${words.join(" ")}\` isn't something it can do.\n\n${REMOTE_USAGE}`);
  process.stdout.write(`${said}\n`);
}
