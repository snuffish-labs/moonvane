import { expect, it, vi } from "vitest";
import { serveServers } from "../../../src/main/settings/serve-servers.js";

it("answers only MoonVane's page, each channel with what it is for", async () => {
  const servers = { list: vi.fn(), add: vi.fn(), remove: vi.fn() };
  const plugins = {
    list: vi.fn(),
    find: vi.fn(),
    add: vi.fn(),
    turn: vi.fn(),
    remove: vi.fn(),
    addMarketplace: vi.fn(),
  };
  const handlers = new Map<string, (e: string, ...args: unknown[]) => unknown>();
  const ipcMain = {
    handle: (channel: string, fn: (e: string, ...args: unknown[]) => unknown) => void handlers.set(channel, fn),
  };
  serveServers<string>({ ipcMain, fromSettings: (e) => e === "page", servers, plugins });
  const all = [...Object.values(servers), ...Object.values(plugins)];
  for (const [channel, fn] of handlers) expect(() => fn("other"), channel).toThrow("only for MoonVane's page");
  for (const work of all) expect(work).not.toHaveBeenCalled();
  for (const fn of handlers.values()) fn("page", "a", "b");
  for (const work of all) expect(work).toHaveBeenCalledOnce();
  expect(plugins.turn).toHaveBeenCalledWith("a", "b");
});
