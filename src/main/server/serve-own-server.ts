// Settings › Your server's IPC (plan SV6). Its address is a setting, so that goes the way of the others.

import { isObject } from "@moonvane/core/json-file";
import { askOf } from "@moonvane/core/server-control";
import { SERVER_VIEW, type TerminalSize, VIEW_WORDS, type ViewWord } from "../../shared/terminal.js";
import { sizeOf } from "../terminal/serve-terminal.js";
import type { Terminals } from "../terminal/terminals.js";
import { isPageAsk, type ServerSessions, viewOf } from "./server-sessions.js";

type Views = {
  server: Pick<ServerSessions, "state">;
  terminals: Pick<Terminals, "list" | "start" | "end">;
  /** Where `ssh` runs. */
  home: string;
};

/** Opens the server's own view in a terminal, which is the only one of its kind. */
function opensView({ server, terminals, home }: Views) {
  /** The one that gets a newer MoonVane there. Ending it halfway could leave the server without one. */
  let updates: string | null = null;
  return (size: TerminalSize, word: ViewWord | null): string => {
    const [there] = terminals.list(SERVER_VIEW);
    if (there?.ended === null && (word === null || there.id === updates)) return there.id;
    if (!server.state) throw new Error("You have no server.");
    if (there) terminals.end(there.id);
    const id = terminals.start(SERVER_VIEW, home, size, viewOf(server.state.address, word));
    if (word === "update") updates = id;
    return id;
  };
}

export function serveOwnServer<E>(
  deps: Views & {
    ipcMain: { handle(channel: string, listener: (e: E, arg: unknown) => unknown): void };
    fromSettings: (e: E) => boolean;
    server: Pick<ServerSessions, "state" | "tryNow" | "asks">;
  },
): void {
  const { ipcMain, fromSettings, server } = deps;
  const handle = (channel: string, fn: (arg: unknown) => unknown) =>
    ipcMain.handle(channel, (e, arg) => {
      if (!fromSettings(e)) throw new Error(`${channel} is only for MoonVane's page`);
      return fn(arg);
    });
  handle("own-server:get", () => server.state);
  handle("own-server:try", () => server.tryNow());
  handle("own-server:ask", (arg) => {
    const ask = askOf(arg);
    if (!isPageAsk(ask)) throw new Error("That is nothing Settings asks of your server");
    return server.asks(ask);
  });
  const opens = opensView(deps);
  // The page can choose among the words that Settings has a button for, and neither the server nor the program.
  handle("own-server:view", (arg) => {
    const { size, word } = isObject(arg) ? arg : {};
    const on = VIEW_WORDS.find((one) => one === word) ?? null;
    if (on === null && word !== null) throw new Error("That is nothing your server's view opens on.");
    return opens(sizeOf(size), on);
  });
}
