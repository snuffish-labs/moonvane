// Settings › Your server's IPC (plan SV6). Its address is a setting, so that goes the way of the others.

import type { ServerSessions } from "./server-sessions.js";

export function serveOwnServer<E>(deps: {
  ipcMain: { handle(channel: string, listener: (e: E) => unknown): void };
  fromSettings: (e: E) => boolean;
  server: Pick<ServerSessions, "state" | "tryNow">;
}): void {
  const { ipcMain, fromSettings, server } = deps;
  const handle = (channel: string, fn: () => unknown) =>
    ipcMain.handle(channel, (e) => {
      if (!fromSettings(e)) throw new Error(`${channel} is only for MoonVane's page`);
      return fn();
    });
  handle("own-server:get", () => server.state);
  handle("own-server:try", () => server.tryNow());
}
