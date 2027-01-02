// The full-screen view of `moonvane --remote-control` in a terminal: it asks the host how things are, draws that, and
// does what the keys say.

import { once } from "node:events";
import { existsSync, statfsSync } from "node:fs";
import { freemem, hostname, totalmem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { restarts, said, versions } from "../about.js";
import { SERVICE_HOME } from "../install.js";
import { partsOf } from "../look-after.js";
import { askPhones, askServer, wordText } from "../words.js";
import { questionNow } from "./choices.js";
import { type Act, commanding, press } from "./keys.js";
import { type Data, type Item, openedOf, openSession, START, type State, settled } from "./model.js";
import { screen } from "./screen.js";
import { fullScreen, type InTerminal, type Key, READS_MS, type Terminal } from "./terminal.js";

const LOOKS_MS = 2000;
/** The tools take seconds to say who is signed in. */
const PARTS_MS = 60_000;
const VERSIONS_MS = 60 * 60_000;
/** How long the session may take to put away a card that you answered. */
const CLOSES_MS = 5000;
/** Those that the host does, whose answer is a line. The others take the terminal: they ask, or print more. */
const IN_VIEW = [
  "start",
  "stop",
  "pause",
  "resume",
  "clone",
  "sign-out",
  "unpair",
  "limits",
  "alerts",
  "provider",
  "forget",
];
/** After these the view would be of a MoonVane that is no longer there. */
const ENDS = ["update", "update --now", "remove --yes"];

/** The computer's own readings. */
function computer(): Pick<Data, "memory" | "disk"> {
  const { bavail, bsize } = statfsSync(existsSync(SERVICE_HOME) ? SERVICE_HOME : "/");
  return { memory: { used: totalmem() - freemem(), total: totalmem() }, disk: bavail * bsize };
}

/** How the view starts on `words`: where they are read or go on being written, or with them done. */
function opensOn(words: readonly string[]): { state: State; act?: Act } {
  const [word] = words;
  if (word === undefined) return { state: START };
  if (word === "logs") return { state: { ...START, item: "Logs", inside: true } };
  if (word === "clone") return { state: commanding(START, "clone ") };
  return { state: START, act: { does: "run", words: [...words] } };
}

/** Shows the view until you leave it. `inTerminal` does a word that needs the terminal for itself. */
export async function view(
  socket: string,
  inTerminal: InTerminal,
  terminal: Terminal = { input: process.stdin, output: process.stdout },
  on: readonly string[] = [],
): Promise<void> {
  const first = opensOn(on);
  let { state } = first;
  let data: Data = {
    ...{ server: hostname(), status: null, look: null, open: null, down: null, parts: null, versions: null },
    devices: null,
    ...{ logs: [], restarts: 0, ...computer() },
  };
  /** Goes up with each thing you do, since a look from before it is out of date. */
  let did = 0;
  /** The question that shows, and since when. */
  let asks = { what: "", since: 0 };
  /** The card that you answered last, and when: it still waits until the session has heard. */
  let answered = { id: "", at: 0 };
  let nextLook = new AbortController();
  const looksNow = () => nextLook.abort();
  const failed = new AbortController();
  const fails = (err: Error) => failed.abort(err);
  const over = new AbortController();
  const at = fullScreen(terminal, {
    redraws: () => draw(),
    pressed: (key, pasted) => pressed(key, pasted),
    leaves: () => over.abort(),
  });

  const model = () => ({ data, state, ...at.size(), now: Date.now() });
  const draw = () => {
    if (over.signal.aborted) return;
    at.draws(screen(model()));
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
    const [parts, again] = await Promise.all([partsOf(socket), restarts(), devices()]);
    learns({ parts, restarts: again });
  }

  async function devices(): Promise<void> {
    // Why the host doesn't answer is what the look at it says.
    learns({ devices: await askPhones({ word: "phones" }, socket).catch(() => null) });
  }

  async function logs(): Promise<void> {
    const lines = await said("journalctl", "--unit", "moonvane", "--lines", "100", "--no-pager", "--quiet");
    learns({ logs: lines ? lines.split("\n") : [] });
  }

  /** What an item reads for as long as it is chosen. */
  const reads: Partial<Record<Item, () => Promise<void>>> = { Devices: devices, Logs: logs };

  /** Gives the terminal to `words`, and takes it back when they are done. */
  async function hands(words: string[]): Promise<void> {
    const isDone = await at.lends(inTerminal, words);
    if (isDone && ENDS.includes(words.join(" "))) return over.abort();
    await at.returns();
    // Settings keeps a view that it opened for an update until that is over, whatever came of it.
    if (on[0] === "update") return over.abort();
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
      if (words[0] === "sign-out" || words[0] === "unpair" || words[0] === "provider") parts().catch(fails);
      return text;
    });
  }

  const answers = (next: State, act: Act | undefined) =>
    act?.does === "answer" || next.given !== state.given || (next.words !== null && state.words === null);

  const pressed = (key: Key, pasted: boolean) => {
    // Outside a line of text its letters aren't keys.
    if (pasted && !state.command && !state.words) return;
    const { state: next, act } = press(model(), key);
    if (answers(next, act) && Date.now() - asks.since < READS_MS) return;
    const before = state;
    state = next;
    draw();
    if (next.session !== before.session) looksNow();
    if (next.item !== before.item) reads[next.item]?.().catch(fails);
    if (act) acts(act).catch(fails);
  };

  at.opens();
  if (first.act) acts(first.act).catch(fails);
  const loops = Promise.all([
    every(LOOKS_MS, look, () => nextLook.signal),
    every(PARTS_MS, parts),
    every(VERSIONS_MS, async () => learns({ versions: await versions() })),
    every(LOOKS_MS, async () => reads[state.item]?.()),
  ]);
  try {
    await Promise.race([once(over.signal, "abort"), once(failed.signal, "abort"), loops]);
    failed.signal.throwIfAborted();
  } finally {
    over.abort();
    at.ends();
  }
}
