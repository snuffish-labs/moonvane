import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { serveTerminal } from "../../../src/main/terminal/serve-terminal.js";
import type { TerminalAsk } from "../../../src/main/terminal/terminal-host.js";
import { Terminals } from "../../../src/main/terminal/terminals.js";

const size = { cols: 80, rows: 24 };

/** The terminals as the window's page has them; the test plays the host's process. */
function served() {
  const hosts: (EventEmitter & { asked: TerminalAsk[] })[] = [];
  const wrote: [text: string, turn: number][] = [];
  const terminals = new Terminals({
    fork: () => {
      const asked: TerminalAsk[] = [];
      const host = Object.assign(new EventEmitter(), {
        ...{ asked, postMessage: (msg: TerminalAsk) => void asked.push(msg) },
      });
      hosts.push(host);
      return host;
    },
    shell: "/bin/zsh",
    onChange: () => undefined,
    onWrote: (_id, text, turn) => wrote.push([text, turn]),
  });
  const channels = new Map<string, (...args: unknown[]) => unknown>();
  serveTerminal({
    handle: (channel, fn) => void channels.set(channel, fn),
    terminals,
    folderOf: (session) => (session === "s1" ? "/work/shop" : null),
  });
  const ask = (channel: string, ...args: unknown[]) => channels.get(`terminal:${channel}`)?.(...args);
  const asked = (type: TerminalAsk["type"]) => hosts.at(-1)?.asked.filter((msg) => msg.type === type);
  return { terminals, hosts, wrote, ask, asked, says: (msg: object) => hosts.at(-1)?.emit("message", msg) };
}

it("opens your shell in the session's folder, which the page can't choose", () => {
  const { ask, asked, hosts } = served();
  const id = ask("start", "s1", size);
  expect(asked("start")).toEqual([{ type: "start", id, shell: "/bin/zsh", cwd: "/work/shop", size }]);
  expect(() => ask("start", "a review", size)).toThrow("no folder");
  expect(() => ask("start", "s1", { cols: 0, rows: 24 })).toThrow("that size");
  expect(() => ask("write", "another", "ls\r")).toThrow("closed");
  ask("start", "s1", size);
  expect(hosts).toHaveLength(1);
});

it("says what runs in each, and forgets one that ended unless there is a reason to read", () => {
  const { ask, says } = served();
  const [one, two] = [ask("start", "s1", size), ask("start", "s1", size)];
  says({ type: "doing", id: one, command: "npm run dev" });
  says({ type: "ended", id: two, why: "/bin/zsh ended with exit code 1." });
  const over = { id: two, doing: null, ended: "/bin/zsh ended with exit code 1." };
  expect(ask("list", "s1")).toEqual([{ id: one, doing: "npm run dev", ended: null }, over]);
  expect(ask("list", "s2")).toEqual([]);
  says({ type: "ended", id: one, why: null });
  expect(ask("list", "s1")).toEqual([over]);
  ask("end", two);
  expect(ask("list", "s1")).toEqual([]);
});

it("gives a page what was written before it, and holds a terminal only for a page that shows it", () => {
  const { ask, says, asked, wrote, terminals } = served();
  const id = ask("start", "s1", size);
  const read = () => asked("read")?.map((msg) => msg.type === "read" && msg.chars);
  says({ type: "wrote", id, text: "$ " });
  expect(read()).toEqual([2]);
  expect(ask("show", id)).toEqual({ text: "$ ", turn: 1 });
  says({ type: "wrote", id, text: "hello" });
  expect(wrote).toEqual([["hello", 1]]);
  expect(read()).toEqual([2]);
  ask("read", id, 3);
  // No more than it was sent, whatever the page says.
  terminals.leaveAll();
  ask("read", id, 50);
  expect(read()).toEqual([2, 3, 2]);
  expect(ask("show", id)).toEqual({ text: "$ hello", turn: 2 });
  says({ type: "wrote", id, text: "!" });
  expect(wrote).toEqual([
    ["hello", 1],
    ["!", 2],
  ]);
});

it("keeps the newest of what was written, with the modes a program turned on before that", () => {
  const { ask, says } = served();
  const id = ask("start", "s1", size);
  says({ type: "wrote", id, text: "\x1b[?1049;1h\x1b[?25l\x1b[?2004h\x1b[?2004l" });
  says({ type: "wrote", id, text: `${"x".repeat(150_000)}\x1b[38;5;12m${"y".repeat(199_997)}` });
  // The colour's code was cut in two, so what is left of it goes too, up to the next line.
  says({ type: "wrote", id, text: "\nlast" });
  expect(ask("show", id)).toEqual({ text: "\x1b[?1049h\x1b[?1h\x1b[?25l\x1b[?2004l\nlast", turn: 1 });
});

it("ends its host as MoonVane quits, and waits for it", async () => {
  const { ask, asked, terminals, hosts } = served();
  await terminals.stop();
  ask("start", "s1", size);
  let isGone = false;
  const stopped = terminals.stop().then(() => {
    isGone = true;
  });
  expect(asked("stop")).toHaveLength(1);
  await Promise.resolve();
  expect(isGone).toBe(false);
  hosts[0]?.emit("exit", 0);
  await stopped;
});

it("says so when the terminals' process ends, and starts another for the next", () => {
  const { ask, hosts } = served();
  const id = ask("start", "s1", size);
  hosts[0]?.emit("exit", 139);
  expect(ask("list", "s1")).toEqual([{ id, doing: null, ended: "The terminals stopped working (139)." }]);
  ask("start", "s1", size);
  expect(hosts).toHaveLength(2);
});

it("ends a session's terminals with it", () => {
  const { ask, asked, terminals } = served();
  const id = ask("start", "s1", size);
  terminals.endSession("s2");
  terminals.endSession("s1");
  expect(asked("end")).toEqual([{ type: "end", id }]);
  expect(terminals.sessions()).toEqual([]);
});

it("knows the process of each shell while it runs, and whose session it is", () => {
  const { terminals, ask, says } = served();
  const id = ask("start", "s1", size);
  expect(terminals.shells()).toEqual([]);
  says({ type: "started", id, pid: 4711 });
  expect(terminals.shells()).toEqual([{ session: "s1", pid: 4711 }]);
  says({ type: "ended", id, why: "It ended with exit code 1." });
  expect(terminals.shells()).toEqual([]);
});
