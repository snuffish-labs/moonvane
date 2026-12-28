import { expect, it, vi } from "vitest";
import { serveGitHub } from "../../../src/main/github/serve-github.js";
import type { Settings } from "../../../src/shared/settings.js";

const account = { id: 7, login: "sam-l", name: "Sam Lind" };

function served(ask: () => Promise<typeof account> = async () => account, current = { gitHub: false }) {
  const handlers = new Map<string, (e: { page: boolean }) => unknown>();
  const set = vi.fn(async () => undefined);
  serveGitHub<{ page: boolean }>({
    ipcMain: { handle: (channel, listener) => void handlers.set(channel, listener) },
    fromSettings: (e) => e.page,
    gitHub: {
      state: () => ({ state: "off" }),
      account: ask,
      repositories: async () => ({ repositories: [], hidden: false }),
    },
    settings: { set, current: current as Settings },
  });
  return { call: async (channel: string, page = true) => handlers.get(channel)?.({ page }), handlers, set };
}

it("starts to use the CLI's sign-in only once GitHub takes it", async () => {
  const works = served();
  await works.call("github:use");
  expect(works.set).toHaveBeenCalledWith("gitHub", "on");

  const refused = served(() => Promise.reject(new Error("Run gh auth login")));
  await expect(refused.call("github:use")).rejects.toThrow("Run gh auth login");
  expect(refused.set).not.toHaveBeenCalled();
});

it("stays off when you stop it while GitHub is slow to answer", async () => {
  const current = { gitHub: true };
  const slow = served(async () => {
    current.gitHub = false;
    return account;
  }, current);
  await slow.call("github:use");
  expect(slow.set).not.toHaveBeenCalled();
});

it("answers only MoonVane's page", async () => {
  const { call, handlers } = served();
  expect(await call("github:get")).toEqual({ state: "off" });
  expect(await call("github:repositories")).toEqual({ repositories: [], hidden: false });
  for (const channel of handlers.keys()) await expect(call(channel, false)).rejects.toThrow("only for MoonVane's page");
});
