// The terminal while a full-screen view has it: another screen than the shell's, which a word can borrow and which is
// always given back.

import { once } from "node:events";
import { emitKeypressEvents } from "node:readline";
import type { Readable, Writable } from "node:stream";
import type { ReadStream, WriteStream } from "node:tty";
import { type Line, painted } from "./text.js";

/** As Node's `readline` tells a key. */
export type Key = { name?: string; sequence?: string; ctrl?: boolean; meta?: boolean };

/** A key pressed this soon after a question came up was meant for what stood there before, so it answers nothing. */
export const READS_MS = 500;

/** With no cursor and no wrapping. What is pasted comes with marks around it. */
const OPENS = "\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[?2004h";
const CLOSES = "\x1b[?2004l\x1b[?7h\x1b[?25h\x1b[0m\x1b[?1049l";

/** What the view needs of the terminal's two streams. */
export type Terminal = {
  input: Readable & Pick<ReadStream, "setRawMode">;
  output: Writable & Pick<WriteStream, "columns" | "rows" | "getColorDepth">;
};

/** Does a word of the shell that needs the terminal for itself. */
export type InTerminal = (words: string[]) => Promise<void>;

type Heard = {
  /** Nothing of the view is left on the screen. */
  redraws: () => void;
  /** `pasted`: it is text, and not a key that you pressed. */
  pressed: (key: Key, pasted: boolean) => void;
  /** The terminal or the process goes. */
  leaves: () => void;
};

export function fullScreen({ input, output }: Terminal, on: Heard) {
  let shown = "";
  let pasting = false;
  let away = true;
  // A serial console says it has none.
  const size = () => ({ columns: output.columns || 80, rows: output.rows || 24 });
  const draws = (lines: readonly Line[]) => {
    if (away) return;
    const next = painted(lines, output.getColorDepth());
    if (next !== shown) output.write(next);
    shown = next;
  };
  const opens = () => {
    away = false;
    shown = "";
    input.setRawMode(true);
    input.resume();
    output.write(OPENS);
    on.redraws();
  };
  const closes = () => {
    away = true;
    output.write(CLOSES);
    input.setRawMode(false);
    input.pause();
  };
  const resized = () => {
    // A word's output stands there, and the view draws all of itself after it.
    if (away) return;
    shown = "";
    output.write("\x1b[2J");
    on.redraws();
  };
  // In the view ⌃C is a key. Else it is for the word that has the terminal, and this hears it too.
  const interrupted = () => {
    if (!away) on.leaves();
  };

  const heard = (_: string | undefined, key: Key) => {
    if (away) return;
    if (key.name === "paste-start" || key.name === "paste-end") pasting = key.name === "paste-start";
    // A line that ends in what you paste isn't you pressing ↵.
    else on.pressed(pasting && /^[\r\n]$/.test(key.sequence ?? "") ? { sequence: " " } : key, pasting);
  };

  /** Gives the terminal to `words`. Says whether they worked; when not, why stands there. */
  async function lends(does: InTerminal, words: string[]): Promise<boolean> {
    closes();
    try {
      await does(words);
      return true;
    } catch (err) {
      output.write(`${(err as Error).message}\n`);
      return false;
    } finally {
      // It is the word's, and the view goes on.
      process.exitCode = 0;
    }
  }

  /** Waits until what a word left on the terminal is read, and takes the terminal back. */
  async function returns(): Promise<void> {
    output.write("\nPress any key to go back.");
    input.setRawMode(true);
    input.resume();
    await once(input, "keypress");
    output.write("\n");
    opens();
  }

  function ends(): void {
    input.off("keypress", heard);
    input.off("end", on.leaves);
    output.off("resize", resized);
    for (const signal of ["SIGHUP", "SIGTERM"] as const) process.off(signal, on.leaves);
    process.off("SIGINT", interrupted);
    if (!away) closes();
  }

  emitKeypressEvents(input);
  input.on("keypress", heard);
  input.on("end", on.leaves);
  output.on("resize", resized);
  // Else the shell would be left with no cursor, on the other screen.
  for (const signal of ["SIGHUP", "SIGTERM"] as const) process.on(signal, on.leaves);
  process.on("SIGINT", interrupted);
  return { size, draws, opens, lends, returns, ends };
}
