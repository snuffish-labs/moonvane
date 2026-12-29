// Settings › Servers and plugins over IPC (plan LD12), for MoonVane's page only: each runs as you in your sessions.

import type { ClaudePlugins } from "./claude-plugins.js";
import type { ClaudeServers } from "./claude-servers.js";

export interface ServeServersDeps<HandleEvent> {
  ipcMain: { handle(channel: string, listener: (e: HandleEvent, ...args: unknown[]) => unknown): void };
  fromSettings: (e: HandleEvent) => boolean;
  servers: Pick<ClaudeServers, "list" | "add" | "remove">;
  plugins: Pick<ClaudePlugins, "list" | "find" | "add" | "turn" | "remove" | "addMarketplace">;
}

export function serveServers<HandleEvent>(deps: ServeServersDeps<HandleEvent>): void {
  const { ipcMain, fromSettings, servers, plugins } = deps;
  const handle = (channel: string, answer: (...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (!fromSettings(e)) throw new Error(`${channel} is only for MoonVane's page`);
      return answer(...args);
    });
  handle("servers:list", () => servers.list());
  handle("servers:add", (server) => servers.add(server));
  handle("servers:remove", (server) => servers.remove(server));
  handle("plugins:list", () => plugins.list());
  handle("plugins:find", (words) => plugins.find(words));
  handle("plugins:add", (id) => plugins.add(id));
  handle("plugins:turn", (plugin, on) => plugins.turn(plugin, on));
  handle("plugins:remove", (plugin) => plugins.remove(plugin));
  handle("plugins:add-marketplace", (source) => plugins.addMarketplace(source));
}
