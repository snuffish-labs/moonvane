// `moonvane --remote-control`: MoonVane's sessions on a server, in plain Node. No Electron import here.

import { homedir } from "node:os";
import { claudePath } from "@moonvane/core/env";
import { PAGE_ORIGIN } from "../main/app/shell.js";
import { workLeftIn } from "../main/sessions/work-left.js";
import { accountsHere } from "./accounts.js";
import { install, uninstall } from "./install.js";
import { check, commitsAs, logs, remove, setUp, signIn, update } from "./look-after.js";
import { leftIn, placeFor, placesIn, repositoriesIn } from "./repositories.js";
import { COMMAND_SOCKET, wordText } from "./words.js";

/** Each word, as you type it, and what it does. docs/reference/server-command.md lists the same. */
export const REMOTE_WORDS: readonly (readonly [typed: string, does: string])[] = [
  ["status", "How the server and its sessions are doing"],
  ["start <repository> <task>", "Start a session on a branch of its own"],
  ["stop <session>", "Stop one after its turn, by its number or name"],
  ["pause", "Stop Claude where it works, and start nothing new"],
  ["resume", "Go on after a pause"],
  ["check", "How each part of the server is, and how to mend it"],
  ["logs", "The last 200 lines the service logged"],
  ["setup", "Put MoonVane on this server, or do so again"],
  ["update", "Get the newest release"],
  ["sign-in <account>", "Sign the server in to claude, github or azure"],
  ["commits-as <name> <email>", "Who the sessions' commits are made by"],
  ["remove [--yes]", "Take MoonVane off this server. What the sessions made stays"],
  ["serve", "Run the sessions. systemd starts this, with two sockets"],
];

const REMOTE_USAGE = [
  "Usage: moonvane --remote-control <word>",
  "",
  ...REMOTE_WORDS.map(([typed, does]) => `  ${typed.padEnd(28)}${does}`),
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
  const places = placesIn(homedir(), service.folder);
  serveOnServer({
    ...service,
    pageOrigin: PAGE_ORIGIN,
    onlyHere: workLeftIn,
    accounts: () => accountsHere(claudePath()),
    repositories: () => repositoriesIn(places.folder),
    placeFor: (repository, task) => placeFor(repository, task, places),
  });
}

/** Prints what is only on this server. */
async function left(): Promise<void> {
  const lines = await leftIn(placesIn(homedir(), homedir()).folder);
  const says = lines.length > 0 ? ["Only on this server:", ...lines.map((line) => `  ${line}`)] : [];
  process.stdout.write(says.map((line) => `${line}\n`).join(""));
}

/** The words that look after the server, by how many others each takes. */
const LOOKS_AFTER: Record<
  string,
  readonly [takes: readonly number[], does: (given: string[]) => void | Promise<void>]
> = {
  check: [[0], () => check(COMMAND_SOCKET)],
  logs: [[0], logs],
  setup: [[0], () => setUp(COMMAND_SOCKET)],
  update: [[0], () => update(COMMAND_SOCKET)],
  "sign-in": [[1], ([which = ""]) => signIn(which, COMMAND_SOCKET)],
  "commits-as": [[2], ([name = "", email = ""]) => commitsAs(name, email)],
  remove: [[0, 1], ([sure]) => remove(sure, COMMAND_SOCKET)],
  // The two that `setup` and `remove` run as root.
  install: [[1], ([owner = ""]) => install(owner)],
  uninstall: [[0], uninstall],
  // What `remove` runs as the service's user, who alone can read there.
  left: [[0], left],
};

export async function remoteControl(words: readonly string[]): Promise<void> {
  if (words.length === 1 && words[0] === "serve") {
    await serve();
    return;
  }
  if (words.length === 0) {
    process.stdout.write(`${REMOTE_USAGE}\n`);
    return;
  }
  const [word = "", ...given] = words;
  const [takes, does] = (Object.hasOwn(LOOKS_AFTER, word) && LOOKS_AFTER[word]) || [];
  if (does && takes?.includes(given.length)) {
    await does(given);
    return;
  }
  const said = await wordText(words, COMMAND_SOCKET);
  if (said === null) throw new Error(`\`${words.join(" ")}\` isn't something it can do.\n\n${REMOTE_USAGE}`);
  process.stdout.write(`${said}\n`);
}
