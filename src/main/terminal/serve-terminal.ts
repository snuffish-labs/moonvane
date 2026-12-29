// The page's side of the terminals (plan LD6): MoonVane's page names a session or one of its terminals, never a folder or
// a program. What is typed in it goes to the user's own shell.

import { isObject } from "@moonvane/core/json-file";
import type { TerminalSize } from "../../shared/terminal.js";
import type { Terminals } from "./terminals.js";

const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export function sizeOf(value: unknown): TerminalSize {
  if (isObject(value) && isCount(value.cols) && isCount(value.rows) && value.cols <= 1_000 && value.rows <= 1_000)
    return { cols: value.cols, rows: value.rows };
  throw new Error("A terminal can't have that size.");
}

export function serveTerminal(deps: {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  terminals: Terminals;
  /** The folder of a session that runs on this computer; null for any other. */
  folderOf: (session: string) => string | null;
}): void {
  const { handle, terminals } = deps;
  handle("terminal:list", (session) => terminals.list(String(session)));
  handle("terminal:start", (session, size) => {
    const folder = deps.folderOf(String(session));
    if (folder === null) throw new Error("That session has no folder to open a terminal in.");
    return terminals.start(String(session), folder, sizeOf(size));
  });
  handle("terminal:show", (id) => terminals.show(String(id)));
  handle("terminal:leave", (id) => terminals.leave(String(id)));
  handle("terminal:write", (id, text) => terminals.write(String(id), String(text)));
  handle("terminal:read", (id, chars) => isCount(chars) && terminals.read(String(id), chars));
  handle("terminal:resize", (id, size) => terminals.resize(String(id), sizeOf(size)));
  handle("terminal:end", (id) => terminals.end(String(id)));
}
