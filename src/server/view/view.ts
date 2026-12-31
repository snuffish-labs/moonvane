// The full-screen view of `moonvane --remote-control` in a terminal: it asks the host how things are, draws that, and
// does what the keys say.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { existsSync, statfsSync } from "node:fs";
import { freemem, hostname, totalmem } from "node:os";
import { emitKeypressEvents } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import type { ReadStream, WriteStream } from "node:tty";
import { promisify } from "node:util";
import { SERVICE_HOME } from "../install.js";
import { partsOf } from "../look-after.js";
import { fromGitHub, newestPackage, versionHere } from "../update.js";
import { askServer, wordText } from "../words.js";
import { questionNow } from "./choices.js";
import { type Act, type Key, press } from "./keys.js";
import { type Data, openedOf, openSession, START, type State, settled } from "./model.js";
import { screen } from "./screen.js";
import { painted } from "./text.js";

const LOOKS_MS = 2000;
/** The tools take seconds to say who is signed in. */
const PARTS_MS = 60_000;
const VERSIONS_MS = 60 * 60_000;
/** How long the session may take to put away a card that you answered. */
const CLOSES_MS = 5000;
/** A key pressed this soon after a question came up was meant for what stood there before, so it answers nothing. */
const READS_MS = 500;

/** Another screen than the shell's, with no cursor and no wrapping. What is pasted comes with marks around it. */
const OPENS = "\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?2004h";
const CLOSES = "\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[0m\x1b[?1049l";

/** Those that the host does, whose answer is a line. The others take the terminal: they ask, or print more. */
const IN_VIEW = ["start", "stop", "pause", "resume"];
/** After these the view would be of a MoonVane that is no longer there. */
const ENDS = ["update", "remove --yes"];

const run = promisify(execFile);
/** What a program says. Null when it can't: a log that only root may read, or no systemd. */
const said = (program: string, ...given: string[]) =>
  run(program, given).then(
    ({ stdout }) => stdout.trimEnd(),
    () => null,
  );

/** The computer's own readings. */
function computer(): Pick<Data, "memory" | "disk"> {
  const { bavail, bsize } = statfsSync(existsSync(SERVICE_HOME) ? SERVICE_HOME : "/");
  return { memory: { used: totalmem() - freemem(), total: totalmem() }, disk: bavail * bsize };
}

async function versions(): Promise<Data["versions"]> {
  const mine = versionHere();
  return newestPackage(fromGitHub).then(
    ({ version }) => ({ mine, newest: version }),
    (err: Error) => ({ mine, why: err.message }),
  );
}

/** What the view needs of the terminal's two streams. */
export type Terminal = {
  input: Readable & Pick<ReadStream, "setRawMode">;
  output: Writable & Pick<WriteStream, "columns" | "rows" | "getColorDepth">;
};

/** Shows the view until you leave it. `inTerminal` does a word that needs the terminal for itself. */
export async function view(
  socket: string,
  inTerminal: (words: string[]) => Promise<void>,
  { input, output }: Terminal = { input: process.stdin, output: process.stdout },
): Promise<void> {
  let state: State = START;
  let data: Data = {
    ...{ server: hostname(), status: null, look: null, open: null, down: null, parts: null, versions: null },
    ...{ logs: [], restarts: 0, ...computer() },
  };
  let shown = "";
  /** The terminal is a word's for now. */
  let away = false;
  /** Goes up with each thing you do, since a look from before it is out of date. */
  let did = 0;
  /** The question that shows, and since when. */
  let asks = { what: "", since: 0 };
  /** The card that you answered last, and when: it still waits until the session has heard. */
  let answered = { id: "", at: 0 };
  let pasting = false;
  let nextLook = new AbortController();
  const looksNow = () => nextLook.abort();
  const failed = new AbortController();
  const fails = (err: Error) => failed.abort(err);
  const over = new AbortController();

  // A serial console says it has none.
  const model = () => ({ data, state, columns: output.columns || 80, rows: output.rows || 24, now: Date.now() });
  const draw = () => {
    if (away || over.signal.aborted) return;
    const next = painted(screen(model()), output.getColorDepth());
    if (next !== shown) output.write(next);
    shown = next;
    const what = `${openedOf({ data, state })?.waits?.id} ${questionNow({ data, state })?.question.question}`;
    if (what !== asks.what) asks = { what, since: Date.now() };
  };
  const learns = (more: Partial<Data>) => {
    data = { ...data, ...more };
    draw();
  };

  async function look(): Promise<void> {
    nextLook = new AbortController();
    const before = did;
    const session = openSession({ data, state })?.id ?? null;
    try {
      const { status, look } = await askServer({ word: "look", session }, socket);
      if (before !== did || !look) return;
      const { limits, repositories, latest, waits } = look;
      const isAnswered = waits?.id === answered.id && Date.now() - answered.at < CLOSES_MS;
      const open = session === null ? null : { id: session, latest, waits: isAnswered ? null : waits };
      data = { ...data, ...computer(), status, look: { limits, repositories }, open, down: null };
      state = settled({ data, state });
    } catch (err) {
      // What is chosen and typed stays, for when it answers again.
      data = { ...data, ...computer(), status: null, open: null, down: (err as Error).message };
      draw();
      return;
    }
    draw();
    // What this other one waits with isn't known yet.
    if (state.session !== session) looksNow();
  }

  /** Does `what` now, and again every `ms` or once `soon` says so, until the view is left. */
  async function every(ms: number, what: () => Promise<void>, soon = () => over.signal): Promise<void> {
    while (!over.signal.aborted) {
      await what();
      // It rejects only when it is cut short.
      await wait(ms, undefined, { signal: AbortSignal.any([over.signal, soon()]) }).catch(() => undefined);
    }
  }

  async function parts(): Promise<void> {
    const [parts, restarts] = await Promise.all([
      partsOf(socket),
      said("systemctl", "show", "moonvane", "--property", "NRestarts", "--value"),
    ]);
    learns({ parts, restarts: Number(restarts ?? 0) });
  }

  async function logs(): Promise<void> {
    if (state.item !== "Logs") return;
    const lines = await said("journalctl", "--unit", "moonvane", "--lines", "100", "--no-pager", "--quiet");
    learns({ logs: lines ? lines.split("\n") : [] });
  }

  const opens = () => {
    away = false;
    shown = "";
    input.setRawMode(true);
    input.resume();
    output.write(OPENS);
    draw();
  };
  const closes = () => {
    away = true;
    output.write(CLOSES);
    input.setRawMode(false);
    input.pause();
  };

  /** Gives the terminal to `words`, and takes it back when they are done. */
  async function hands(words: string[]): Promise<void> {
    closes();
    try {
      await inTerminal(words);
    } catch (err) {
      output.write(`${(err as Error).message}\n`);
    }
    process.exitCode = 0;
    if (ENDS.includes(words.join(" "))) {
      over.abort();
      return;
    }
    output.write("\nPress any key to go back.");
    input.setRawMode(true);
    input.resume();
    await once(input, "keypress");
    opens();
    looksNow();
    await parts();
  }

  /** Has the host do something, and shows what came of it. */
  async function does(what: () => Promise<string>): Promise<void> {
    did++;
    const note = await what().then(
      (text) => ({ text: text.replaceAll("\n", " "), failed: false }),
      (err: Error) => ({ text: err.message.replaceAll("\n", " "), failed: true }),
    );
    did++;
    state = { ...state, note };
    draw();
    looksNow();
  }

  async function acts(act: Act): Promise<void> {
    if (act.does === "leave") return over.abort();
    if (act.does === "answer") {
      const { session, asked, given } = act;
      if (data.open) data = { ...data, open: { ...data.open, waits: null } };
      return does(async () => {
        await askServer({ word: "answer", session, asked, given }, socket);
        answered = { id: asked, at: Date.now() };
        return "Answered.";
      });
    }
    const { words } = act;
    if (!IN_VIEW.includes(words[0] ?? "")) return hands(words);
    state = { ...state, note: { text: `${words[0]}…`, failed: false } };
    draw();
    return does(async () => {
      const text = await wordText(words, socket);
      if (text === null)
        throw new Error(`\`${words.join(" ")}\` needs more, or less. \`:\` lists what each word takes.`);
      return text;
    });
  }

  const answers = (next: State, act: Act | undefined) =>
    act?.does === "answer" || next.given !== state.given || (next.words !== null && state.words === null);

  /** What a key says while text is pasted. Null when it isn't for the view. */
  const heard = (key: Key): Key | null => {
    if (key.name === "paste-start" || key.name === "paste-end") {
      pasting = key.name === "paste-start";
      return null;
    }
    if (!pasting) return key;
    // A line that ends in what you paste isn't you pressing ↵, and letters outside a line of text aren't keys then.
    if (!state.command && !state.words) return null;
    return /^[\r\n]$/.test(key.sequence ?? "") ? { sequence: " " } : key;
  };

  const pressed = (_: string | undefined, said: Key) => {
    const key = away ? null : heard(said);
    if (!key) return;
    const { state: next, act } = press(model(), key);
    if (answers(next, act) && Date.now() - asks.since < READS_MS) return;
    const before = state;
    state = next;
    draw();
    if (next.session !== before.session) looksNow();
    if (next.item === "Logs" && before.item !== "Logs") logs().catch(fails);
    if (act) acts(act).catch(fails);
  };

  const resized = () => {
    // A word's output stands there, and the view draws all of itself after it.
    if (away) return;
    shown = "";
    output.write("\x1b[2J");
    draw();
  };
  const leaves = () => over.abort();
  // In the view it is a key. Else it is for the word that has the terminal, and this hears it too.
  const interrupted = () => {
    if (!away) leaves();
  };
  process.on("SIGINT", interrupted);
  // Else the shell would be left with no cursor, on the other screen.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.on(signal, leaves);
  emitKeypressEvents(input);
  input.on("keypress", pressed);
  input.on("end", leaves);
  output.on("resize", resized);
  opens();
  const loops = Promise.all([
    every(LOOKS_MS, look, () => nextLook.signal),
    every(PARTS_MS, parts),
    every(VERSIONS_MS, async () => learns({ versions: await versions() })),
    every(LOOKS_MS, logs),
  ]);
  try {
    await Promise.race([once(over.signal, "abort"), once(failed.signal, "abort"), loops]);
    failed.signal.throwIfAborted();
  } finally {
    over.abort();
    input.off("keypress", pressed);
    input.off("end", leaves);
    output.off("resize", resized);
    for (const signal of ["SIGHUP", "SIGTERM"] as const) process.off(signal, leaves);
    process.off("SIGINT", interrupted);
    if (!away) closes();
  }
}
