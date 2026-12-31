// The setup of a server, one question at a time. It keeps nothing of its own: what is done already is seen on the server.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { PROGRAM } from "../install.js";
import { partsOf } from "../look-after.js";
import { askServer } from "../words.js";
import { edited, isEnter, type Key } from "./keys.js";
import { commitsWords, nextStep, type Own, type Setup, setupScreen } from "./steps.js";
import { fullScreen, type InTerminal, type Terminal } from "./terminal.js";

/** Whether the setup is still to do, or was left before the server could work. Once it has a session, that has more to show. */
export async function isUnfinished(socket: string): Promise<boolean> {
  if (!existsSync(PROGRAM)) return true;
  // One that doesn't answer is looked after in the view, which says why.
  const said = await askServer({ word: "accounts" }, socket).catch(() => null);
  if (!said?.accounts || said.status.sessions.length > 0) return false;
  return said.accounts.claude.state !== "in" || said.accounts.commits.state !== "in";
}

async function ownGit(): Promise<Own> {
  const says = (what: string) =>
    promisify(execFile)("git", ["config", "--global", what]).then(
      ({ stdout }) => stdout.trim(),
      () => "",
    );
  const [name, email] = await Promise.all([says("user.name"), says("user.email")]);
  return name && email ? { name, email } : null;
}

/** Goes through the steps. Resolves with whether all are done; you may stop before that. */
export async function setUpHere(
  socket: string,
  inTerminal: InTerminal,
  terminal: Terminal = { input: process.stdin, output: process.stdout },
): Promise<boolean> {
  let setup: Setup = { parts: null, own: await ownGit(), skipped: [], pick: 0, words: null, note: null };
  const over = new AbortController();
  const draw = () => {
    const { columns, rows } = at.size();
    at.draws(setupScreen(setup, columns, rows));
  };
  const at = fullScreen(terminal, { redraws: draw, leaves: () => over.abort() });
  const becomes = (next: Partial<Setup>) => {
    setup = { ...setup, ...next };
    draw();
  };
  let done = false;

  async function looks(): Promise<void> {
    becomes({ parts: null, words: null, pick: 0 });
    becomes({ parts: await partsOf(socket) });
    leavesWhenDone();
  }
  const leavesWhenDone = () => {
    done = nextStep(setup) === null;
    if (done) over.abort();
  };

  async function runs(words: string[]): Promise<void> {
    becomes({ parts: null, words: null });
    if (await at.lends(inTerminal, words)) at.opens();
    else await at.returns();
    await looks();
  }

  const writing = async (words: NonNullable<Setup["words"]>, key: Key): Promise<void> => {
    if (key.name === "escape") return becomes({ words: null });
    if (!isEnter(key)) return becomes({ words: edited(words, key) ?? words });
    const said = commitsWords(words.before + words.after);
    if (!said) return becomes({ note: "Write it as Sam Lee <sam@example.com>." });
    await runs(said);
  };

  const answering = async (): Promise<void> => {
    const next = nextStep(setup);
    const answer = next?.answers[setup.pick];
    if (!next || !answer) return;
    if (answer.does === "run") return runs(answer.words);
    if (answer.does === "look") return looks();
    if (answer.does === "write") return becomes({ words: { before: "", after: "" } });
    becomes({ skipped: [...setup.skipped, next.name], pick: 0 });
    leavesWhenDone();
  };

  const chooses = (key: Key): void => {
    const by = { up: -1, k: -1, down: 1, j: 1 }[key.name ?? ""] ?? 0;
    const last = (nextStep(setup)?.answers.length ?? 1) - 1;
    becomes({ pick: Math.max(0, Math.min(setup.pick + by, last)) });
  };

  const pressed = async (key: Key): Promise<void> => {
    if (at.isAway()) return;
    if (key.ctrl && key.name === "c") return over.abort();
    setup = { ...setup, note: null };
    if (setup.words) return writing(setup.words, key);
    if (key.name === "escape" || key.name === "q") return over.abort();
    // While it looks, there is nothing to answer yet.
    if (!setup.parts) return;
    if (isEnter(key)) return answering();
    chooses(key);
  };

  const ended = new Promise<void>((resolve, reject) => {
    over.signal.addEventListener("abort", () => resolve(), { once: true });
    const heard = (_: string | undefined, key: Key) => void pressed(key).catch(reject);
    terminal.input.on("keypress", heard);
    over.signal.addEventListener("abort", () => terminal.input.off("keypress", heard), { once: true });
    at.opens();
    looks().catch(reject);
  });
  try {
    await ended;
  } finally {
    over.abort();
    at.ends();
  }
  return done;
}
