import { expect, it, vi } from "vitest";
import { serveOwnServer } from "../../../src/main/server/serve-own-server.js";

it("tells how your server is, and tries it again, for MoonVane's own page alone", () => {
  const listeners = new Map<string, (from: string, arg?: unknown) => unknown>();
  const lost = { since: 5, why: "no route" };
  const state = {
    address: "sam@north",
    name: "north",
    reached: false,
    paused: false,
    lost,
    repositories: null,
    since: null,
    sessions: [],
  };
  const server = { state, tryNow: vi.fn(), asks: vi.fn(async () => ({ started: null })) };
  serveOwnServer({
    ipcMain: { handle: (channel, listener) => void listeners.set(channel, listener) },
    fromSettings: (from: string) => from === "page",
    server,
  });
  expect(listeners.get("own-server:get")?.("page")).toEqual(state);
  listeners.get("own-server:try")?.("page");
  expect(server.tryNow).toHaveBeenCalledOnce();
  listeners.get("own-server:ask")?.("page", { word: "sign-out", account: "github" });
  expect(server.asks).toHaveBeenCalledExactlyOnceWith({ word: "sign-out", account: "github" });
  // Those are for a session's own page, or nothing the server knows.
  for (const ask of [{ word: "answer", session: "1", asked: "a", given: {} }, { word: "sign-out", account: "x" }, null])
    expect(() => listeners.get("own-server:ask")?.("page", ask)).toThrow("nothing Settings asks");
  for (const listener of listeners.values()) expect(() => listener("elsewhere")).toThrow("only for MoonVane's page");
  expect(server.tryNow).toHaveBeenCalledOnce();
});
