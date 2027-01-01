import { EventEmitter } from "node:events";
import { expect, it, vi } from "vitest";
import { serveOwnServer } from "../../../src/main/server/serve-own-server.js";
import type { TerminalAsk } from "../../../src/main/terminal/terminal-host.js";
import { Terminals } from "../../../src/main/terminal/terminals.js";
import { SERVER_VIEW } from "../../../src/shared/terminal.js";

const lost = { since: 5, why: "no route" };
const state = {
  ...{ address: "sam@north", name: "north", reached: false, paused: false, lost },
  ...{ repositories: null, since: null, limits: null, trusted: [], sessions: [] },
};

/** What the page asks of main. The terminals' own process is a stand-in. */
function served() {
  const listeners = new Map<string, (from: string, arg?: unknown) => unknown>();
  const asked: TerminalAsk[] = [];
  const terminals = new Terminals({
    fork: () => Object.assign(new EventEmitter(), { postMessage: (msg: TerminalAsk) => void asked.push(msg) }),
    ...{ shell: "/bin/zsh", onChange: () => undefined, onWrote: () => undefined },
  });
  const server = { state, tryNow: vi.fn(), asks: vi.fn(async () => ({ started: null })) };
  serveOwnServer({
    ipcMain: { handle: (channel, listener) => void listeners.set(channel, listener) },
    fromSettings: (from: string) => from === "page",
    ...{ server, terminals, home: "/home/sam" },
  });
  return { listeners, server, terminals, asked };
}

it("tells how your server is, and tries it again, for MoonVane's own page alone", () => {
  const { listeners, server } = served();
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

it("opens the server's own view on a word Settings has a button for, one at a time", () => {
  const { listeners, terminals, asked } = served();
  const view = (word: unknown) => listeners.get("own-server:view")?.("page", { size: { cols: 80, rows: 24 }, word });
  const open = () => terminals.list(SERVER_VIEW).map(({ id }) => id);
  const first = view(null);
  expect(asked[0]).toMatchObject({ type: "start", shell: "ssh", cwd: "/home/sam" });
  expect(asked[0]).toHaveProperty("args", expect.arrayContaining(["-t", "sam@north"]));
  const runs = () => asked.flatMap((msg) => (msg.type === "start" ? [msg.args?.at(-1)] : []));
  expect(runs()).toEqual(["/usr/local/bin/moonvane --remote-control"]);
  expect(view(null)).toBe(first);
  const second = view("sign-in github");
  expect(open()).toEqual([second]);
  expect(runs().at(-1)).toBe("/usr/local/bin/moonvane --remote-control view sign-in github");
  // Ending that one could leave the server without a MoonVane.
  const updates = view("update");
  expect(view("logs")).toBe(updates);
  expect(open()).toEqual([updates]);
  terminals.end(String(updates));
  expect(view("logs")).not.toBe(updates);
  for (const word of ["remove --yes", "logs; reboot", undefined]) expect(() => view(word)).toThrow("opens on");
});
