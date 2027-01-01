import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhoneDoor } from "../../../src/main/phone/phone-door.js";
import type { Refusal } from "../../../src/main/phone/phone-sends.js";
import { Phones } from "../../../src/main/phone/phones.js";
import type { PhoneAt, PhoneShown } from "../../../src/shared/phone.js";

const ORIGIN = "https://studio-mac.example.ts.net";
let dir: string;
let file: string;
let phones: Phones;
let door: PhoneDoor;
let port: number;
let list: Omit<PhoneShown, "computer">;
/** What came of each thing a phone sent, and the sessions that pages have open. */
const received: unknown[] = [];
let refusal: Refusal | null;
let open: string[];
const errors: unknown[] = [];

type Reply = {
  status: number;
  body: string;
  cookie: string | undefined;
  headers: Record<string, string | string[] | undefined>;
};
/** What Tailscale Serve sends on, or, with other headers, what anything on this computer can. */
function ask(path: string, headers: Record<string, string> = {}, body?: string, host = "127.0.0.1"): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const method = body === undefined ? "GET" : "POST";
    const all = { Host: "studio-mac.example.ts.net", ...(body === undefined ? {} : { Origin: ORIGIN }), ...headers };
    const req = request({ host, port, path, method, headers: all, agent: false }, (res) => {
      let text = "";
      res.on("data", (chunk) => {
        text += String(chunk);
      });
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          body: text,
          cookie: res.headers["set-cookie"]?.[0]?.split(";")[0],
          headers: res.headers,
        }),
      );
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(body);
  });
}
/** What only a paired phone gets. */
const ME = "/api/computer";
const pair = (code: string, headers?: Record<string, string>) =>
  ask("/pair", headers, JSON.stringify({ code, name: "My iPhone" }));
const paired = async () => ({ Cookie: (await pair(phones.offer().code)).cookie ?? "" });

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-phone-"));
  file = join(dir, "phones.json");
  errors.length = 0;
  list = { waiting: [], sessions: [], session: null, card: null };
  received.length = 0;
  refusal = null;
  open = [];
  mkdirSync(join(dir, "web", "assets"), { recursive: true });
  writeFileSync(join(dir, "web", "phone.html"), "the page");
  writeFileSync(join(dir, "web", "index.html"), "the window's page");
  writeFileSync(join(dir, "web", "assets", "phone-1a.js"), "its script");
  phones = new Phones(file, () => undefined);
  door = new PhoneDoor(phones, {
    host: () => "studio-mac.example.ts.net",
    webDist: join(dir, "web"),
    shown: ({ card }: PhoneAt) => (card === null ? list : { ...list, waiting: [], sessions: [] }),
    sends: {
      "/api/answer": (sent) => {
        received.push(sent);
        return refusal;
      },
    },
    pushKey: async () => "the key",
    onOpen: (sessions) => {
      open = [...sessions];
    },
    onError: (err) => errors.push(err),
  });
  port = await door.open(0);
});
afterEach(async () => {
  vi.useRealTimers();
  await door.close();
  // It may still write when a phone was seen.
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it("lets a paired phone in, also after a restart, and keeps no secret it could be paired with", async () => {
  const cookie = await paired();
  expect(await ask(ME, cookie)).toMatchObject({ status: 200, body: '{"computer":"studio-mac"}' });
  const secret = cookie.Cookie.split("=")[1] ?? "none";
  expect(readFileSync(file, "utf8")).not.toContain(secret);
  expect(statSync(file).mode & 0o777).toBe(0o600);
  const next = new Phones(file, () => undefined);
  await next.load();
  expect(next.holding(secret)?.name).toBe("My iPhone");
});

it("refuses anyone without a paired phone's secret, whatever Tailscale's headers say", async () => {
  await paired();
  const faked = { "Tailscale-User-Login": "me@example.com", "Tailscale-User-Name": "Me" };
  const reply = await ask(ME, faked);
  expect(reply.status).toBe(401);
  expect(reply.headers["x-moonvane-server"]).toBeUndefined();
  expect((await ask(ME, { Cookie: "__Host-moonvane-phone=guess" })).status).toBe(401);
  expect((await ask(ME, faked, "{}")).status).toBe(401);
});

it("marks 401 responses as from a server when configured for one", async () => {
  const fromServer = new PhoneDoor(phones, {
    host: () => "north.example.ts.net",
    from: "server",
    webDist: join(dir, "web"),
    shown: () => list,
    sends: {},
    pushKey: async () => "the key",
    onOpen: () => undefined,
    onError: () => undefined,
  });
  const serverPort = await fromServer.open(0);
  try {
    const reply = await new Promise<{ status: number; header: string | string[] | undefined }>((resolve, reject) => {
      request(
        { host: "127.0.0.1", port: serverPort, path: ME, headers: { Host: "north.example.ts.net" }, agent: false },
        (res) => {
          res.resume();
          res.on("end", () => resolve({ status: res.statusCode ?? 0, header: res.headers["x-moonvane-server"] }));
        },
      )
        .on("error", reject)
        .end();
    });
    expect(reply).toEqual({ status: 401, header: "1" });
  } finally {
    await fromServer.close();
  }
});

it("takes a code once, as people type it, and none that MoonVane didn't offer", async () => {
  expect((await pair("AAAA-AAAA")).status).toBe(403);
  const { code } = phones.offer();
  expect((await pair(` ${code.toLowerCase().replace("-", " ")}`)).status).toBe(204);
  expect((await pair(code)).status).toBe(403);
  phones.offer();
  const withdrawn = phones.offer().code;
  phones.withdraw();
  expect((await pair(withdrawn)).status).toBe(403);
  expect(phones.list()).toHaveLength(1);
});

it("pairs one phone when two send the code at once", async () => {
  const { code } = phones.offer();
  const both = await Promise.all([pair(code), pair(code)]);
  expect(both.map((r) => r.status).sort()).toEqual([204, 403]);
});

it("drops a code after two minutes, and after five wrong tries", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const late = phones.offer();
  vi.setSystemTime(late.until);
  expect((await pair(late.code)).status).toBe(403);
  const { code } = phones.offer();
  for (let i = 0; i < 5; i++) expect((await pair("AAAA-AAAA")).status).toBe(403);
  expect((await pair(code)).status).toBe(403);
});

it("refuses another site's page and another site's name for this computer", async () => {
  const cookie = await paired();
  expect((await ask(ME, { ...cookie, Origin: "https://evil.example" }, "{}")).status).toBe(403);
  expect((await pair(phones.offer().code, { Origin: "https://evil.example" })).status).toBe(403);
  expect((await ask(ME, { ...cookie, Host: "evil.example" })).status).toBe(421);
});

it("refuses a removed phone at once, and after a restart", async () => {
  const cookie = await paired();
  const [phone] = phones.list();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 60_000);
  // It asks just before, which writes the file too.
  expect((await ask(ME, cookie)).status).toBe(200);
  await phones.remove(phone?.id ?? "");
  expect((await ask(ME, cookie)).status).toBe(401);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([]);
});

it("notes when a phone was seen, once a minute", async () => {
  const cookie = await paired();
  vi.useFakeTimers({ toFake: ["Date"] });
  const first = phones.list()[0]?.seenAt ?? 0;
  vi.setSystemTime(first + 59_000);
  await ask(ME, cookie);
  expect(phones.list()[0]?.seenAt).toBe(first);
  vi.setSystemTime(first + 61_000);
  await ask(ME, cookie);
  expect(phones.list()[0]?.seenAt).toBe(first + 61_000);
  // The answer doesn't wait for the file, which must be written before the folder goes.
  await vi.waitFor(() => expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject([{ seenAt: first + 61_000 }]));
});

it("gives any of your devices the page and its assets, and no other file", async () => {
  expect(await ask("/")).toMatchObject({ status: 200, body: "the page" });
  expect(await ask("/assets/phone-1a.js")).toMatchObject({ status: 200, body: "its script" });
  expect((await ask("/assets/gone.js")).status).toBe(404);
  for (const path of [
    "/index.html",
    "/assets/../index.html",
    "/assets/..%2Findex.html",
    "/phones.json",
    "/constructor",
  ])
    expect((await ask(path)).status).toBe(401);
});

it("listens on this computer only, and not at all once closed", async () => {
  const outside = Object.values(networkInterfaces())
    .flat()
    .find((n) => n && n.family === "IPv4" && !n.internal);
  if (outside) await expect(ask("/", {}, undefined, outside.address)).rejects.toThrow("ECONNREFUSED");
  await door.close();
  await expect(ask("/")).rejects.toThrow("ECONNREFUSED");
});

it("says that something broke without saying what, and logs it", async () => {
  mkdirSync(join(dir, "web", "assets", "folder.js"));
  const reply = await ask("/assets/folder.js");
  expect(reply).toMatchObject({ status: 500, body: "MoonVane couldn't answer. Its log says why." });
  expect(errors).toHaveLength(1);
});

it("refuses a pairing request that is too long or isn't one", async () => {
  phones.offer();
  expect((await ask("/pair", {}, "x".repeat(5000))).status).toBe(400);
  expect((await ask("/pair", {}, '{"code":1}')).status).toBe(400);
});

it("names a file of phones that can't be read", async () => {
  writeFileSync(file, '[{"id":1}]');
  await expect(new Phones(file, () => undefined).load()).rejects.toThrow(`${file} is not a list of paired phones`);
});

/** Follows the list as the page does; `got` is each list that came, and `ended` when the door cut it off. */
function follow(headers: Record<string, string>, at = "") {
  const got: PhoneShown[] = [];
  let leave = () => undefined as unknown;
  const ended = new Promise<void>((resolve, reject) => {
    const all = { Host: "studio-mac.example.ts.net", ...headers };
    const req = request({ host: "127.0.0.1", port, path: `/api/list${at}`, headers: all, agent: false }, (res) => {
      res.on("data", (chunk) => {
        for (const event of String(chunk).split("\n\n").filter(Boolean)) got.push(JSON.parse(event.slice(6)));
      });
      res.on("end", resolve);
      res.on("error", () => resolve());
    }).on("error", reject);
    req.end();
    leave = () => req.destroy();
  });
  return { got, ended, leave: () => leave() };
}

it("sends the list to a paired phone alone: at first, when it changes, and nothing once it is removed", async () => {
  expect((await ask("/api/list")).status).toBe(401);
  const { got, ended } = follow(await paired());
  await vi.waitFor(() => expect(got).toEqual([{ computer: "studio-mac", ...list }]));
  door.tell();
  const row = { id: "1", session: "1", name: "Cart rounding", line: "Idle", ring: "idle", at: 1 } as const;
  list = { ...list, sessions: [row] };
  door.tell();
  await vi.waitFor(() => expect(got).toHaveLength(2));
  expect(got[1]?.sessions).toEqual([row]);
  const removed = phones.remove(phones.list()[0]?.id ?? "");
  list = { ...list, sessions: [] };
  door.tell();
  await Promise.all([ended, removed]);
  expect(got).toHaveLength(2);
});

it("says the list again while nothing changes, so the phone knows the computer is there", async () => {
  await door.close();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  port = await door.open(0);
  const { got } = follow(await paired());
  await vi.waitFor(() => expect(got).toHaveLength(1));
  vi.advanceTimersByTime(15_000);
  await vi.waitFor(() => expect(got).toHaveLength(2));
});

it("sends each page what it has open, and says which sessions those are until it leaves", async () => {
  const cookie = await paired();
  const first = follow(cookie, "?session=1");
  const second = follow(cookie, "?session=2&card=c1");
  await vi.waitFor(() => expect([first.got.length, second.got.length]).toEqual([1, 1]));
  expect(open).toEqual(["1", "2"]);
  const row = { id: "1", session: "1", name: "Cart rounding", line: "Idle", ring: "idle", at: 1 } as const;
  list = { ...list, sessions: [row] };
  door.tell();
  await vi.waitFor(() => expect(first.got).toHaveLength(2));
  expect(second.got).toHaveLength(1);
  first.leave();
  await vi.waitFor(() => expect(open).toEqual(["2"]));
  second.leave();
  await vi.waitFor(() => expect(open).toEqual([]));
});

it("takes what a paired phone sends from its own page alone, and says why something wasn't done", async () => {
  const cookie = await paired();
  expect((await ask("/api/answer", {}, "{}")).status).toBe(401);
  expect((await ask("/api/answer", { ...cookie, Origin: "https://evil.example" }, "{}")).status).toBe(403);
  expect((await ask("/api/answer", cookie)).status).toBe(404);
  expect((await ask("/api/constructor", cookie, "{}")).status).toBe(404);
  expect(received).toEqual([]);
  expect((await ask("/api/answer", cookie, '{"pick":"å"}')).status).toBe(204);
  refusal = { status: 409, why: "This no longer waits." };
  expect(await ask("/api/answer", cookie, "not JSON")).toMatchObject({ status: 409, body: "This no longer waits." });
  await ask("/api/answer", cookie, `"${"x".repeat(130_000)}"`);
  expect(received).toEqual([{ pick: "å" }, null, null]);
});

it("leaves nothing running when another program has the port", async () => {
  const timers = vi.spyOn(globalThis, "setInterval");
  const second = new PhoneDoor(phones, {
    host: () => null,
    webDist: dir,
    shown: () => list,
    sends: {},
    pushKey: async () => "the key",
    onOpen: () => undefined,
    onError: () => undefined,
  });
  await expect(second.open(port)).rejects.toThrow("EADDRINUSE");
  expect(timers).not.toHaveBeenCalled();
});

it("gives a paired phone the key for notifications, and keeps where they go until it is removed", async () => {
  const push = {
    endpoint: "https://web.push.apple.com/QGuQ",
    keys: {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    },
  };
  const post = async (cookie: Record<string, string>, sent: object) =>
    (await ask("/api/push", cookie, JSON.stringify(sent))).status;
  expect([(await ask("/api/push")).status, await post({}, { push })]).toEqual([401, 401]);
  const cookie = await paired();
  expect(await ask("/api/push", cookie)).toMatchObject({ status: 200, body: "the key" });
  expect(await post(cookie, { push })).toBe(204);
  const [id, kept] = [phones.list()[0]?.id ?? "", [{ endpoint: push.endpoint, ...push.keys }]];
  const goes = (of: Phones) => of.pushes();
  expect(goes(phones)).toEqual(kept);
  const next = new Phones(file, () => undefined);
  await next.load();
  expect(goes(next)).toEqual(kept);
  expect(await post(cookie, { push: { ...push, endpoint: "https://127.0.0.1/x" } })).toBe(400);
  expect(await post(cookie, {})).toBe(400);
  expect(goes(phones)).toEqual(kept);
  await phones.dropPush("https://web.push.apple.com/an-older-one");
  expect(goes(phones)).toEqual(kept);
  await phones.dropPush(push.endpoint);
  expect(goes(phones)).toEqual([]);
  await post(cookie, { push });
  await phones.remove(id);
  expect(goes(phones)).toEqual([]);
});
