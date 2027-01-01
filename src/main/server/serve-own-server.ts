// Settings › Your server's IPC (plan SV6). Its address is a setting, so that goes the way of the others.

import { askOf } from "@moonvane/core/server-control";
import { isPageAsk, type ServerSessions } from "./server-sessions.js";

export function serveOwnServer<E>(deps: {
  ipcMain: { handle(channel: string, listener: (e: E, arg: unknown) => unknown): void };
  fromSettings: (e: E) => boolean;
  server: Pick<ServerSessions, "state" | "tryNow" | "asks">;
}): void {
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
}
