// The phones' page from the server's real host: what Tailscale would bring is asked of its port here.
import { createECDH } from "node:crypto";
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { type AddressInfo, connect, createServer } from "node:net";
import { join } from "node:path";
import type { HostMsg } from "@moonvane/core/protocol";
import { expect, it, vi } from "vitest";
import { phonesHere } from "../../src/server/phone.js";
import { view } from "../../src/server/view/view.js";
import { askServer, pairText } from "../../src/server/words.js";
import type { PhoneShown } from "../../src/shared/phone.js";
import { ends, server, stateFolder } from "./host.js";
import { terminal } from "./terminal.js";

vi.mock("../../src/server/update.js", async (real) => ({
  ...(await real<object>()),
  // The package that a test runs from is Node's own folder, and has no version.
  versionHere: () => "1.0.0",
  newestPackage: async () => ({ version: "1.0.0" }),
}));

const HOST = "north.example.ts.net";
const APPROVAL = { id: "c", kind: "approval", tool: "Bash", detail: "git push", rule: "Bash(git push)" };
const card = { type: "card", card: APPROVAL } as unknown as HostMsg;

const freePort = () =>
  new Promise<number>((resolve) => {
    const taken = createServer().listen(0, "127.0.0.1", () => {
      const { port } = taken.address() as AddressInfo;
      taken.close(() => resolve(port));
    });
  });

type Goes = { state: "works" | "free" } | { state: "failed"; why: string };

/** A server that phones can come to. `goes`: where Tailscale brings them. */
async function forPhones({ folder = stateFolder(), before, goes = { state: "works" }, alerts }: Partial<Setup> = {}) {
  const port = await freePort();
  const web = join(folder, "web");
  mkdirSync(web, { recursive: true });
  writeFileSync(join(web, "phone.html"), "the page");
  const tailscale = { state: async () => ({ state: "running" as const, host: HOST }), looks: async () => goes };
  const sources = {
    disk: () => ({ free: 50e9, total: 80e9 }),
    endedWorktrees: async () => 0,
    providers: async () => ({
      claude: { state: "in" as const, as: "the max plan" },
      antigravity: { state: "missing" as const },
    }),
    restarts: async () => 0,
    ...alerts,
  };
  const at = server(
    before,
    folder,
    await phonesHere({ state: folder, webDist: web, listens: port, tailscale, alerts: sources }),
  );
  let cookie = "";
  const asks = (path: string, sent?: object) => {
    const headers = { Host: HOST, ...(sent && { Origin: `https://${HOST}` }), ...(cookie && { Cookie: cookie }) };
    const method = sent ? "POST" : "GET";
    const asked = request({ host: "127.0.0.1", port, path, method, headers, agent: false });
    asked.end(sent && JSON.stringify(sent));
    return asked;
  };
  const ask = (path: string, sent?: object) =>
    new Promise<{ status: number | undefined; body: string; headers: Record<string, string | string[] | undefined> }>(
      (resolve, reject) => {
        asks(path, sent)
          .on("error", reject)
          .on("response", (res) => {
            cookie = res.headers["set-cookie"]?.[0]?.split(";")[0] ?? cookie;
            let body = "";
            res.on("data", (chunk) => {
              body += chunk;
            });
            res.on("end", () => resolve({ status: res.statusCode, body, headers: res.headers }));
          });
      },
    );
  const pairs = async () => {
    const code = (await pairText(at.command, false)).match(/code: (\S{9})\./)?.[1];
    return ask("/pair", { code, name: "Sam's iPhone" });
  };
  /** A page that stays open on `path`: what it shows now, and how it is closed. */
  const page = (path = "/api/list") => {
    const shown: PhoneShown[] = [];
    let isOver = false;
    let buf = "";
    const asked = asks(path).on("response", (res) => {
      res.on("data", (chunk) => {
        buf += String(chunk);
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          if (part.startsWith("data: ")) shown.push(JSON.parse(part.slice(6)));
        }
      });
      res.on("close", () => {
        isOver = true;
      });
    });
    asked.on("error", () => undefined);
    ends.push(() => asked.destroy());
    return { now: () => shown.at(-1), isOver: () => isOver, close: () => asked.destroy() };
  };
  return { ...at, ask, pairs, page, linkOf: (id: string) => `${id} ${at.repo}` };
}
type Setup = {
  folder: string;
  before: object;
  goes: Goes;
  alerts: Parameters<typeof phonesHere>[0]["alerts"];
};

it("shows a paired phone the sessions as they are, and gives its answer to the one that asked", async () => {
  const at = await forPhones();
  const cart = await at.starts("1", "Fix the cart");
  await at.starts("2", "Add export");
  await at.pairs();
  const { now } = at.page();
  await vi.waitFor(() => expect(now()?.sessions).toHaveLength(2));
  expect(now()).toMatchObject({ computer: "north", waiting: [] });
  cart.say({ type: "turn" });
  cart.say({ type: "doing", call: { name: "Bash", description: "Run the tests" } } as HostMsg);
  await vi.waitFor(() =>
    expect(now()?.sessions).toContainEqual(
      expect.objectContaining({ name: "Fix the cart", ring: "working", line: "Run the tests" }),
    ),
  );
  cart.say(card);
  await vi.waitFor(() =>
    expect(now()?.waiting).toMatchObject([{ name: "Fix the cart", line: "Approve Bash: git push" }]),
  );

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  ends.push(() => vi.useRealTimers());
  const answer = { session: at.linkOf("1"), card: "c", answer: { decision: "allow" } };
  expect(await at.ask("/api/answer", answer)).toMatchObject({ status: 204 });
  // As long as you can undo it.
  expect(cart.told).not.toContainEqual(expect.objectContaining({ type: "answer" }));
  vi.advanceTimersByTime(8_000);
  await vi.waitFor(() => expect(cart.told).toContainEqual({ type: "answer", id: "c", answer: { decision: "allow" } }));
});

it("gives a session what you write on the phone, also after a restart that came first, but not while it is paused", async () => {
  const at = await forPhones();
  const cart = await at.starts("1", "Fix the cart");
  await at.pairs();
  await at.says("pause");
  const sent = { session: at.linkOf("1"), text: "Old carts too" };
  await vi.waitFor(async () => {
    const { status, body } = await at.ask("/api/message", sent);
    expect({ status, body }).toEqual({ status: 409, body: expect.stringContaining("The server is paused") });
  });
  await at.says("resume");
  await vi.waitFor(async () => expect((await at.ask("/api/message", sent)).status).toBe(204));
  const write = expect.objectContaining({ type: "write", text: "Old carts too" });
  await vi.waitFor(() => expect(cart.told).toContainEqual(write));
  // Claude never said that it has it.
  const folder = stateFolder();
  await vi.waitFor(() => cpSync(join(at.folder, "phone-messages.json"), join(folder, "phone-messages.json")));
  const { runs } = await forPhones({
    folder,
    before: { sessions: [{ type: "spawn", id: "1", cwd: at.repo, args: [], trusted: "{}" }], paused: null },
  });
  await vi.waitFor(() => expect(runs[0]?.told).toContainEqual(write));
});

it("goes on with what it paused while you were away once you open the page on your phone", async () => {
  const at = await forPhones();
  await at.pairs();
  vi.useFakeTimers({ toFake: ["Date"] });
  ends.push(() => vi.useRealTimers());
  vi.advanceTimersByTime(9 * 60 * 60_000);
  at.kept.pause([], true);
  at.page();
  await vi.waitFor(() => expect(at.kept.paused).toBeNull());
});

it("says why no phone can come, and gives no code then", async () => {
  const taken = await forPhones({ goes: { state: "failed", why: `https://${HOST} already goes to a notebook.` } });
  await expect(pairText(taken.command, false)).rejects.toThrow("already goes to a notebook");
  const without = await forPhones({ goes: { state: "free" } });
  await expect(pairText(without.command, false)).rejects.toThrow("`moonvane --remote-control pair` asks it to.");
  expect(await without.says("phones")).toBe("No phone is paired. `moonvane --remote-control pair` lets one in.");
});

it("lists the phones, and lets one that you take off see nothing more", async () => {
  const at = await forPhones();
  expect((await at.pairs()).status).toBe(204);
  const { now, isOver } = at.page();
  await vi.waitFor(() => expect(now()).toBeDefined());
  const listed = await at.says("phones");
  expect(listed).toMatch(/^\w{4} {2}Sam's iPhone {2}here less than a minute ago {2}paired less than a minute ago\n/);
  expect(listed).toContain(`They reach it at https://${HOST}.`);
  await expect(at.says("unpair", "My iPad")).rejects.toThrow('No phone is called "My iPad".');
  await at.pairs();
  await expect(at.says("unpair", "Sam's iPhone")).rejects.toThrow("Give its number instead.");
  expect(await at.says("unpair", listed?.slice(0, 4) ?? "")).toBe(`"Sam's iPhone" can't reach the server any more.`);
  await vi.waitFor(() => expect(isOver()).toBe(true));
});

it("shows the phones in the server's view, and takes one off there", async () => {
  const at = await forPhones();
  await at.pairs();
  const screen = terminal();
  const left = view(at.command, async () => {}, screen.terminal);
  ends.push(() => screen.input.write("\x03"));
  await screen.shows(/Devices +1 connected/);
  screen.input.write("j\r");
  await screen.shows(/✓ Sam's iPhone +Connected, paired less than/);
  screen.input.write("j\r");
  await screen.shows(/:unpair [0-9a-f]{4}/);
  screen.input.write("\r");
  await screen.shows(`"Sam's iPhone" can't reach the server any more.`);
  await screen.shows(/Devices +none connected/);
  screen.input.write("q");
  await left;
});

it("has a session tell its last turn for as long as a phone or the server's view shows it", async () => {
  const at = await forPhones();
  const cart = await at.starts("1", "Fix the cart");
  await at.pairs();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  ends.push(() => vi.useRealTimers());
  await askServer({ word: "look", session: "1" }, at.command);
  const phone = at.page(`/api/list?session=${encodeURIComponent(at.linkOf("1"))}`);
  await vi.waitFor(() => expect(phone.now()?.session).toMatchObject({ name: "Fix the cart", running: true }));
  const follows = () => cart.told.filter((msg) => (msg as { type: string }).type === "follow").at(-1);
  // Nobody looks at it in the view any more.
  vi.advanceTimersByTime(10_000);
  expect(follows()).toEqual({ type: "follow", on: true });
  cart.say({ type: "latest", turn: { words: [{ from: "claude", text: "Found it." }] } });
  vi.advanceTimersByTime(1_000);
  await vi.waitFor(() => expect(phone.now()?.session?.latest?.words[0]?.text).toBe("Found it."));
  // The same with the phone that shows it from MoonVane, over the line.
  const app = connect(at.line);
  ends.push(() => app.destroy());
  const told = (to: string, rest: object) => app.write(`${JSON.stringify({ to, ...rest })}\n`);
  const before = cart.told.length;
  told("host", { word: { type: "here" } });
  told("session", { id: "1", msg: { type: "follow", on: true } });
  told("session", { id: "1", msg: { type: "follow", on: false } });
  told("session", { id: "1", msg: { type: "follow", on: true } });
  await vi.waitFor(() => expect(cart.told.length).toBe(before + 3));
  expect(cart.told.slice(before)).toEqual(Array(3).fill({ type: "follow", on: true }));
  phone.close();
  await vi.waitFor(() => expect(cart.told.length).toBe(before + 4));
  expect(follows()).toEqual({ type: "follow", on: true });
  // MoonVane goes without a word.
  app.destroy();
  await vi.waitFor(() => expect(follows()).toEqual({ type: "follow", on: false }));
});

it("tells your phones at once what needs you, or after a minute where a MoonVane shows it too", async () => {
  const at = await forPhones();
  const cart = await at.starts("1", "Fix the cart");
  await at.pairs();
  const pushed = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", pushed);
  ends.push(() => vi.unstubAllGlobals());
  const keys = { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: "BwcHBwcHBwcHBwcHBwcHBw" };
  expect((await at.ask("/api/push", { push: { endpoint: "https://web.push.apple.com/sam", keys } })).status).toBe(204);
  cart.say(card);
  await vi.waitFor(() => expect(pushed).toHaveBeenCalledTimes(1));
  cart.say({ type: "card-closed", id: "c" });

  const app = connect(at.line);
  ends.push(() => app.destroy());
  app.write(`${JSON.stringify({ to: "host", word: { type: "here" } })}\n`);
  await new Promise((resolve) => app.once("data", resolve));
  await new Promise((resolve) => app.once("data", resolve));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  ends.push(() => vi.useRealTimers());
  cart.say(card);
  cart.say({ type: "card", card: { ...APPROVAL, id: "d" } } as unknown as HostMsg);
  vi.advanceTimersByTime(59_000);
  cart.say({ type: "card-closed", id: "c" });
  expect(pushed).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1_000);
  await vi.waitFor(() => expect(pushed).toHaveBeenCalledTimes(2));
});

it("marks unpaired 401 responses as coming from a server", async () => {
  const at = await forPhones();
  await pairText(at.command, false);
  const res = await at.ask("/api/computer");
  expect(res.status).toBe(401);
  expect(res.headers["x-moonvane-server"]).toBe("1");
});

/** Polls with real setTimeout, for tests that fake setInterval (which vi.waitFor uses). */
async function until(check: () => void): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    try {
      check();
      return;
    } catch (err) {
      if (i === 59) throw err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

it("shows disk, sign-in and restart alerts on top of Needs you, notifies north needs you, puts them away and clears them when put right", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  ends.push(() => vi.useRealTimers());
  const folder = stateFolder();
  let disk = { free: 50e9, total: 80e9 };
  let endedBytes = 41e9;
  let claudeState: "in" | "out" = "in";
  let restartCount = 0;
  const at = await forPhones({
    folder,
    before: {
      sessions: [{ type: "spawn", id: "1", cwd: join(folder, "repo"), args: ["--title=Fix the cart"], trusted: "{}" }],
      paused: null,
    },
    alerts: {
      disk: () => disk,
      endedWorktrees: async () => endedBytes,
      providers: async () => ({
        claude: claudeState === "in" ? { state: "in", as: "the max plan" } : { state: "out" },
        antigravity: { state: "in", as: "sam@gmail.com" },
      }),
      restarts: async () => restartCount,
    },
  });
  await until(() => expect(at.runs.length).toBe(1));
  at.runs[0]?.say(card);
  await at.pairs();
  const pushed = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", pushed);
  ends.push(() => vi.unstubAllGlobals());
  const keys = { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: "BwcHBwcHBwcHBwcHBwcHBw" };
  expect((await at.ask("/api/push", { push: { endpoint: "https://web.push.apple.com/sam", keys } })).status).toBe(204);

  const list = at.page();
  await until(() => expect(list.now()?.waiting.map((r) => r.id)).toEqual(["c"]));
  disk = { free: 2e9, total: 80e9 };
  claudeState = "out";
  restartCount = 2;
  vi.advanceTimersByTime(5 * 60_000);
  await until(() =>
    expect(list.now()?.waiting.map((r) => [r.name, r.line, r.session])).toEqual([
      ["north", "The disk is nearly full", null],
      ["north", "Claude is signed out", null],
      ["north", "Started again by itself", null],
      ["Fix the cart", "Approve Bash: git push", at.linkOf("1")],
    ]),
  );
  // One notification per server alert ("north needs you").
  await until(() => expect(pushed).toHaveBeenCalledTimes(3));

  const diskPage = at.page("/api/list?card=server-disk");
  await until(() =>
    expect(diskPage.now()?.card).toMatchObject({
      id: "server-disk",
      name: "north",
      title: "The disk is nearly full",
      ask: {
        kind: "notice",
        meta: "2 GB free of 80",
        lines: [
          "Sessions stop when there is no room left to write. 41 GB is in the worktrees of sessions that have ended.",
          "Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.",
        ],
      },
    }),
  );
  const restartPage = at.page("/api/list?card=server-restart");
  await until(() =>
    expect(restartPage.now()?.card).toMatchObject({
      id: "server-restart",
      ask: { kind: "notice", meta: "restarted 2×" },
    }),
  );

  // Put disk and restart away: they leave the list right away.
  expect((await at.ask("/api/dismiss", { card: "server-disk" })).status).toBe(204);
  expect((await at.ask("/api/dismiss", { card: "server-restart" })).status).toBe(204);
  await until(() => expect(list.now()?.waiting.map((r) => r.id)).toEqual(["server-provider-claude", "c"]));

  const claudePage = at.page("/api/list?card=server-provider-claude");
  await until(() =>
    expect(claudePage.now()?.card).toMatchObject({
      id: "server-provider-claude",
      name: "north",
      title: "Claude is signed out",
      ask: {
        kind: "notice",
        meta: "1 Claude session waiting",
        lines: [
          "Your Claude sessions wait until Claude is signed in again. Antigravity sessions on north keep running.",
          "Sign in from MoonVane, under Settings › Your server. This goes away by itself once it is signed in.",
        ],
      },
    }),
  );

  // Disk gets worse (drops to half or less of 2 GB -> 1 GB) and restarts increment to 3: both come back and notify again.
  disk = { free: 1e9, total: 80e9 };
  endedBytes = 0;
  restartCount = 3;
  vi.advanceTimersByTime(5 * 60_000);
  await until(() =>
    expect(list.now()?.waiting.map((r) => r.id)).toEqual([
      "server-disk",
      "server-provider-claude",
      "server-restart",
      "c",
    ]),
  );
  await until(() => expect(pushed).toHaveBeenCalledTimes(5));
  await until(() =>
    expect(diskPage.now()?.card).toMatchObject({
      ask: {
        kind: "notice",
        meta: "1 GB free of 80",
        lines: [
          "Sessions stop when there is no room left to write.",
          "Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.",
        ],
      },
    }),
  );

  // Put right: all three go away by themselves.
  disk = { free: 20e9, total: 80e9 };
  claudeState = "in";
  restartCount = 0;
  vi.advanceTimersByTime(5 * 60_000);
  await until(() => expect(list.now()?.waiting.map((r) => r.id)).toEqual(["c"]));
});

it("respects the alerts command word for session and server phone notifications", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  ends.push(() => vi.useRealTimers());
  const folder = stateFolder();
  let claudeState: "in" | "out" = "in";
  const at = await forPhones({
    folder,
    before: {
      sessions: [{ type: "spawn", id: "1", cwd: join(folder, "repo"), args: ["--title=Fix the cart"], trusted: "{}" }],
      paused: null,
    },
    alerts: {
      providers: async () => ({
        claude: claudeState === "in" ? { state: "in", as: "the max plan" } : { state: "out" },
        antigravity: { state: "missing" },
      }),
    },
  });
  await until(() => expect(at.runs.length).toBe(1));
  expect(await at.says("alerts")).toBe(
    "Your phone hears when a session needs you.\nYour phone hears when the server needs you.",
  );
  expect(await at.says("alerts", "sessions", "off", "server", "off")).toBe(
    "Your phone doesn't hear when a session needs you.\nYour phone doesn't hear when the server needs you.",
  );
  expect(at.kept.alerts).toEqual({ sessions: false, server: false });
  await expect(at.says("alerts", "disk", "off")).rejects.toThrow("It alerts on sessions, server, not disk.");
  await expect(at.says("alerts", "server", "maybe")).rejects.toThrow('server takes on or off, not "maybe".');

  await at.pairs();
  const pushed = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", pushed);
  ends.push(() => vi.unstubAllGlobals());
  const keys = { p256dh: createECDH("prime256v1").generateKeys("base64url"), auth: "BwcHBwcHBwcHBwcHBwcHBw" };
  expect((await at.ask("/api/push", { push: { endpoint: "https://web.push.apple.com/sam", keys } })).status).toBe(204);

  const list = at.page();
  await until(() => expect(list.now()).toBeDefined());
  at.runs[0]?.say(card);
  claudeState = "out";
  vi.advanceTimersByTime(5 * 60_000);
  await until(() => expect(list.now()?.waiting.map((r) => r.id)).toEqual(["server-provider-claude", "c"]));
  // Both alerts are off, so neither sends a push notification even though both appear on the page.
  await new Promise((r) => setTimeout(r, 80));
  expect(pushed).not.toHaveBeenCalled();

  // Turning alerts back on notifies new events.
  await at.says("alerts", "sessions", "on", "server", "on");
  at.runs[0]?.say({ type: "card", card: { ...APPROVAL, id: "d" } } as unknown as HostMsg);
  await until(() => expect(pushed).toHaveBeenCalledTimes(1));
});
