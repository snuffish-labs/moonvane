import { expect, it, vi } from "vitest";
import { serveOwnServer } from "../../../src/main/server/serve-own-server.js";

it("tells how your server is, and tries it again, for MoonVane's own page alone", () => {
  const listeners = new Map<string, (from: string) => unknown>();
  const lost = { since: 5, why: "no route" };
  const state = { address: "sam@north", name: "north", reached: false, paused: false, lost, repositories: null };
  const server = { state, tryNow: vi.fn() };
  serveOwnServer({
    ipcMain: { handle: (channel, listener) => void listeners.set(channel, listener) },
    fromSettings: (from: string) => from === "page",
    server,
  });
  expect(listeners.get("own-server:get")?.("page")).toEqual(state);
  listeners.get("own-server:try")?.("page");
  expect(server.tryNow).toHaveBeenCalledOnce();
  for (const listener of listeners.values()) expect(() => listener("elsewhere")).toThrow("only for MoonVane's page");
  expect(server.tryNow).toHaveBeenCalledOnce();
});
