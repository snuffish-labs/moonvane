// The setup of a server, one question at a time. It keeps nothing of its own: what is done already is seen on the server.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { totalmem } from "node:os";
import { promisify } from "node:util";
import { partsOf } from "../look-after.js";
import { askServer } from "../words.js";
import { edited, isEnter } from "./keys.js";
import { canWork, commitsWords, nextStep, type Own, type Setup, setupScreen } from "./steps.js";
import { fullScreen, type InTerminal, type Key, READS_MS, type Terminal } from "./terminal.js";

/** Whether the setup may still be to do. Once a server has a session, the view has more to show. */
export async function mayBeUnfinished(socket: string): Promise<boolean> {
  // systemd makes it as the last thing of an install.
  if (!existsSync(socket)) return true;
  // One that doesn't answer is looked after in the view, which says why.
  const said = await askServer({ word: "status" }, socket).catch(() => null);
  return said?.status.sessions.length === 0;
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

/** Goes through the steps, unless the server can work already. Resolves with whether all are done; you may stop before that. */
export async function setUpHere(
  socket: string,
  inTerminal: InTerminal,
  terminal: Terminal = { input: process.stdin, output: process.stdout },
): Promise<boolean> {
  let setup: Setup = {
    ...{ started: false, parts: null, own: await ownGit(), memory: Math.round(totalmem() / 1e9) },
    ...{ skipped: [], pick: null, words: null, note: null },
  };
  const over = new AbortController();
  const draw = () => {
    const { columns, rows } = at.size();
    at.draws(setupScreen(setup, columns, rows));
  };
  const failed = new AbortController();
  const fails = (err: Error) => failed.abort(err);
  const at = fullScreen(terminal, {
    redraws: draw,
    pressed: (key, pasted) => void pressed(key, pasted).catch(fails),
    leaves: () => over.abort(),
  });
  const becomes = (next: Partial<Setup>) => {
    setup = { ...setup, ...next };
    draw();
    const name = (setup.parts && nextStep(setup)?.name) ?? "";
    if (name !== asks.name) asks = { name, since: Date.now() };
  };
  let done = false;
  /** The step that is asked, and since when. */
  let asks = { name: "", since: 0 };

  async function looks(): Promise<void> {
    becomes({ parts: null, words: null, pick: null });
    const parts = await partsOf(socket);
    if (!setup.started && canWork(parts)) {
      done = true;
      return over.abort();
    }
    becomes({ parts, started: true });
    leavesWhenDone();
  }
  const leavesWhenDone = () => {
    done = nextStep(setup) === null;
    if (done) over.abort();
  };

  async function runs(words: string[]): Promise<void> {
    becomes({ parts: null, words: null });
    // The code of `pair` stands there to be scanned.
    if ((await at.lends(inTerminal, words)) && words[0] !== "pair") at.opens();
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

  const chooseProviders = async (
    providers: readonly ("claude" | "antigravity")[],
    defaultProvider: "claude" | "antigravity",
  ) => {
    if (defaultProvider !== "claude") {
      await askServer({ word: "provider", provider: defaultProvider }, socket).catch(() => undefined);
    }
    becomes({ providers, pick: null });
    return looks();
  };

  const answering = async (): Promise<void> => {
    if (Date.now() - asks.since < READS_MS) return;
    const next = nextStep(setup);
    const answer = next?.answers[next.pick];
    if (!next || !answer) return;
    if (answer.does === "run") return runs(answer.words);
    if (answer.does === "providers") return chooseProviders(answer.providers, answer.defaultProvider);
    if (answer.does === "look") return looks();
    if (answer.does === "write") return becomes({ words: { before: "", after: "" } });
    becomes({ skipped: [...setup.skipped, next.name], pick: null });
    leavesWhenDone();
  };

  const choosing = async (key: Key): Promise<void> => {
    if (key.name === "escape" || key.name === "q") return over.abort();
    // While it looks, there is nothing to answer yet.
    if (!setup.parts) return;
    if (isEnter(key)) return answering();
    const by = { up: -1, k: -1, down: 1, j: 1 }[key.name ?? ""] ?? 0;
    const { answers, pick } = nextStep(setup) ?? { answers: [], pick: 0 };
    becomes({ pick: Math.max(0, Math.min(pick + by, answers.length - 1)) });
  };

  const pressed = async (key: Key, pasted: boolean): Promise<void> => {
    if (key.ctrl && key.name === "c") return over.abort();
    setup = { ...setup, note: null };
    if (setup.words) await writing(setup.words, key);
    // Outside a line of text its letters aren't keys.
    else if (!pasted) await choosing(key);
  };

  at.opens();
  looks().catch(fails);
  try {
    await Promise.race([once(over.signal, "abort"), once(failed.signal, "abort")]);
    failed.signal.throwIfAborted();
  } finally {
    over.abort();
    at.ends();
  }
  return done;
}
