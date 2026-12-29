import { expect, it, vi } from "vitest";
import type { AppPages } from "../../../src/main/app-pane/app-pages.js";
import type { AppServers } from "../../../src/main/app-pane/app-servers.js";
import { serveApp } from "../../../src/main/app-pane/serve-app.js";
import type { AppPage } from "../../../src/shared/app-pane.js";

/** Serves with servers that answer when the test says so, and pages without Electron. */
function served() {
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const answers = new Map<string, (address: string | null) => void>();
  const open = new Map<string, AppPage>();
  const page = { url: "", loading: false, back: false, failed: null, refused: null };
  const go = vi.fn(async (session: string, url: string) => void open.set(session, { ...page, url }));
  serveApp({
    handle: (channel, fn) => handlers.set(channel, fn),
    servers: {
      start: async () => undefined,
      answered: (_: string, name: string) => new Promise((done) => answers.set(name, done)),
    } as unknown as AppServers,
    pages: { go, page: (session: string) => open.get(session) ?? null } as unknown as AppPages,
    folderOf: (session) => (session === "s1" ? "/work/shop" : null),
  });
  const ask = async (channel: string, ...args: unknown[]) => handlers.get(channel)?.(...args);
  const answer = async (name: string, address: string | null) => {
    await vi.waitFor(() => expect(answers.has(name)).toBe(true));
    answers.get(name)?.(address);
  };
  return { ask, answer, answers, go };
}

it("opens the page of the first server you started, and of no other", async () => {
  const { ask, answer, answers, go } = served();
  const web = ask("app:start", "s1", "web");
  await ask("app:start", "s1", "api");
  expect(answers.has("api")).toBe(false);
  await answer("web", "http://localhost:5173");
  await web;
  expect(go.mock.calls).toEqual([["s1", "http://localhost:5173"]]);
  // With a page open, one you start later leaves it where it is.
  const later = ask("app:start", "s1", "later");
  await answer("later", "http://localhost:4000");
  await later;
  expect(go).toHaveBeenCalledTimes(1);
});

it("opens no page for a server that ended before it answered, and the next one still can", async () => {
  const { ask, answer, go } = served();
  const web = ask("app:start", "s1", "web");
  await answer("web", null);
  await web;
  expect(go).not.toHaveBeenCalled();
  const api = ask("app:start", "s1", "api");
  await answer("api", "http://localhost:4000");
  await api;
  expect(go).toHaveBeenCalledWith("s1", "http://localhost:4000");
});

it("starts nothing in a session without a folder here", async () => {
  await expect(served().ask("app:start", "cloud", "web")).rejects.toThrow("no folder");
});
