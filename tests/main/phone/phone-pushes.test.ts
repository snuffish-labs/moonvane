import { createDecipheriv, createECDH, hkdfSync } from "node:crypto";
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhonePushes } from "../../../src/main/phone/phone-pushes.js";

/** How long it waited each time, without waiting. */
const waits = vi.hoisted(() => [] as number[]);
vi.mock("node:timers/promises", () => ({ setTimeout: async (ms: number) => void waits.push(ms) }));

const browser = createECDH("prime256v1");
browser.generateKeys();
const AUTH = Buffer.alloc(16, 7);

/** What the phone's browser reads out of what was sent. */
function opened(body: Uint8Array): unknown {
  const sent = Buffer.from(body);
  const [salt, from] = [sent.subarray(0, 16), sent.subarray(21, 86)];
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), browser.getPublicKey(), from]);
  const secret = Buffer.from(hkdfSync("sha256", browser.computeSecret(from), AUTH, info, 32));
  const part = (name: string, length: number) =>
    Buffer.from(hkdfSync("sha256", secret, salt, `Content-Encoding: ${name}\0`, length));
  const open = createDecipheriv("aes-128-gcm", part("aes128gcm", 16), part("nonce", 12));
  open.setAuthTag(sent.subarray(-16));
  const text = Buffer.concat([open.update(sent.subarray(86, -16)), open.final()]);
  return JSON.parse(text.subarray(0, -1).toString());
}

let dir: string;
let file: string;
let dropped: string[];
let errors: unknown[];
/** What the push service got, by phone, with the key it was signed by, and how it answers. */
let got: { to: string; text: unknown; key: string | undefined }[];
let answers: Record<string, () => Response>;
const phones = (...ids: string[]) => ({
  pushes: () =>
    ids.map((id) => ({
      endpoint: `https://web.push.apple.com/${id}`,
      p256dh: browser.getPublicKey("base64url"),
      auth: AUTH.toString("base64url"),
    })),
  dropPush: async (endpoint: string) => void dropped.push(endpoint),
});
const pushes = (...ids: string[]) => new PhonePushes(file, phones(...ids), (err) => errors.push(err));
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-pushes-"));
  file = join(dir, "phone-push.json");
  [dropped, errors, got, answers] = [[], [], [], {}];
  vi.stubGlobal("fetch", async (url: string, { body, headers }: RequestInit) => {
    const to = url.slice(-1);
    const reply = answers[to]?.() ?? new Response(null, { status: 201 });
    const key = new Headers(headers).get("Authorization")?.split("k=")[1];
    got.push({ to, text: opened(body as Uint8Array), key });
    return reply;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

it("names the session to each phone and what a tap opens, and nothing of what it asks", async () => {
  await pushes("a", "b").tell("Refund table", { session: "3b60ae15", card: "c1", entry: "c1" });
  const text = { title: "Refund table needs you", session: "3b60ae15", card: "c1", entry: "c1" };
  expect(got.map(({ to, text }) => [to, text]).toSorted()).toEqual([
    ["a", text],
    ["b", text],
  ]);
  await pushes("a").tell(null, { session: null, card: "m", entry: "m" });
  expect(got.at(-1)?.text).toMatchObject({ title: "Something needs you" });
});

it("signs with one key for good, which only you can read", async () => {
  const key = await pushes().key();
  expect(statSync(file).mode & 0o777).toBe(0o600);
  await pushes("a").tell("Refund table", { session: null, card: null, entry: "m" });
  expect(got[0]?.key).toBe(key);
});

it("drops an address that takes no more, and tries one it can't reach again for a while", async () => {
  let tries = 0;
  answers = {
    a: () => new Response(null, { status: 410 }),
    b: () => new Response("BadJwtToken", { status: 403 }),
    c: () => {
      tries += 1;
      if (tries === 1) throw new Error("offline");
      return new Response(null, { status: tries === 2 ? 503 : 201 });
    },
  };
  waits.length = 0;
  await pushes("a", "b", "c").tell("Refund table", { session: null, card: null, entry: "m" });
  expect(dropped).toEqual(["https://web.push.apple.com/a"]);
  expect(errors).toEqual([new Error("The push service answered 403: BadJwtToken")]);
  expect([tries, waits]).toEqual([3, [5_000, 30_000]]);
  answers = {
    c: () => {
      throw new Error("offline");
    },
  };
  await pushes("c").tell("Refund table", { session: null, card: null, entry: "m" });
  expect(errors.at(-1)).toEqual(new Error("offline"));
});

it("says which file it can't read, and makes no key when no phone takes notifications", async () => {
  await pushes().tell("Refund table", { session: null, card: null, entry: "m" });
  expect(() => statSync(file)).toThrow("ENOENT");
  writeFileSync(file, "{}");
  await expect(pushes().key()).rejects.toThrow("phone-push.json is not a key for notifications");
});
