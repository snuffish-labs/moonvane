// `moonvane --remote-control`: MoonVane's sessions on a server, in plain Node. No Electron import here.

import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { agyPath } from "@moonvane/core/antigravity-env";
import { claudePath } from "@moonvane/core/env";
import { PAGE_ORIGIN } from "../main/app/shell.js";
import { Tailscale } from "../main/phone/tailscale.js";
import { whereIs } from "../main/sessions/repository.js";
import { workLeftIn } from "../main/sessions/work-left.js";
import { aboutHere } from "./about.js";
import { accountsHere, signOutHere } from "./accounts.js";
import { clearHalves, cloneInto, deleteFrom } from "./clones.js";
import { install, uninstall } from "./install.js";
import { bridge, LINE_SOCKET } from "./line.js";
import { canServe, check, commitsAs, logs, pair, remove, setUp, signIn, update } from "./look-after.js";
import { REMOTE_WORDS } from "./remote-words.js";
import { leftIn, placedIn, placeFor, placesIn } from "./repositories.js";
import { COMMAND_SOCKET, wordText } from "./words.js";

const REMOTE_USAGE = [
  "Usage: moonvane --remote-control <word>",
  "",
  ...REMOTE_WORDS.map(([typed, does]) => `  ${typed.padEnd(28)}${does}`),
].join("\n");

/** The first socket that systemd opened for a service. */
const FIRST = 3;

/** Where the service listens and keeps what is its own, as systemd says it. */
export function serviceOf(
  env: NodeJS.ProcessEnv,
  pid: number,
): { line: number; command: number; phone: number; folder: string } {
  if (env.LISTEN_PID !== String(pid) || env.LISTEN_FDS !== "3")
    throw new Error(
      "systemd starts this, with two sockets that the service's own user can't open, and the phones' port.",
    );
  if (!env.STATE_DIRECTORY) throw new Error("The service needs a StateDirectory.");
  return { line: FIRST, command: FIRST + 1, phone: FIRST + 2, folder: env.STATE_DIRECTORY };
}

async function serve(): Promise<void> {
  const { phone, ...service } = serviceOf(process.env, process.pid);
  // They are for this process, and its sessions' commands would get them too.
  for (const name of ["LISTEN_PID", "LISTEN_FDS", "LISTEN_FDNAMES"]) delete process.env[name];
  const { serveOnServer } = await import("@moonvane/core/session-host");
  const { reviewsIn } = await import("./reviews.js");
  const { packed } = await import("./home.js");
  const { phonesHere } = await import("./phone.js");
  const places = placesIn(homedir(), service.folder);
  clearHalves(places.folder);
  serveOnServer({
    ...service,
    pageOrigin: PAGE_ORIGIN,
    onlyHere: workLeftIn,
    pack: packed,
    placeOf: (folder) => whereIs(folder).repository,
    accounts: () => accountsHere(claudePath(), agyPath()),
    about: () => aboutHere(claudePath(), agyPath()),
    signOut: (account) => signOutHere(account, claudePath(), agyPath()),
    repositories: () => placedIn(places.folder),
    clone: (address) => cloneInto(places.folder, address),
    remove: (ask, working) => deleteFrom(places.folder, ask, working),
    placeFor: (repository, task) => placeFor(repository, task, places),
    reviews: await reviewsIn(service.folder),
    phones: await phonesHere({
      state: service.folder,
      // Beside the command, in the package as in the repository.
      webDist: join(dirname(dirname(process.argv[1] ?? "")), "dist/renderer"),
      listens: { fd: phone },
      tailscale: new Tailscale(),
    }),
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
  update: [[0, 1], ([now]) => update(now, COMMAND_SOCKET)],
  "sign-in": [[1], ([which = ""]) => signIn(which, COMMAND_SOCKET)],
  pair: [[0], () => pair(COMMAND_SOCKET)],
  "commits-as": [[2], ([name = "", email = ""]) => commitsAs(name, email)],
  remove: [[0, 1], ([sure]) => remove(sure, COMMAND_SOCKET)],
  // What MoonVane runs here over SSH.
  line: [[0], () => bridge(LINE_SOCKET, process.stdin, process.stdout)],
  // The two that `setup` and `remove` run as root.
  install: [[1], ([owner = ""]) => install(owner)],
  uninstall: [[0], uninstall],
  // What `remove` runs as the service's user, who alone can read there.
  left: [[0], left],
};

/** The setup until the server can work, and then the view, opened on `words`. */
async function inFullScreen(words: readonly string[]): Promise<never> {
  const { mayBeUnfinished, setUpHere } = await import("./view/set-up.js");
  const isReady = !(await mayBeUnfinished(COMMAND_SOCKET)) || (await setUpHere(COMMAND_SOCKET, remoteControl));
  if (isReady) await (await import("./view/view.js")).view(COMMAND_SOCKET, remoteControl, undefined, words);
  // It may still wait for what a tool says of its sign-in.
  process.exit();
}

/** Only a terminal can show it, and only a computer that can be a server has one to show. */
const hasView = () => process.stdin.isTTY && process.stdout.isTTY && canServe();

export async function remoteControl(words: readonly string[]): Promise<void> {
  if (words.length === 1 && words[0] === "serve") {
    await serve();
    return;
  }
  if (words.length === 0) {
    // A script gets the words, and so does a computer that can't be a server.
    if (hasView()) await inFullScreen([]);
    process.stdout.write(`${REMOTE_USAGE}\n`);
    return;
  }
  const [word = "", ...given] = words;
  if (word === "view" && given.length > 0) {
    if (!hasView()) throw new Error("The view needs a terminal, on a Linux server.");
    await inFullScreen(given);
  }
  const [takes, does] = (Object.hasOwn(LOOKS_AFTER, word) && LOOKS_AFTER[word]) || [];
  if (does && takes?.includes(given.length)) {
    await does(given);
    return;
  }
  if (word === "clone") process.stderr.write("git clones it. That takes a while for a big one.\n");
  const said = await wordText(words, COMMAND_SOCKET);
  if (said === null) throw new Error(`\`${words.join(" ")}\` isn't something it can do.\n\n${REMOTE_USAGE}`);
  process.stdout.write(`${said}\n`);
}
