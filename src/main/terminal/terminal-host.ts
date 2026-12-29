// The terminal host: MoonVane's utilityProcess that holds the shells. Main forks it with the first terminal.

import type { TerminalSize } from "../../shared/terminal.js";
import { type ShellStart, Shells } from "./shells.js";

/** What main asks of it. */
export type TerminalAsk =
  | ({ type: "start" } & ShellStart)
  | { type: "write"; id: string; text: string }
  | { type: "resize"; id: string; size: TerminalSize }
  | { type: "read"; id: string; chars: number }
  | { type: "end"; id: string }
  | { type: "stop" };

const port = process.parentPort;
if (!port) throw new Error("The terminal host runs only as MoonVane's utilityProcess.");
const shells = new Shells((msg) => port.postMessage(msg));

port.on("message", ({ data }: { data: TerminalAsk }) => {
  switch (data.type) {
    case "start":
      return shells.start(data);
    case "write":
      return shells.write(data.id, data.text);
    case "resize":
      return shells.resize(data.id, data.size);
    case "read":
      return shells.read(data.id, data.chars);
    case "end":
      return shells.end(data.id);
    case "stop":
      return shells.endAll().then(() => process.exit(0));
  }
});
