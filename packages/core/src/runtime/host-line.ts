// What MoonVane and its session host say to each other over the host's socket: one JSON text to a line. The host is a
// process of its own, so Electron's message ports don't reach it: a line says which session or tab it is for instead.

import type { Duplex } from "node:stream";

export type HostLine =
  /** The pool's own: `PoolMainMsg` one way, `PoolHostMsg` the other. */
  | { to: "pool"; msg: unknown }
  /** What went over the session's port: `MainMsg` one way, `HostMsg` the other. */
  | { to: "session"; id: string; msg: unknown }
  /** What the window and the session write to each other. */
  | { to: "tab"; id: string; tab: number; text: string }
  | { to: "tab-opens" | "tab-closes"; id: string; tab: number };

/** A line, checked where it enters; the message in it is checked by whoever it is for. */
function hostLineOf(text: string): HostLine {
  const line: unknown = JSON.parse(text);
  const { to, id, tab, msg, text: said } = (line ?? {}) as Record<string, unknown>;
  if (to === "pool") return { to, msg };
  if (to === "session" && typeof id === "string") return { to, id, msg };
  if (typeof id === "string" && typeof tab === "number") {
    if (to === "tab" && typeof said === "string") return { to, id, tab, text: said };
    if (to === "tab-opens" || to === "tab-closes") return { to, id, tab };
  }
  throw new Error(`Not a message between MoonVane and its session host: ${text.slice(0, 200)}`);
}

/** Hears the lines that come in on `stream`, and says one. A line that can't be read ends the stream with an error. */
export function hostLines(stream: Duplex, hear: (line: HostLine) => void): (line: HostLine) => void {
  let started: Buffer[] = [];
  // Not `readline`: it also ends a line at U+2028 and U+2029, which JSON leaves as they are.
  stream.on("data", (chunk: Buffer) => {
    let from = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, from)) {
      const text = Buffer.concat([...started, chunk.subarray(from, end)]).toString();
      started = [];
      from = end + 1;
      let line: HostLine;
      try {
        line = hostLineOf(text);
      } catch (err) {
        stream.destroy(err as Error);
        return;
      }
      try {
        hear(line);
      } catch (err) {
        // It is about this message: the ones after it are still heard.
        queueMicrotask(() => {
          throw err;
        });
      }
    }
    if (from < chunk.length) started.push(chunk.subarray(from));
  });
  return (line) => {
    if (stream.writable) stream.write(`${JSON.stringify(line)}\n`);
  };
}
